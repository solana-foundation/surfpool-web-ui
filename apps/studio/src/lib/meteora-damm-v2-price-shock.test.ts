import { stringify } from 'lossless-json';
import { describe, expect, it } from 'vitest';
import {
  buildDammV2FeeScenario,
  buildDammV2PriceShockScenario,
  METEORA_DAMM_V2_PROGRAM_ID,
  planDammV2Fee,
  planDammV2PriceShock,
  u64LeBytes,
} from './meteora-damm-v2-price-shock';

const POOL = '8Pm2kZpnxD3hoMmt4bjStX2Pw2Z9abpbHzZxMPqxPmie';

function poolAccount({
  mode = 0,
  liquidity = BigInt(0),
  sqrtMin = BigInt(0),
  sqrtMax = BigInt(0),
  sqrtPrice = BigInt(0),
  tokenA = BigInt(0),
  tokenB = BigInt(0),
}) {
  const data = new Uint8Array(1112);
  data.set([241, 154, 109, 4, 17, 177, 109, 188]);
  const view = new DataView(data.buffer);
  const setU128 = (offset: number, value: bigint) => {
    view.setBigUint64(offset, value & ((BigInt(1) << BigInt(64)) - BigInt(1)), true);
    view.setBigUint64(offset + 8, value >> BigInt(64), true);
  };
  setU128(360, liquidity);
  setU128(424, sqrtMin);
  setU128(440, sqrtMax);
  setU128(456, sqrtPrice);
  data[484] = mode;
  view.setBigUint64(680, tokenA, true);
  view.setBigUint64(688, tokenB, true);
  return { owner: METEORA_DAMM_V2_PROGRAM_ID, data };
}

// The SOL/USDC pool's live range, liquidity and price, as read on mainnet.
const CONCENTRATED = poolAccount({
  liquidity: BigInt('127179428291588464169616526569305'),
  sqrtMin: BigInt('4880549731789001291'),
  sqrtMax: BigInt('12236185739241331242'),
  sqrtPrice: BigInt('6258945984289128889'),
});

// 8Pm2kZpnxD3hoMmt4bjStX2Pw2Z9abpbHzZxMPqxPmie on mainnet at slot 475809020.
const MAINNET_POOL = {
  owner: METEORA_DAMM_V2_PROGRAM_ID,
  data: new Uint8Array(
    Buffer.from(
      '8ZptBBGxbbyAGgYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFAAUAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABpuIV/6rgYT7aH9jRhjANdrEOdwa6ztVmKDwAAAAAAHG+nrzvtutOj1l82qryXQxsbvkwtL24OR8pgIDRS9dYQ0NYQ5zgJFx/RmeIBqqgFav/PIludVxa5ECTKSrnPRGbnGR5t6lLn6PfGI9fA07q7s9iJzvjroOSTOA6HiedWMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAALZ7npfR4pEtbMjH/6CGPST/8oRfhdNq1GLRQUghFYggDXQmnxcDJgZisehPQQYAAAAAAAAAAAAAAAAAAAAAAAADpmslAAAAAIk7RwIAAAAAAAAAAAAAAAAAAAAAAAAAAEtS6W8fMrtDAAAAAAAAAAAqGi6JGarPqQAAAAAAAAAAgPCSWopECEQAAAAAAAAAAMf1mmgAAAAAAQAAAAAAAABKDMcdGg7tKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAO6QnFikle0EAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAW+RRDEMMV2xAVJdPAAAAANcSiwHYAQAAAAAAAAAAAABba8zGQwAAAAAAAAAAAAAA/X/HcHIAAADkIetmEAAAAAAAAAAAAAAAAAAAAAAAAAD6AAAAAAAAAAAAAAAAAAAAtnuel9HikS1syMf/oIY9JP/yhF+F02rUYtFBSCEViCC9PPOJGw4AACb0JuIBAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      'base64'
    )
  ),
};

describe('meteora damm v2 price shock', () => {
  it('moves a concentrated pool and derives both tracked reserves from its liquidity', () => {
    expect(planDammV2PriceShock(POOL, CONCENTRATED, 1.1)).toMatchObject({
      liquidity: BigInt('127179428291588464169616526569305'),
      sqrtPrice: BigInt('6564437928541476710'),
      tokenA: BigInt('8980286113728'),
      tokenB: BigInt('629347738785'),
    });
    expect(() => planDammV2PriceShock(POOL, CONCENTRATED, 0.25)).toThrow("leaves the pool's price range");
  });

  it('moves a compounding pool along x * y = k and derives its price', () => {
    const pool = poolAccount({
      mode: 2,
      liquidity: BigInt('79432233920349837312'),
      tokenA: BigInt(27_134_832),
      tokenB: BigInt(232_490_568),
    });
    expect(planDammV2PriceShock(POOL, pool, 4)).toMatchObject({
      liquidity: BigInt('79432233920349837312'),
      sqrtPrice: BigInt('107991312342960095158'),
      tokenA: BigInt(13_567_416),
      tokenB: BigInt(464_981_136),
    });
  });

  it('reads a captured mainnet pool at the offsets its IDL gives', () => {
    expect(planDammV2PriceShock(POOL, MAINNET_POOL, 1.1)).toMatchObject({
      mode: 0,
      liquidity: BigInt('126869018809570332773825724707853'),
      sqrtPrice: BigInt('5141516416797579096'),
      tokenA: BigInt('14307061750931'),
      tokenB: BigInt('97297393247'),
    });
    expect(planDammV2Fee(POOL, MAINNET_POOL, 500).cliffFeeNumerator).toBe(50_000_000);
  });

  it('refuses accounts that are not DAMM v2 pools', () => {
    expect(() => planDammV2PriceShock(POOL, { ...CONCENTRATED, owner: 'other' }, 2)).toThrow('not the DAMM v2 program');
    expect(() => planDammV2PriceShock(POOL, { ...CONCENTRATED, data: new Uint8Array(904) }, 2)).toThrow(
      'not a DAMM v2 Pool'
    );
  });

  it('names the pool and overrides it through the given template', () => {
    const scenario = buildDammV2PriceShockScenario(planDammV2PriceShock(POOL, CONCENTRATED, 1.1), 'template');
    expect(scenario.name).toBe('Meteora DAMM v2 Price Shock (8Pm2kZ…)');
    expect(scenario.overrides[0]).toMatchObject({ templateId: 'template', account: { pubkey: POOL } });
  });

  it('posts the price and the planned liquidity as strings and the reserves as exact JSON numbers', () => {
    const plan = planDammV2PriceShock(POOL, CONCENTRATED, 1.1);
    const values = buildDammV2PriceShockScenario(plan, 'template').overrides[0].values;
    expect(stringify(values)).toBe(
      '{"sqrt_price":"6564437928541476710","liquidity":"127179428291588464169616526569305",' +
        '"token_a_amount":8980286113728,"token_b_amount":629347738785,' +
        '"pool_fees.dynamic_fee.sqrt_price_reference":"6564437928541476710"}'
    );
  });
});

const DATA = 'pool_fees.base_fee.base_fee_info.data';

describe('u64 little-endian bytes', () => {
  it('splits a u64 into its eight little-endian bytes', () => {
    expect(u64LeBytes(0)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(u64LeBytes(1)).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
    expect(u64LeBytes(50_000_000)).toEqual([128, 240, 250, 2, 0, 0, 0, 0]);
    expect(u64LeBytes(BigInt('18446744073709551615'))).toEqual([255, 255, 255, 255, 255, 255, 255, 255]);
  });

  it('refuses a value past u64, negative, or not whole', () => {
    for (const value of [BigInt('18446744073709551616'), BigInt(-1), -1, 1.5, Number.NaN, 2 ** 64]) {
      expect(() => u64LeBytes(value)).toThrow('is not a whole number from 0 to 18446744073709551615');
    }
  });
});

describe('meteora damm v2 fee', () => {
  it('holds the base fee flat at the given basis points', () => {
    const plan = planDammV2Fee(POOL, CONCENTRATED, 500);
    expect(plan.cliffFeeNumerator).toBe(50_000_000);

    const scenario = buildDammV2FeeScenario(plan, 'meteora-damm-v2-pool-fees');
    expect(scenario.name).toBe('Meteora DAMM v2 Fee (8Pm2kZ…)');
    expect(scenario.overrides[0]).toMatchObject({
      templateId: 'meteora-damm-v2-pool-fees',
      scenarioRelativeSlot: 0,
      fetchBeforeUse: true,
      account: { pubkey: POOL },
    });
  });

  it('writes the fee into data bytes 0..8 and zeroes reduction_factor in bytes 24..32, nothing else', () => {
    const values = buildDammV2FeeScenario(planDammV2Fee(POOL, CONCENTRATED, 500), 'template').overrides[0].values;
    expect(stringify(values)).toBe(
      `{${[128, 240, 250, 2, 0, 0, 0, 0].map((byte, i) => `"${DATA}.${i}":${byte}`).join(',')},` +
        `${[24, 25, 26, 27, 28, 29, 30, 31].map((i) => `"${DATA}.${i}":0`).join(',')}}`
    );
  });

  it('refuses a pool on the deprecated rate limiter', () => {
    const rateLimited = poolAccount({});
    rateLimited.data[16] = 2;
    expect(() => planDammV2Fee(POOL, rateLimited, 500)).toThrow('deprecated rate limiter');
  });

  it('refuses fees outside 1 to 5000 whole basis points', () => {
    for (const bps of [0, 5001, 2.5, Number.NaN]) {
      expect(() => planDammV2Fee(POOL, CONCENTRATED, bps)).toThrow('whole number of basis points');
    }
  });
});
