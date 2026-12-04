import { describe, expect, it } from 'vitest';
import {
  buildPancakeswapPriceShockScenario,
  LIQUIDITY_OFFSET,
  liquidityAfterShock,
  PANCAKESWAP_CLMM_PROGRAM_ID,
  planPancakeswapPriceShock,
  POOL_STATE_DISCRIMINATOR,
  POOL_STATE_LEN,
  SQRT_PRICE_X64_OFFSET,
  TICK_ARRAY_LEN,
  TICK_CURRENT_OFFSET,
  TICK_LEN,
  TICK_SPACING_OFFSET,
  tickArrayStartIndex,
  TICKS_OFFSET,
} from './pancakeswap-price-shock';

const POOL = 'DJNtGuBGEQiUCWE8F981M2C3ZghZt2XLD8f2sQdZ6rsZ';

function poolAccount(tickCurrent: number, tickSpacing = 1) {
  const data = new Uint8Array(POOL_STATE_LEN);
  data.set(POOL_STATE_DISCRIMINATOR);
  const view = new DataView(data.buffer);
  view.setUint16(TICK_SPACING_OFFSET, tickSpacing, true);
  view.setBigUint64(SQRT_PRICE_X64_OFFSET + 8, BigInt(1), true);
  view.setInt32(TICK_CURRENT_OFFSET, tickCurrent, true);
  view.setBigUint64(LIQUIDITY_OFFSET, BigInt(1000), true);
  return { owner: PANCAKESWAP_CLMM_PROGRAM_ID, data };
}

function tickArray(startIndex: number, ticks: Record<number, bigint>) {
  const data = new Uint8Array(TICK_ARRAY_LEN);
  const view = new DataView(data.buffer);
  for (let slot = 0; slot < 60; slot++) view.setInt32(TICKS_OFFSET + slot * TICK_LEN, startIndex + slot, true);
  for (const [slot, liquidityNet] of Object.entries(ticks)) {
    const offset = TICKS_OFFSET + Number(slot) * TICK_LEN;
    view.setBigInt64(offset + 4, BigInt.asIntN(64, liquidityNet), true);
    view.setBigInt64(offset + 12, liquidityNet < BigInt(0) ? BigInt(-1) : BigInt(0), true);
    view.setBigUint64(offset + 20, BigInt(1), true);
  }
  return { owner: PANCAKESWAP_CLMM_PROGRAM_ID, data };
}

describe('PancakeSwap CLMM price shock', () => {
  it('matches the offsets and discriminator the bundled IDL gives', () => {
    expect([POOL_STATE_LEN, TICK_SPACING_OFFSET, SQRT_PRICE_X64_OFFSET, TICK_CURRENT_OFFSET]).toEqual([
      1544, 235, 253, 269,
    ]);
    expect(POOL_STATE_DISCRIMINATOR).toEqual([247, 237, 227, 245, 215, 195, 222, 70]);
  });

  it.each([
    [0.5, '13044025456844980224', -6932, -6960],
    [4, '36893235907517251584', 13863, 13860],
  ])(
    'moves a factor %d shock to the middle (%s) of tick %d in the array starting at %d',
    async (factor, sqrt, tick, start) => {
      const plan = await planPancakeswapPriceShock(POOL, poolAccount(0), factor);
      expect(plan.newSqrtPriceX64.toString()).toBe(sqrt);
      expect([plan.newTickCurrent, plan.tickArrayStartIndex]).toEqual([tick, start]);
    }
  );

  it('refuses a move below one tick and a path longer than the cap', async () => {
    // A pool in the upper half of tick 0: a tiny raise stays on tick 0, whose middle is below the old price.
    const upperHalf = poolAccount(0);
    new DataView(upperHalf.data.buffer).setBigUint64(
      SQRT_PRICE_X64_OFFSET,
      BigInt(Math.round(2 ** 64 * (1.0001 ** 0.4 - 1))),
      true
    );
    await expect(planPancakeswapPriceShock(POOL, upperHalf, 1.00001)).rejects.toThrow('less than one tick');
    expect((await planPancakeswapPriceShock(POOL, poolAccount(0), 20)).pathTickArrays).toHaveLength(500);
    await expect(planPancakeswapPriceShock(POOL, poolAccount(0), 1e6)).rejects.toThrow(
      'crosses 2303 tick arrays, more than the 500'
    );
  });

  it('matches the program tick array start index', () => {
    expect([tickArrayStartIndex(-600, 15), tickArrayStartIndex(600, 10), tickArrayStartIndex(-1, 60)]).toEqual([
      -900, 600, -3600,
    ]);
  });

  it('rejects factors that are not a real price move', async () => {
    for (const factor of [0, -1, 1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(planPancakeswapPriceShock(POOL, poolAccount(0), factor)).rejects.toThrow('price factor');
    }
  });

  it('moves onto a missing tick array and keeps the liquidity when no tick is crossed', async () => {
    const plan = await planPancakeswapPriceShock(POOL, poolAccount(0), 4);
    const scenario = buildPancakeswapPriceShockScenario(
      plan,
      plan.pathTickArrays.map(() => null)
    );
    expect(scenario.overrides[0]).toMatchObject({
      values: { sqrt_price_x64: '36893235907517251584', tick_current: 13863, liquidity: '1000' },
    });
  });

  it('carries the liquidity of every initialized tick the move crosses', async () => {
    // Up to tick 30: crosses ticks 5 and 20 (added), not 45 which is past the destination.
    const up = await planPancakeswapPriceShock(POOL, poolAccount(0), 1.0001 ** 30.5);
    expect(up.newTickCurrent).toBe(30);
    expect(liquidityAfterShock(up, [tickArray(0, { 5: BigInt(200), 20: BigInt(-300), 45: BigInt(7) })])).toBe(
      BigInt(900)
    );

    // Down to tick -70: crosses -3 and -60 (subtracted), not -70 itself.
    const down = await planPancakeswapPriceShock(POOL, poolAccount(0), 1.0001 ** -69.5);
    expect(down.pathTickArrays.map((array) => array.startIndex)).toEqual([0, -60, -120]);
    const lower = tickArray(-60, { 57: BigInt(-50), 0: BigInt(400) });
    expect(liquidityAfterShock(down, [tickArray(0, {}), lower, tickArray(-120, { 50: BigInt(1) })])).toBe(BigInt(650));
    expect(liquidityAfterShock(down, [null, lower, null])).toBe(BigInt(650));

    expect(() => liquidityAfterShock(up, [tickArray(0, { 5: BigInt(-2000) })])).toThrow('negative active liquidity');
  });
});
