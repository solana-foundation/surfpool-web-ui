import { describe, expect, it } from 'vitest';
import {
  featuredAccountInputs,
  getFeaturedAccounts,
  getProtocolAiContext,
  resolveFeaturedAccount,
} from './featured-accounts';
import { BISONFI_FEATURED_MARKETS } from './pmms/bisonfi';
import { GOONFI_FEATURED_MARKETS } from './pmms/goonfi';
import { HUMIDIFI_FEATURED_MARKETS } from './pmms/humidifi';
import { SOLFI_FEATURED_MARKETS } from './pmms/solfi';

const [sol, usdt] = SOLFI_FEATURED_MARKETS;
const [goonSol, hype] = GOONFI_FEATURED_MARKETS;
const [humidSol] = HUMIDIFI_FEATURED_MARKETS;
const [bisonSol] = BISONFI_FEATURED_MARKETS;
const values = (templateId: string) => getFeaturedAccounts(templateId)?.options.map((option) => option.value);

describe('getFeaturedAccounts', () => {
  it('offers each GoonFi template the account kind it writes', () => {
    const markets = GOONFI_FEATURED_MARKETS.map((market) => market.market);
    expect(values('goonfi-reference-band')).toEqual(markets);
    expect(values('goonfi-size-impact')).toEqual(markets);
    expect(values('goonfi-price')).toEqual(GOONFI_FEATURED_MARKETS.map((market) => market.oracle));
    expect(values('goonfi-vault-balance')).toEqual(
      GOONFI_FEATURED_MARKETS.flatMap((market) => [market.baseVault, market.quoteVault])
    );
  });

  it('offers each HumidiFi template the account it writes', () => {
    expect(values('humidifi-price')?.[0]).toBe(humidSol.market);
    expect(values('humidifi-spread')?.[0]).toBe(humidSol.market);
    expect(values('humidifi-vault-balance')?.slice(0, 2)).toEqual([humidSol.baseVault, humidSol.quoteVault]);
    expect(values('humidifi-vault-balance')).toHaveLength(2 * HUMIDIFI_FEATURED_MARKETS.length);
  });

  it('offers each SolFi template the account kind it writes', () => {
    const markets = SOLFI_FEATURED_MARKETS.map((market) => market.market);
    expect(values('solfi-size-impact')).toEqual(markets);
    expect(values('solfi-swap-pressure')).toEqual(markets);
    expect(values('solfi-price')).toEqual(SOLFI_FEATURED_MARKETS.map((market) => market.oracle));
    expect(values('solfi-vault-balance')).toEqual(
      SOLFI_FEATURED_MARKETS.flatMap((market) => [market.baseVault, market.quoteVault])
    );
    expect(getFeaturedAccounts('kamino-reserve-config')).toBeUndefined();
    expect(getFeaturedAccounts('constructor')).toBeUndefined();
  });

  it('offers every BisonFi template the featured pools it writes', () => {
    for (const templateId of ['bisonfi-fair-value', 'bisonfi-depth', 'bisonfi-spread']) {
      expect(values(templateId)).toEqual(BISONFI_FEATURED_MARKETS.map((market) => market.market));
    }
    expect(new Set(values('bisonfi-fair-value')).size).toBe(BISONFI_FEATURED_MARKETS.length);
  });

  it("saves the picked account for a featured template and keeps other templates' addresses", () => {
    const pda = { pda: { programId: 'program', seeds: [] } };
    expect(resolveFeaturedAccount('goonfi-price', { pubkey: '' }, ` ${goonSol.oracle} `)).toEqual({
      pubkey: goonSol.oracle,
    });
    expect(resolveFeaturedAccount('goonfi-size-impact', { pubkey: '' }, '   ')).toBeUndefined();
    expect(resolveFeaturedAccount('humidifi-price', { pubkey: '' }, ` ${humidSol.market} `)).toEqual({
      pubkey: humidSol.market,
    });
    expect(resolveFeaturedAccount('humidifi-price', { pubkey: '' }, '   ')).toBeUndefined();
    expect(resolveFeaturedAccount('solfi-price', { pubkey: '' }, ` ${sol.oracle} `)).toEqual({ pubkey: sol.oracle });
    expect(resolveFeaturedAccount('solfi-size-impact', { pubkey: '' }, '   ')).toBeUndefined();
    expect(resolveFeaturedAccount('bisonfi-spread', { pubkey: '' }, ` ${bisonSol.market} `)).toEqual({
      pubkey: bisonSol.market,
    });
    expect(resolveFeaturedAccount('bisonfi-depth', { pubkey: '' }, '   ')).toBeUndefined();
    expect(resolveFeaturedAccount('kamino-reserve-config', pda, '')).toBe(pda);
  });
});

describe('featuredAccountInputs', () => {
  it('fills the market a featured HumidiFi vault belongs to', () => {
    expect(featuredAccountInputs('humidifi-vault-balance', humidSol.baseVault)).toEqual({ market: humidSol.market });
    expect(featuredAccountInputs('humidifi-vault-balance', humidSol.quoteVault)).toEqual({ market: humidSol.market });
  });

  it('clears the market for a typed vault and fills nothing for a market template', () => {
    expect(featuredAccountInputs('humidifi-vault-balance', '9NkuAWB4LgCVFV77omEkJEjXqgV5PGupwMTu3B3pBRhc')).toEqual({
      market: undefined,
    });
    expect(featuredAccountInputs('humidifi-price', humidSol.market)).toEqual({});
  });

  it("fills the oracle of a featured market or vault's market", () => {
    expect(featuredAccountInputs('goonfi-reference-band', hype.market)).toEqual({ oracle: hype.oracle });
    expect(featuredAccountInputs('goonfi-vault-balance', goonSol.baseVault)).toEqual({ oracle: goonSol.oracle });
    expect(featuredAccountInputs('solfi-size-impact', usdt.market)).toEqual({ oracle: usdt.oracle });
    expect(featuredAccountInputs('solfi-vault-balance', sol.quoteVault)).toEqual({ oracle: sol.oracle });
  });

  it('clears the oracle for a typed account and fills nothing for a template whose accounts name none', () => {
    expect(featuredAccountInputs('goonfi-size-impact', '9NkuAWB4LgCVFV77omEkJEjXqgV5PGupwMTu3B3pBRhc')).toEqual({
      oracle: undefined,
    });
    expect(featuredAccountInputs('goonfi-price', goonSol.oracle)).toEqual({});
    expect(featuredAccountInputs('solfi-size-impact', '9NkuAWB4LgCVFV77omEkJEjXqgV5PGupwMTu3B3pBRhc')).toEqual({
      oracle: undefined,
    });
    expect(featuredAccountInputs('solfi-price', sol.oracle)).toEqual({});
    expect(featuredAccountInputs('kamino-reserve-config', sol.market)).toEqual({});
  });

  it('fills nothing, since a BisonFi pool keeps itself alive', () => {
    expect(featuredAccountInputs('bisonfi-depth', bisonSol.market)).toEqual({});
  });
});

describe('getProtocolAiContext', () => {
  it("returns a registered protocol's context and nothing for any other protocol", () => {
    expect(getProtocolAiContext('goonfi')).toContain(goonSol.oracle);
    expect(getProtocolAiContext('humidifi')).toContain(humidSol.quoteVault);
    expect(getProtocolAiContext('solfi')).toContain(sol.quoteVault);
    expect(getProtocolAiContext('bisonfi')).toContain(bisonSol.market);
    expect(getProtocolAiContext('kamino')).toBeUndefined();
  });
});
