import { describe, expect, it } from 'vitest';
import {
  liquidityAfterShock,
  planPriceShock,
  RAYDIUM_CLMM_PROGRAM_ID,
  tickArrayStartIndex,
  validatePriceFactor,
} from './raydium-price-shock';

const POOL = '3ucNos4NbumPLZNWztqGHNFFgkHeRMBQAVemeeomsUxv';
const SQRT_PRICE_ONE = BigInt('18446744073709551616');

function poolAccount(tickSpacing = 1) {
  const data = new Uint8Array(1544);
  data.set([247, 237, 227, 245, 215, 195, 222, 70]);
  const view = new DataView(data.buffer);
  view.setUint16(235, tickSpacing, true);
  view.setBigUint64(261, SQRT_PRICE_ONE >> BigInt(64), true);
  view.setBigUint64(237, BigInt(1000), true);
  return { owner: RAYDIUM_CLMM_PROGRAM_ID, data };
}

function tickArray(startIndex: number, ticks: Record<number, bigint>, tickSpacing = 1) {
  const data = new Uint8Array(10240);
  const view = new DataView(data.buffer);
  view.setInt32(40, startIndex, true);
  for (let slot = 0; slot < 60; slot++) view.setInt32(44 + slot * 168, startIndex + slot * tickSpacing, true);
  for (const [slot, liquidityNet] of Object.entries(ticks)) {
    const offset = 44 + Number(slot) * 168;
    view.setBigInt64(offset + 4, BigInt.asIntN(64, liquidityNet), true);
    view.setBigInt64(offset + 12, liquidityNet < BigInt(0) ? BigInt(-1) : BigInt(0), true);
    view.setBigUint64(offset + 20, BigInt(1), true);
  }
  return { owner: RAYDIUM_CLMM_PROGRAM_ID, data };
}

describe('raydium price shock', () => {
  it('reads the IDL offsets and rejects a wrong discriminator', () => {
    const plan = planPriceShock(POOL, poolAccount(), 4);
    expect(plan).toMatchObject({ tickSpacing: 1, oldSqrtPriceX64: SQRT_PRICE_ONE, oldTickCurrent: 0 });

    const bad = poolAccount();
    bad.data[0] ^= 0xff;
    expect(() => planPriceShock(POOL, bad, 4)).toThrow('is not a PoolState');
  });

  it.each([
    [0.5, '13044025456844980224', -6932],
    [4, '36893235907517251584', 13863],
  ])('moves price 1 by x%s onto its tick and the middle of that tick', (factor, sqrt, tick) => {
    const plan = planPriceShock(POOL, poolAccount(), factor);
    expect(plan.newSqrtPriceX64.toString()).toBe(sqrt);
    expect(plan.newTickCurrent).toBe(tick);
  });

  it('refuses a move below one tick and a path longer than the cap', () => {
    // A pool in the upper half of tick 0: a tiny raise stays on tick 0, whose middle is below the old price.
    const upperHalf = poolAccount();
    new DataView(upperHalf.data.buffer).setBigUint64(253, BigInt(Math.round(2 ** 64 * (1.0001 ** 0.4 - 1))), true);
    expect(() => planPriceShock(POOL, upperHalf, 1.00001)).toThrow('less than one tick');
    expect(planPriceShock(POOL, poolAccount(), 20).pathStartIndexes).toHaveLength(500);
    expect(() => planPriceShock(POOL, poolAccount(), 1e6)).toThrow('crosses 2303 tick arrays, more than the 500');
  });

  it.each([
    [-600, 15, -900],
    [-1, 60, -3600],
    [600, 10, 600],
  ])('tick %s with spacing %s starts its array at %s', (tick, spacing, start) => {
    expect(tickArrayStartIndex(tick, spacing)).toBe(start);
  });

  it('rejects factors that are not positive, finite and different from 1', () => {
    for (const factor of [0, -1, 1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => validatePriceFactor(factor)).toThrow('price factor');
    }
  });

  it('carries the liquidity of every initialized tick the move crosses', () => {
    // Up to tick 30: crosses ticks 5 and 20 (added), not 45 which is past the destination.
    const up = planPriceShock(POOL, poolAccount(), 1.0001 ** 30.5);
    expect(up.newTickCurrent).toBe(30);
    expect(liquidityAfterShock(up, [tickArray(0, { 5: BigInt(200), 20: BigInt(-300), 45: BigInt(7) })])).toBe(
      BigInt(900)
    );

    // Down to tick -70: crosses -3 and -60 (subtracted), not -70 itself.
    const down = planPriceShock(POOL, poolAccount(), 1.0001 ** -69.5);
    expect(down.pathStartIndexes).toEqual([0, -60, -120]);
    const lower = tickArray(-60, { 57: BigInt(-50), 0: BigInt(400) });
    expect(liquidityAfterShock(down, [tickArray(0, {}), lower, tickArray(-120, { 50: BigInt(1) })])).toBe(BigInt(650));
    expect(liquidityAfterShock(down, [null, lower, null])).toBe(BigInt(650));

    expect(() => liquidityAfterShock(up, [tickArray(0, { 5: BigInt(-2000) })])).toThrow('negative active liquidity');
  });
});
