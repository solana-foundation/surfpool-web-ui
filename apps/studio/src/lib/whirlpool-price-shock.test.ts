import { describe, expect, it } from 'vitest';
import {
  assertTickArrayExists,
  DYNAMIC_TICK_ARRAY_DISCRIMINATOR,
  DYNAMIC_TICK_BITMAP_OFFSET,
  DYNAMIC_TICKS_OFFSET,
  LIQUIDITY_OFFSET,
  liquidityAfterShock,
  MAX_PATH_TICK_ARRAYS,
  planWhirlpoolPriceShock,
  POOL_STATE_LEN,
  SQRT_PRICE_OFFSET,
  TICK_ARRAY_DISCRIMINATOR,
  TICK_ARRAY_LEN,
  TICK_CURRENT_INDEX_OFFSET,
  TICK_LEN,
  TICK_SPACING_OFFSET,
  TICKS_OFFSET,
  WHIRLPOOL_DISCRIMINATOR,
  WHIRLPOOL_PROGRAM_ID,
} from './whirlpool-price-shock';

const POOL = 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE';

// A tick-spacing-1 pool at sqrt price 2^64 (price 1, tick 0).
const data = new Uint8Array(POOL_STATE_LEN);
data.set(WHIRLPOOL_DISCRIMINATOR);
new DataView(data.buffer).setUint16(TICK_SPACING_OFFSET, 1, true);
new DataView(data.buffer).setBigUint64(SQRT_PRICE_OFFSET + 8, BigInt(1), true);
new DataView(data.buffer).setBigUint64(LIQUIDITY_OFFSET, BigInt(1000), true);
const poolAccount = { owner: WHIRLPOOL_PROGRAM_ID, data };

function writeLiquidityNet(view: DataView, offset: number, liquidityNet: bigint) {
  view.setBigInt64(offset, BigInt.asIntN(64, liquidityNet), true);
  view.setBigInt64(offset + 8, liquidityNet < BigInt(0) ? BigInt(-1) : BigInt(0), true);
}

function tickArray(ticks: Record<number, bigint>) {
  const bytes = new Uint8Array(TICK_ARRAY_LEN);
  const view = new DataView(bytes.buffer);
  bytes.set(TICK_ARRAY_DISCRIMINATOR);
  for (const [slot, liquidityNet] of Object.entries(ticks)) {
    const offset = TICKS_OFFSET + Number(slot) * TICK_LEN;
    bytes[offset] = 1;
    writeLiquidityNet(view, offset + 1, liquidityNet);
  }
  return { owner: WHIRLPOOL_PROGRAM_ID, data: bytes };
}

// An uninitialized tick is one tag byte; an initialized one is the tag plus 112 bytes of tick data.
function dynamicTickArray(ticks: Record<number, bigint>) {
  const bytes = new Uint8Array(DYNAMIC_TICKS_OFFSET + 88 + Object.keys(ticks).length * (TICK_LEN - 1));
  const view = new DataView(bytes.buffer);
  bytes.set(DYNAMIC_TICK_ARRAY_DISCRIMINATOR);
  let bitmap = BigInt(0);
  let offset = DYNAMIC_TICKS_OFFSET;
  for (let slot = 0; slot < 88; slot++) {
    const liquidityNet = ticks[slot];
    if (liquidityNet === undefined) {
      offset += 1;
      continue;
    }
    bitmap |= BigInt(1) << BigInt(slot);
    bytes[offset] = 1;
    writeLiquidityNet(view, offset + 1, liquidityNet);
    offset += TICK_LEN;
  }
  view.setBigUint64(DYNAMIC_TICK_BITMAP_OFFSET, BigInt.asUintN(64, bitmap), true);
  view.setBigUint64(DYNAMIC_TICK_BITMAP_OFFSET + 8, bitmap >> BigInt(64), true);
  return { owner: WHIRLPOOL_PROGRAM_ID, data: bytes };
}

function suggestedFactor(plan: Awaited<ReturnType<typeof planWhirlpoolPriceShock>>): number {
  try {
    assertTickArrayExists(plan, null);
  } catch (error) {
    return Number(/is (\S+)\.$/.exec((error as Error).message)?.[1]);
  }
  throw new Error('expected the missing tick array to be rejected');
}

describe('Whirlpool price shock', () => {
  it('reads the fields at the offsets the bundled IDL gives', () => {
    // IDL order: discriminator 8, whirlpools_config 32, whirlpool_bump 1, tick_spacing 2, fee_tier_index_seed 2,
    // fee_rate 2, protocol_fee_rate 2, liquidity 16, sqrt_price 16, tick_current_index 4.
    expect(WHIRLPOOL_DISCRIMINATOR).toEqual([63, 149, 209, 12, 225, 128, 99, 9]);
    expect(TICK_SPACING_OFFSET).toBe(8 + 32 + 1);
    expect(LIQUIDITY_OFFSET).toBe(TICK_SPACING_OFFSET + 2 + 2 + 2 + 2);
    expect(SQRT_PRICE_OFFSET).toBe(LIQUIDITY_OFFSET + 16);
    expect(TICK_CURRENT_INDEX_OFFSET).toBe(SQRT_PRICE_OFFSET + 16);
  });

  it('halves and quadruples the price, landing in the middle of the nearest tick', async () => {
    const halved = await planWhirlpoolPriceShock(POOL, poolAccount, 0.5);
    const quadrupled = await planWhirlpoolPriceShock(POOL, poolAccount, 4);

    expect(Number(halved.newSqrtPrice) / 2 ** 64).toBeCloseTo(Math.SQRT1_2, 4);
    expect(halved).toMatchObject({ newTickCurrentIndex: -6932, tickArrayStartIndex: -6952 });
    expect(Number(quadrupled.newSqrtPrice) / 2 ** 64).toBeCloseTo(2, 3);
    expect(quadrupled).toMatchObject({
      newTickCurrentIndex: 13863,
      tickArrayStartIndex: 13816,
      tickArray: 'GtpuS8hUCDTzME7YENqarRQ51uxBziaXuyMjEFAMU53R',
    });
  });

  it('keeps the price inside the tick it writes, even when the factor lands on a tick boundary', async () => {
    for (const ticks of [2, 100, 1000, 13863, -2, -100, -1000, -6932]) {
      const plan = await planWhirlpoolPriceShock(POOL, poolAccount, 1.0001 ** ticks);
      expect(Math.abs(plan.newTickCurrentIndex - ticks)).toBeLessThanOrEqual(1);
      const tickOfPrice = (2 * Math.log(Number(plan.newSqrtPrice) / 2 ** 64)) / Math.log(1.0001);
      expect(tickOfPrice).toBeCloseTo(plan.newTickCurrentIndex + 0.5, 3);
    }
  });

  it('refuses a move under one tick that the mid-tick price would turn the other way', async () => {
    const poolAt = (tick: number) => {
      const moved = new Uint8Array(data);
      const sqrtPrice = BigInt(Math.round(2 ** 64 * 1.0001 ** (tick / 2)));
      const view = new DataView(moved.buffer);
      view.setBigUint64(SQRT_PRICE_OFFSET, sqrtPrice & ((BigInt(1) << BigInt(64)) - BigInt(1)), true);
      view.setBigUint64(SQRT_PRICE_OFFSET + 8, sqrtPrice >> BigInt(64), true);
      return { owner: WHIRLPOOL_PROGRAM_ID, data: moved };
    };

    await expect(planWhirlpoolPriceShock(POOL, poolAt(0.25), 0.99999)).rejects.toThrow('less than one tick');
    await expect(planWhirlpoolPriceShock(POOL, poolAt(0.75), 1.00001)).rejects.toThrow('less than one tick');

    const up = await planWhirlpoolPriceShock(POOL, poolAt(0.25), 1.00001);
    expect(up.newTickCurrentIndex).toBe(0);
    expect(up.newSqrtPrice > BigInt(Math.round(2 ** 64 * 1.0001 ** (0.25 / 2)))).toBe(true);
    const down = await planWhirlpoolPriceShock(POOL, poolAt(0.75), 0.9999);
    expect(down.newTickCurrentIndex).toBe(-1);
  });

  it('refuses a move that crosses more tick arrays than it reads', async () => {
    await expect(planWhirlpoolPriceShock(POOL, poolAccount, 1.0001 ** (88 * MAX_PATH_TICK_ARRAYS))).rejects.toThrow(
      `crosses ${MAX_PATH_TICK_ARRAYS + 1} tick arrays, more than the ${MAX_PATH_TICK_ARRAYS} this preset reads`
    );
    const widest = await planWhirlpoolPriceShock(POOL, poolAccount, 1.0001 ** (88 * MAX_PATH_TICK_ARRAYS - 1));
    expect(widest.pathTickArrays).toHaveLength(MAX_PATH_TICK_ARRAYS);
  });

  it('rejects bad factors and foreign accounts', async () => {
    for (const factor of [0, -1, 1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(planWhirlpoolPriceShock(POOL, poolAccount, factor)).rejects.toThrow();
    }
    await expect(planWhirlpoolPriceShock(POOL, { data, owner: POOL }, 2)).rejects.toThrow('not the Whirlpool program');
  });

  it('names the missing tick array and the largest safe factor', async () => {
    const plan = await planWhirlpoolPriceShock(POOL, poolAccount, 4);

    expect(() => assertTickArrayExists(plan, null)).toThrow(
      `tick array ${plan.tickArray} (start index 13816) does not exist, so a swap could not resume from tick 13863. ` +
        "The largest factor that stays on the pool's current tick array [0, 87] is 1.00873."
    );
  });

  it('suggests a tiny factor with significant digits rather than six decimals', async () => {
    // A spacing-128 pool at tick 0 whose array starts 11264 ticks lower: the edge factor is about 0.32.
    const wide = new Uint8Array(data);
    new DataView(wide.buffer).setUint16(TICK_SPACING_OFFSET, 128, true);
    new DataView(wide.buffer).setInt32(TICK_CURRENT_INDEX_OFFSET, 11263, true);
    const plan = await planWhirlpoolPriceShock(POOL, { owner: WHIRLPOOL_PROGRAM_ID, data: wide }, 1e-9);

    expect(() => assertTickArrayExists(plan, null)).toThrow(/is 0\.324\d{3}\.$/);
    expect(suggestedFactor(plan)).toBeGreaterThan(1.0001 ** -11263);
  });

  it('rounds the suggested factor toward the inside of the current array', async () => {
    const plan = await planWhirlpoolPriceShock(POOL, poolAccount, 4);
    const followUp = await planWhirlpoolPriceShock(POOL, poolAccount, suggestedFactor(plan));
    expect(followUp.tickArrayStartIndex).toBe(0);

    const halved = await planWhirlpoolPriceShock(POOL, poolAccount, 0.5);
    expect(() => assertTickArrayExists(halved, null)).toThrow(
      'already sits on the edge of its current tick array [0, 87]'
    );
  });

  it('carries the liquidity of every initialized tick the move crosses', async () => {
    // Up to tick 50: crosses ticks 5 and 40 (added), not 60 which is past the destination.
    const up = await planWhirlpoolPriceShock(POOL, poolAccount, 1.0001 ** 50.5);
    expect(up.newTickCurrentIndex).toBe(50);
    expect(liquidityAfterShock(up, [tickArray({ 5: BigInt(200), 40: BigInt(-300), 60: BigInt(7) })])).toBe(BigInt(900));

    // Down to tick -100: crosses ticks -3 and -90 in the array starting at -88 and below (subtracted).
    const down = await planWhirlpoolPriceShock(POOL, poolAccount, 1.0001 ** -99.5);
    expect(down.pathTickArrays.map((array) => array.startIndex)).toEqual([0, -88, -176]);
    const lower = tickArray({ 85: BigInt(-50), 0: BigInt(400) });
    // Slot 85 of the array at -88 is tick -3; slot 0 is tick -88; slot 76 of the array at -176 is tick -100 (not crossed).
    expect(liquidityAfterShock(down, [tickArray({}), lower, tickArray({ 76: BigInt(1) })])).toBe(BigInt(650));

    // A missing array on the path holds no initialized ticks.
    expect(liquidityAfterShock(down, [null, lower, null])).toBe(BigInt(650));
  });

  it('reads dynamic tick arrays, alone or mixed with fixed ones, like fixed ones', async () => {
    const up = await planWhirlpoolPriceShock(POOL, poolAccount, 1.0001 ** 50.5);
    expect(liquidityAfterShock(up, [dynamicTickArray({ 5: BigInt(200), 40: BigInt(-300), 60: BigInt(7) })])).toBe(
      BigInt(900)
    );

    // Slot 85 sits in the bitmap's upper 64 bits.
    const down = await planWhirlpoolPriceShock(POOL, poolAccount, 1.0001 ** -99.5);
    const lower = dynamicTickArray({ 85: BigInt(-50), 0: BigInt(400) });
    expect(liquidityAfterShock(down, [tickArray({}), lower, dynamicTickArray({ 76: BigInt(1) })])).toBe(BigInt(650));
    expect(() => assertTickArrayExists(down, dynamicTickArray({}))).not.toThrow();
  });

  it('rejects a dynamic tick array whose tags disagree with its bitmap', async () => {
    const up = await planWhirlpoolPriceShock(POOL, poolAccount, 1.0001 ** 50.5);
    const array = dynamicTickArray({ 5: BigInt(200) });
    array.data[DYNAMIC_TICKS_OFFSET + 5] = 0;

    expect(() => liquidityAfterShock(up, [array])).toThrow(
      `dynamic tick array ${up.tickArray} has a tick tag at byte ${DYNAMIC_TICKS_OFFSET + 5} that disagrees with its bitmap`
    );
  });

  it('rejects a dynamic tick array that ends before the ticks its bitmap declares', async () => {
    const up = await planWhirlpoolPriceShock(POOL, poolAccount, 1.0001 ** 50.5);
    const array = dynamicTickArray({ 5: BigInt(200) });
    const truncated = { owner: WHIRLPOOL_PROGRAM_ID, data: array.data.subarray(0, DYNAMIC_TICKS_OFFSET + 90) };

    expect(() => liquidityAfterShock(up, [truncated])).toThrow(
      `dynamic tick array ${up.tickArray} (${DYNAMIC_TICKS_OFFSET + 90} bytes) ends before the ticks its bitmap declares`
    );
  });

  it('rejects a tick array of an unknown layout', async () => {
    const up = await planWhirlpoolPriceShock(POOL, poolAccount, 1.0001 ** 50.5);
    const unknown = { owner: WHIRLPOOL_PROGRAM_ID, data: new Uint8Array(TICK_ARRAY_LEN) };
    const message = `tick array ${up.tickArray} (${TICK_ARRAY_LEN} bytes) is neither a ${TICK_ARRAY_LEN}-byte TickArray nor a DynamicTickArray`;

    expect(() => liquidityAfterShock(up, [unknown])).toThrow(message);
  });

  it('rejects a crossing that would leave negative liquidity', async () => {
    const up = await planWhirlpoolPriceShock(POOL, poolAccount, 1.0001 ** 50.5);
    expect(() => liquidityAfterShock(up, [tickArray({ 5: BigInt(-2000) })])).toThrow('negative active liquidity');
  });
});
