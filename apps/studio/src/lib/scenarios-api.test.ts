import { getAddressDecoder } from '@solana/kit';
import { LosslessNumber } from 'lossless-json';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { callMCPTool, fetchMCPTools } from './ai-client';
import {
  buildAiPrompt,
  buildUpdatePayload,
  createdScenarioIdFromToolResult,
  createPhoenixCollateralLiquidationScenario,
  createPhoenixMaintenanceMarginScenario,
  createPhoenixMarketMoveScenario,
  createPhoenixOraclePriceScenario,
  createPumpGraduationScenario,
  createPumpSwapPriceShockScenario,
  createRaydiumAmmPoolStatusScenario,
  createRaydiumClmmFeeTierScenario,
  createRaydiumClmmPriceShockScenario,
  createRaydiumCpmmPriceShockScenario,
  createScenarioPayload,
  fetchDynamicRefOptions,
  fetchPhoenixTraderPositions,
  flattenOverrideValues,
  parseScenariosJson,
  scenarioDownloadFile,
  scenarioImportPayload,
  scenarioToBentoItem,
  serializeScenarioJson,
  snapshotDownloadContents,
  toScenarioNumber,
} from './scenarios-api';
import type { Scenario } from './scenarios-data';

vi.mock('./ai-client', () => ({
  callMCPTool: vi.fn(),
  fetchMCPTools: vi.fn(async () => ({ tools: [], sessionId: 'session' })),
}));

const callMcpToolMock = vi.mocked(callMCPTool);
const fetchMcpToolsMock = vi.mocked(fetchMCPTools);
const fetchMock = vi.fn();

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const baseScenario: Scenario = {
  id: 'test-123',
  name: 'Test Scenario',
  description: 'A test scenario',
  status: 'active',
  created_at: '2025-01-01T00:00:00Z',
  updated_at: '2025-01-02T00:00:00Z',
  steps: [
    {
      id: 'step-1',
      name: 'Step 1',
      type: 'slot',
      actions: [
        { protocolId: 'pyth', actionId: 'price-update', protocol: 'Pyth', action: 'Update Price' },
        { protocolId: 'raydium', actionId: 'swap', protocol: 'Raydium', action: 'Swap' },
      ],
    },
    {
      id: 'step-2',
      name: 'Step 2',
      type: 'slot',
      actions: [{ protocolId: 'kamino', actionId: 'liquidate', protocol: 'Kamino', action: 'Liquidate' }],
    },
  ],
};

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('createPumpGraduationScenario', () => {
  it('calls the specialized MCP tool without an LLM', async () => {
    fetchMcpToolsMock.mockResolvedValue({ tools: [], sessionId: 'session-id' });
    callMcpToolMock.mockResolvedValue({
      content: [
        {
          type: 'text',
          text: JSON.stringify({ error: null, url: 'http://studio/scenarios?id=scenario-id&tab=editor' }),
        },
      ],
    });

    await expect(createPumpGraduationScenario('http://studio', ' mint ')).resolves.toEqual({ id: 'scenario-id' });
    expect(callMcpToolMock).toHaveBeenCalledWith(
      'http://studio',
      'create_pump_graduation_scenario',
      { tokenMint: 'mint' },
      'session-id'
    );
  });

  it('surfaces MCP validation failures', async () => {
    fetchMcpToolsMock.mockResolvedValue({ tools: [], sessionId: 'session-id' });
    callMcpToolMock.mockResolvedValue({
      content: [{ type: 'text', text: JSON.stringify({ error: 'Bonding curve is already complete', url: null }) }],
    });

    await expect(createPumpGraduationScenario('http://studio', 'mint')).rejects.toThrow(
      'Bonding curve is already complete'
    );
  });
});

describe('createPumpSwapPriceShockScenario', () => {
  it('creates a generic scenario from the existing PumpSwap template', async () => {
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(crypto, 'randomUUID')
      .mockReturnValueOnce('11111111-1111-4111-8111-111111111111')
      .mockReturnValueOnce('22222222-2222-4222-8222-222222222222');
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse([{ id: 'pump-amm-canonical-pool', address: { pda: { programId: 'pump', seeds: [] } } }])
      )
      .mockResolvedValueOnce(jsonResponse({ id: '11111111-1111-4111-8111-111111111111' }));

    await expect(
      createPumpSwapPriceShockScenario('http://studio', ' mint ', ' 15000000000000 ', true)
    ).resolves.toEqual({ id: '11111111-1111-4111-8111-111111111111' });
    expect(fetchMock).toHaveBeenNthCalledWith(1, 'http://studio/v1/scenarios/templates');

    const postRequest = fetchMock.mock.calls[1];
    expect(postRequest[0]).toBe('http://studio/v1/scenarios');
    const init = postRequest[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      id: '11111111-1111-4111-8111-111111111111',
      name: 'PumpSwap Price Shock',
      description: 'Shift a canonical PumpSwap pool price through its virtual quote reserves.',
      overrides: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          templateId: 'pump-amm-canonical-pool',
          values: { base_mint: 'mint', virtual_quote_reserves: 15000000000000 },
          scenarioRelativeSlot: 1,
          label: 'PumpSwap virtual quote reserve shock',
          enabled: true,
          fetchBeforeUse: true,
          account: { pda: { programId: 'pump', seeds: [] } },
        },
      ],
      tags: ['pumpswap', 'price-shock'],
    });
  });

  it('preserves the full u64 value in the scenario JSON', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse([{ id: 'pump-amm-canonical-pool', address: { pda: { programId: 'pump', seeds: [] } } }])
      )
      .mockResolvedValueOnce(jsonResponse({ id: 'scenario-id' }));

    await createPumpSwapPriceShockScenario('http://studio', 'mint', '18446744073709551615', true);

    const init = fetchMock.mock.calls[1][1] as RequestInit;
    expect(init.body).toContain('"virtual_quote_reserves":18446744073709551615');
  });

  it('posts fetchBeforeUse off when the caller turns it off', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse([{ id: 'pump-amm-canonical-pool', address: { pda: { programId: 'pump', seeds: [] } } }])
      )
      .mockResolvedValueOnce(jsonResponse({ id: 'scenario-id' }));

    await createPumpSwapPriceShockScenario('http://studio', 'mint', '1', false);

    const override = JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string).overrides[0];
    expect(override.fetchBeforeUse).toBe(false);
  });

  it('surfaces generic scenario API failures', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse([{ id: 'pump-amm-canonical-pool', address: { pda: { programId: 'pump', seeds: [] } } }])
      )
      .mockResolvedValueOnce(new Response('Scenario store unavailable', { status: 503 }));

    await expect(createPumpSwapPriceShockScenario('http://studio', 'mint', '1', true)).rejects.toThrow(
      'Scenario store unavailable'
    );
  });
});

describe('Phoenix scenarios', () => {
  const templates = (...ids: string[]) =>
    jsonResponse(ids.map((id) => ({ id, address: { pubkey: 'perp-asset-map' } })));
  const mockPost = (templateId: string, posted: Response) => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockResolvedValueOnce(templates(templateId, 'phoenix-market-uncross')).mockResolvedValueOnce(posted);
  };
  const postedScenario = () => JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string);

  it.each([
    [createPhoenixMarketMoveScenario, 'phoenix-market-move', 'target_ticks'],
    [createPhoenixOraclePriceScenario, 'phoenix-oracle-price', 'target_ticks'],
    [createPhoenixMaintenanceMarginScenario, 'phoenix-market-risk-factors', 'maintenanceRiskFactor'],
  ] as const)(
    '%#: posts the template with its map address and string values, keeping the local copy',
    async (create, templateId, field) => {
      mockPost(templateId, jsonResponse({ id: 'phoenix-market' }));

      await expect(create('http://studio', ' SOL ', ' 6000 ')).resolves.toEqual({ id: 'phoenix-market' });
      expect(fetchMock.mock.calls[1][0]).toBe('http://studio/v1/scenarios');
      expect(postedScenario().overrides[0]).toMatchObject({
        templateId,
        values: { symbol: 'SOL', [field]: '6000' },
        fetchBeforeUse: false,
        account: { pubkey: 'perp-asset-map' },
      });
    }
  );

  it('follows a market move with the uncross of the same market, in the same slot', async () => {
    mockPost('phoenix-market-move', jsonResponse({ id: 'phoenix-market' }));

    await createPhoenixMarketMoveScenario('http://studio', ' SOL ', ' 6000 ');
    const shared = { scenarioRelativeSlot: 0, fetchBeforeUse: false, account: { pubkey: 'perp-asset-map' } };
    expect(postedScenario().overrides).toMatchObject([
      { ...shared, templateId: 'phoenix-market-move', values: { symbol: 'SOL', target_ticks: '6000' } },
      { ...shared, templateId: 'phoenix-market-uncross', values: { symbol: 'SOL' } },
    ]);
  });

  it('posts fetchBeforeUse on every override when the caller turns it on', async () => {
    mockPost('phoenix-market-move', jsonResponse({ id: 'phoenix-market' }));

    await createPhoenixMarketMoveScenario('http://studio', 'SOL', '6000', true);
    expect(postedScenario().overrides.map((override: any) => override.fetchBeforeUse)).toEqual([true, true]);
  });

  it("posts one slot-0 scenario that sets each trader's effective collateral in USDC", async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse([{ id: 'phoenix-trader-collateral' }]))
      .mockResolvedValueOnce(jsonResponse({ id: 'phoenix-collateral' }));
    const traders = [
      { trader: 'hot', collateral: '-5030916850' },
      { trader: 'cold', collateral: '750607480' },
    ];

    await createPhoenixCollateralLiquidationScenario('http://studio', traders);
    const { name, overrides } = postedScenario();
    const field = 'effective_collateral_usdc';
    const shared = { scenarioRelativeSlot: 0, fetchBeforeUse: false, templateId: 'phoenix-trader-collateral' };
    expect(name).toBe('Phoenix 2-Trader Collateral Liquidation');
    expect(overrides).toHaveLength(2);
    expect(overrides).toMatchObject([
      { ...shared, account: { pubkey: 'hot' }, values: { [field]: '-5030.916850' } },
      { ...shared, account: { pubkey: 'cold' }, values: { [field]: '750.607480' } },
    ]);
  });

  it('moves the markets one slot after the traders are set, reading margins after those moves', async () => {
    const moves = [{ symbol: 'SOL', targetTicks: '10200' }];
    vi.mocked(callMCPTool).mockResolvedValueOnce({ content: [{ type: 'text', text: '{}' }] });
    await fetchPhoenixTraderPositions('http://studio', 'http://rpc', 'trader', moves);
    const args = { trader: 'trader', moves };
    expect(callMCPTool).toHaveBeenCalledWith('http://studio', 'list_phoenix_trader_positions', args, 'session');

    const templates = [
      { id: 'phoenix-trader-cancel-orders', address: 'map' },
      { id: 'phoenix-trader-collateral' },
      { id: 'phoenix-market-move', address: 'map' },
      { id: 'phoenix-market-uncross', address: 'map' },
    ];
    const traders = [{ trader: 'cold', collateral: '9' }];
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockResolvedValueOnce(jsonResponse(templates)).mockResolvedValueOnce(jsonResponse({ id: 'price-move' }));
    await createPhoenixCollateralLiquidationScenario('http://studio', traders, moves);
    const { name, overrides } = postedScenario();
    expect(name).toBe('Phoenix 1-Trader Price-Move Liquidation');
    expect(overrides).toMatchObject([
      {
        templateId: 'phoenix-trader-cancel-orders',
        scenarioRelativeSlot: 0,
        account: 'map',
        values: { trader: 'cold' },
      },
      {
        templateId: 'phoenix-trader-collateral',
        scenarioRelativeSlot: 0,
        account: { pubkey: 'cold' },
        values: { effective_collateral_usdc: '0.000009' },
      },
      { templateId: 'phoenix-market-move', scenarioRelativeSlot: 1, account: 'map', values: { target_ticks: '10200' } },
      { templateId: 'phoenix-market-uncross', scenarioRelativeSlot: 1, account: 'map', values: { symbol: 'SOL' } },
    ]);
  });

  it('reads the positions and margin of a trader from the Phoenix MCP tool', async () => {
    const positions = [
      { symbol: 'SOL', orderbook: 'book', side: 'short', baseLots: '25000', maintenanceMarginQuoteLots: '1' },
    ];
    const traderPositions = { trader: 'trader', positions, hot: true, margin: { liquidatable: false } };
    vi.mocked(callMCPTool).mockResolvedValueOnce({
      content: [{ type: 'text', text: JSON.stringify(traderPositions) }],
    });
    await expect(fetchPhoenixTraderPositions('http://studio', 'http://127.0.0.1:18899', ' trader ')).resolves.toEqual(
      traderPositions
    );
    expect(callMCPTool).toHaveBeenCalledWith(
      'http://studio',
      'list_phoenix_trader_positions',
      { trader: 'trader', surfnetPort: 18899 },
      'session'
    );

    vi.mocked(callMCPTool).mockResolvedValueOnce({
      content: [{ type: 'text', text: JSON.stringify({ error: 'not a Phoenix trader' }) }],
    });
    await expect(fetchPhoenixTraderPositions('http://studio', 'http://rpc', 'trader')).rejects.toThrow(
      'not a Phoenix trader'
    );
  });

  it('surfaces failed requests', async () => {
    mockPost('phoenix-market-risk-factors', new Response('Scenario store unavailable', { status: 503 }));

    await expect(createPhoenixMaintenanceMarginScenario('http://studio', 'SOL', '6000')).rejects.toThrow(
      'Scenario store unavailable'
    );
  });
});

describe('fetchDynamicRefOptions', () => {
  it('returns each live market with its orderbook address and unit inputs from the list_phoenix_markets tool', async () => {
    vi.mocked(callMCPTool).mockResolvedValue({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            perpAssetMap: 'map1',
            count: 2,
            symbols: ['BTC', 'SOL'],
            markets: [
              {
                symbol: 'BTC',
                orderbook: 'btcBook',
                markTicks: 83391,
                tickSize: 100,
                baseLotDecimals: 4,
                backstopRiskFactorBps: 2000,
              },
              { symbol: 'SOL', orderbook: 'solBook', markTicks: 11755 },
            ],
          }),
        },
      ],
    });

    await expect(
      fetchDynamicRefOptions('http://studio', 'http://127.0.0.1:8899', 'list_phoenix_markets')
    ).resolves.toEqual([
      {
        value: 'BTC',
        address: 'btcBook',
        markTicks: 83391,
        tickSize: 100,
        baseLotDecimals: 4,
        backstopRiskFactorBps: 2000,
      },
      { value: 'SOL', address: 'solBook', markTicks: 11755 },
    ]);
    expect(callMCPTool).toHaveBeenCalledWith('http://studio', 'list_phoenix_markets', { surfnetPort: 8899 }, 'session');
  });

  it('falls back to [] when the tool reports an error', async () => {
    vi.mocked(callMCPTool).mockResolvedValue({
      content: [{ type: 'text', text: JSON.stringify({ error: 'no surfnet on that port' }) }],
    });

    await expect(fetchDynamicRefOptions('http://studio', 'http://rpc', 'list_phoenix_markets')).resolves.toEqual([]);
  });
});

describe('Raydium scenarios', () => {
  const pool = '3ucNos4NbumPLZNWztqGHNFFgkHeRMBQAVemeeomsUxv';
  const clmm = 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK';
  const accounts = (...data: Uint8Array[]) =>
    jsonResponse({
      result: {
        value: data.map((bytes) => ({ owner: clmm, data: [Buffer.from(bytes).toString('base64'), 'base64'] })),
      },
    });
  const postedOverride = (call: number) =>
    JSON.parse((fetchMock.mock.calls[call][1] as RequestInit).body as string).overrides[0];
  const feeTierConfig = getAddressDecoder().decode(new Uint8Array(32).fill(8));
  const feeTierPool = () => {
    const data = new Uint8Array(1544);
    data.set([247, 237, 227, 245, 215, 195, 222, 70]);
    data.set(new Uint8Array(32).fill(8), 9);
    return data;
  };

  it('reads the pool and every tick array on the path, then posts price, tick and liquidity', async () => {
    const poolData = new Uint8Array(1544);
    poolData.set([247, 237, 227, 245, 215, 195, 222, 70]);
    const view = new DataView(poolData.buffer);
    view.setUint16(235, 1, true);
    view.setBigUint64(253, BigInt('6404133718641369980'), true);
    view.setInt32(269, -21160, true);
    view.setBigUint64(237, BigInt(1000), true);
    vi.stubGlobal('fetch', fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse([{ id: 'raydium-clmm-pool-state', address: { type: 'pubkey' } }]))
      .mockResolvedValueOnce(accounts(poolData))
      .mockResolvedValueOnce(accounts(new Uint8Array(10240)))
      .mockResolvedValueOnce(jsonResponse({ id: 'shock' }));

    await expect(createRaydiumClmmPriceShockScenario('http://studio', 'http://rpc', pool, '1.001')).resolves.toEqual({
      id: 'shock',
    });
    // Ticks -21160 and -21150 share the array starting at -21180, so the path is that one array.
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).params[0]).toEqual([
      'GamghVsuRYt6yuHQyapXxx6wXYNvRTKiVUpr9FimGLKK',
    ]);
    expect(postedOverride(3)).toMatchObject({
      templateId: 'raydium-clmm-pool-state',
      values: { sqrt_price_x64: '6407478040978012160', tick_current: -21150, liquidity: '1000' },
      scenarioRelativeSlot: 1,
      account: { pubkey: pool },
    });
  });

  it('reads the CPMM pool and both vaults, then posts both vault balances', async () => {
    const cpmmPool = 'Q2sPHPdUWFMg7M7wwrQKLrn619cAucfRsmhVJffodSp';
    const vaults = [1, 2].map((byte) => getAddressDecoder().decode(new Uint8Array(32).fill(byte)));
    const poolData = new Uint8Array(637);
    poolData.set([247, 237, 227, 245, 215, 195, 222, 70]);
    poolData.set(new Uint8Array(32).fill(1), 72);
    poolData.set(new Uint8Array(32).fill(2), 104);
    const vault = (amount: number) => {
      const data = new Uint8Array(165);
      new DataView(data.buffer).setBigUint64(64, BigInt(amount), true);
      return data;
    };
    const owned = (owner: string, ...data: Uint8Array[]) =>
      jsonResponse({
        result: { value: data.map((bytes) => ({ owner, data: [Buffer.from(bytes).toString('base64'), 'base64'] })) },
      });
    vi.stubGlobal('fetch', fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse([{ id: 'spl-token-account-balance', address: { type: 'pubkey' } }]))
      .mockResolvedValueOnce(owned('CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C', poolData))
      .mockResolvedValueOnce(owned('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', vault(1_000_000), vault(4_000_000)))
      .mockResolvedValueOnce(jsonResponse({ id: 'cpmm' }));

    await expect(createRaydiumCpmmPriceShockScenario('http://studio', 'http://rpc', cpmmPool, '4')).resolves.toEqual({
      id: 'cpmm',
    });
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).params[0]).toEqual(vaults);
    const posted = JSON.parse(fetchMock.mock.calls[3][1].body).overrides;
    expect(posted.map((override: any) => [override.account.pubkey, override.values.amount])).toEqual([
      [vaults[0], 500_000],
      [vaults[1], 8_000_000],
    ]);
  });

  it('posts an AMM v4 pool status override on the given pool', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse([{ id: 'raydium-amm-pool-state', address: { type: 'pubkey' } }]))
      .mockResolvedValueOnce(jsonResponse({ id: 'status' }));

    await expect(createRaydiumAmmPoolStatusScenario('http://studio', pool, '2')).resolves.toEqual({ id: 'status' });
    expect(postedOverride(1)).toMatchObject({
      templateId: 'raydium-amm-pool-state',
      values: { status: 2 },
      account: { pubkey: pool },
    });
  });

  it('rejects an invalid AMM v4 pool address before reading templates', async () => {
    vi.stubGlobal('fetch', fetchMock);

    await expect(createRaydiumAmmPoolStatusScenario('http://studio', 'not-a-pool', '2')).rejects.toThrow(
      'Invalid pool address: not-a-pool'
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a getMultipleAccounts reply that is shorter than the request', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse([{ id: 'raydium-clmm-pool-state', address: { type: 'pubkey' } }]))
      .mockResolvedValueOnce(accounts());

    await expect(createRaydiumClmmPriceShockScenario('http://studio', 'http://rpc', pool, '1.001')).rejects.toThrow(
      'The surfnet returned 0 accounts for 1 requested'
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reads the pool's AmmConfig and posts the new trade fee on that account", async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse([{ id: 'raydium-clmm-amm-config', address: { type: 'pubkey' } }]))
      .mockResolvedValueOnce(accounts(feeTierPool()))
      .mockResolvedValueOnce(accounts(new Uint8Array(117)))
      .mockResolvedValueOnce(jsonResponse({ id: 'fee' }));

    await expect(createRaydiumClmmFeeTierScenario('http://studio', 'http://rpc', pool, '10')).resolves.toEqual({
      id: 'fee',
    });
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).params[0]).toEqual([feeTierConfig]);
    expect(JSON.parse(fetchMock.mock.calls[3][1].body).name).toBe('Raydium CLMM Fee Tier 10 bps (3ucNos…)');
    expect(postedOverride(3)).toMatchObject({
      templateId: 'raydium-clmm-amm-config',
      values: { trade_fee_rate: 1000 },
      account: { pubkey: feeTierConfig },
      fetchBeforeUse: true,
    });
  });

  it('rejects a fee tier pool owned by another program', async () => {
    const tokenProgram = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
    vi.stubGlobal('fetch', fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse([{ id: 'raydium-clmm-amm-config', address: { type: 'pubkey' } }]))
      .mockResolvedValueOnce(
        jsonResponse({
          result: { value: [{ owner: tokenProgram, data: [Buffer.from(feeTierPool()).toString('base64'), 'base64'] }] },
        })
      );

    await expect(createRaydiumClmmFeeTierScenario('http://studio', 'http://rpc', pool, '10')).rejects.toThrow(
      `${pool} is owned by ${tokenProgram}, not the CLMM program`
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects a fee that is not whole basis points below 10000', async () => {
    vi.stubGlobal('fetch', fetchMock);
    for (const fee of ['abc', '0.07', '20000']) {
      await expect(createRaydiumClmmFeeTierScenario('http://studio', 'http://rpc', pool, fee)).rejects.toThrow(
        'fee must be a whole number of basis points below 10000'
      );
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an AmmConfig of the wrong size', async () => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock
      .mockResolvedValueOnce(jsonResponse([{ id: 'raydium-clmm-amm-config', address: { type: 'pubkey' } }]))
      .mockResolvedValueOnce(accounts(feeTierPool()))
      .mockResolvedValueOnce(accounts(new Uint8Array(1544)));

    await expect(createRaydiumClmmFeeTierScenario('http://studio', 'http://rpc', pool, '10')).rejects.toThrow(
      `${feeTierConfig} is 1544 bytes, not an AmmConfig`
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('createScenarioPayload', () => {
  it('returns correct shape with empty overrides and tags', () => {
    const result = createScenarioPayload(baseScenario);
    expect(result).toEqual({
      id: 'test-123',
      name: 'Test Scenario',
      description: 'A test scenario',
      overrides: [],
      tags: [],
    });
  });

  it('passes through undefined description', () => {
    const result = createScenarioPayload({ ...baseScenario, description: undefined });
    expect(result.description).toBeUndefined();
  });
});

describe('buildUpdatePayload', () => {
  // Mirrors the shape produced by the scenarios page when it loads a backend
  // scenario: actionId carries the full templateId, and override data is kept
  const loadedScenario: Scenario = {
    ...baseScenario,
    tags: ['pyth', 'oracle'],
    steps: [
      {
        id: 'slot-0',
        name: 'Slot 0',
        type: 'slot',
        slotNumber: 0,
        actions: [
          {
            overrideId: 'override-sol-85',
            protocolId: 'pyth',
            actionId: 'pyth-price-feed-v2',
            protocol: 'Pyth',
            action: 'SOL/USD = $85',
            fetchBeforeUse: true,
            overrides: { 'price_message.price': 8500000000, feed_id: '0xef0d' },
            modifiedFields: ['price_message.price'],
            account: { pda: { programId: 'pyth', seeds: [] } },
          },
        ],
      },
    ],
  };

  it('converts steps and actions to overrides', () => {
    const result = buildUpdatePayload(baseScenario);
    expect(result.overrides).toHaveLength(3);
  });

  it('passes backend-only fields through untouched and keeps a loaded enabled: false', () => {
    const withOriginal: Scenario = {
      ...baseScenario,
      steps: [
        {
          id: 'slot-0',
          name: 'Slot 0',
          type: 'slot',
          slotNumber: 0,
          actions: [
            {
              overrideId: 'override-1',
              protocolId: 'pyth',
              actionId: 'pyth-price-feed-v2',
              protocol: 'Pyth',
              action: 'Disabled override',
              original: { enabled: false, futureBackendField: 'must survive' },
            },
          ],
        },
      ],
    };
    const override = buildUpdatePayload(withOriginal).overrides[0];
    expect(override.enabled).toBe(false);
    expect(override.futureBackendField).toBe('must survive');
  });

  it('defaults enabled to true for actions never saved before', () => {
    expect(buildUpdatePayload(baseScenario).overrides[0].enabled).toBe(true);
  });

  it('preserves the backend override id, values, account, and fetchBeforeUse', () => {
    const override = buildUpdatePayload(loadedScenario).overrides[0];
    expect(override.id).toBe('override-sol-85');
    expect(override.templateId).toBe('pyth-price-feed-v2');
    expect(override.values).toEqual({ 'price_message.price': 8500000000, feed_id: '0xef0d' });
    expect(override.fetchBeforeUse).toBe(true);
    expect(override.account).toEqual({ pda: { programId: 'pyth', seeds: [] } });
  });

  it('preserves the scenario tags', () => {
    expect(buildUpdatePayload(loadedScenario).tags).toEqual(['pyth', 'oracle']);
    expect(buildUpdatePayload(baseScenario).tags).toEqual([]);
  });

  it('uses the step slotNumber and keeps it 0-indexed like the editor sync', () => {
    expect(buildUpdatePayload(loadedScenario).overrides[0].scenarioRelativeSlot).toBe(0);
  });

  it('falls back to the step index for steps without slotNumber', () => {
    const result = buildUpdatePayload(baseScenario);
    expect(result.overrides[0].scenarioRelativeSlot).toBe(0);
    expect(result.overrides[1].scenarioRelativeSlot).toBe(0);
    expect(result.overrides[2].scenarioRelativeSlot).toBe(1);
  });

  it('generates an id and empty values for actions never saved before', () => {
    const override = buildUpdatePayload(baseScenario).overrides[0];
    expect(override.id).toBe('price-update_0');
    expect(override.templateId).toBe('price-update');
    expect(override.values).toEqual({});
    expect(override).not.toHaveProperty('account');
  });

  it('sets label from action name', () => {
    const result = buildUpdatePayload(baseScenario);
    expect(result.overrides[0].label).toBe('Update Price');
    expect(result.overrides[2].label).toBe('Liquidate');
  });

  it('returns empty overrides for scenario with no steps', () => {
    const result = buildUpdatePayload({ ...baseScenario, steps: [] });
    expect(result.overrides).toEqual([]);
  });

  it('returns empty overrides for steps with no actions', () => {
    const result = buildUpdatePayload({
      ...baseScenario,
      steps: [{ id: 's1', name: 'Empty', type: 'slot', actions: [] }],
    });
    expect(result.overrides).toEqual([]);
  });

  it('returns empty overrides when steps is undefined', () => {
    const result = buildUpdatePayload({ ...baseScenario, steps: undefined });
    expect(result.overrides).toEqual([]);
  });

  it('defaults description to empty string', () => {
    const result = buildUpdatePayload({ ...baseScenario, description: undefined });
    expect(result.description).toBe('');
  });
});

describe('scenarioToBentoItem', () => {
  it('maps all fields correctly', () => {
    const result = scenarioToBentoItem({ ...baseScenario, tags: ['pyth', 'oracle'] });
    expect(result.id).toBe('test-123');
    expect(result.name).toBe('Test Scenario');
    expect(result.description).toBe('A test scenario');
    expect(result.created_at).toBe('2025-01-01T00:00:00Z');
    expect(result.updated_at).toBe('2025-01-02T00:00:00Z');
    expect(result.steps).toBe(baseScenario.steps);
    expect(result.tags).toEqual(['pyth', 'oracle']);
    expect(result.metadata).toBeUndefined();
  });

  it('maps status correctly for active scenario', () => {
    const result = scenarioToBentoItem(baseScenario);
    expect(result.status).toEqual({ online: true, status: 'active' });
  });

  it('maps status correctly for running scenario', () => {
    const result = scenarioToBentoItem({ ...baseScenario, status: 'running' });
    expect(result.status).toEqual({ online: true, status: 'running' });
  });

  it('maps status correctly for inactive scenario', () => {
    const result = scenarioToBentoItem({ ...baseScenario, status: 'stopped' });
    expect(result.status).toEqual({ online: false, status: 'stopped' });
  });

  it('returns undefined status when scenario has no status', () => {
    const result = scenarioToBentoItem({ ...baseScenario, status: undefined });
    expect(result.status).toBeUndefined();
  });

  it('defaults description to "No description available"', () => {
    const result = scenarioToBentoItem({ ...baseScenario, description: undefined });
    expect(result.description).toBe('No description available');
  });
});

describe('buildAiPrompt', () => {
  it('returns trimmed prompt when no protocols selected', () => {
    const result = buildAiPrompt('  do something  ', new Set());
    expect(result).toBe('do something');
  });

  it('appends protocol names when protocols selected', () => {
    const result = buildAiPrompt('create a scenario', new Set(['pyth', 'raydium']));
    expect(result).toContain('Use only these protocols: Pyth, Raydium.');
  });

  it('adds the featured GoonFi account addresses', () => {
    const result = buildAiPrompt('set the SOL/USDC USDC vault to 5 USDC', new Set(['goonfi']));

    expect(result).toContain('oracle 7yecFG22heommABQ5svcbQLK1Ua4ZrJsHPiktZ17jfm3');
    expect(result).toContain('USDC vault EunHLeqeJKvxnCPQSytnBP63HJVk2fbHceiKKpngyAo8');
  });

  it('adds the featured HumidiFi account addresses', () => {
    const result = buildAiPrompt('set the SOL/USDC USDC vault to 5 USDC', new Set(['humidifi']));

    expect(result).toContain('market FksffEqnBRixYGR791Qw2MgdU7zNCpHVFYBL4Fa4qVuH');
    expect(result).toContain('USDC vault 3RWFAQBRkNGq7CMGcTLK3kXDgFTe9jgMeFYqk8nHwcWh');
  });

  it('adds the featured SolFi account addresses', () => {
    const result = buildAiPrompt('set the SOL/USDC USDC vault to 5 USDC', new Set(['solfi']));

    expect(result).toContain('GhFfLFSprPpfoRaWakPMmJTMJBHuz6C694jYwxy2dAic');
    expect(result).toContain('USDC vault');
  });

  it('adds the featured BisonFi market addresses', () => {
    const result = buildAiPrompt('set SOL/USDC depth to 3 SOL and 5 USDC', new Set(['bisonfi']));

    expect(result).toContain('8FnX3xo2yYw3EUE6w3nQA4GfXGS9wpK6oj3veJpbFzLo');
    expect(result).toContain('SOL-USDC-Pool2');
  });

  it('preserves base prompt before protocol line', () => {
    const result = buildAiPrompt('create a scenario', new Set(['pyth']));
    expect(result.startsWith('create a scenario')).toBe(true);
  });

  it('ignores unknown protocol IDs', () => {
    const result = buildAiPrompt('test', new Set(['nonexistent']));
    expect(result).toBe('test');
  });
});

describe('createdScenarioIdFromToolResult', () => {
  it('extracts the id from the create_scenario MCP text response', () => {
    expect(
      createdScenarioIdFromToolResult({
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              error: null,
              url: 'http://127.0.0.1:18488/scenarios?id=bisonfi-thin-market&tab=editor',
            }),
          },
        ],
      })
    ).toBe('bisonfi-thin-market');
  });

  it('does not treat an MCP error response as a created scenario', () => {
    expect(
      createdScenarioIdFromToolResult({
        content: [{ type: 'text', text: JSON.stringify({ error: 'creation failed', url: null }) }],
      })
    ).toBeNull();
  });
});

describe('scenarioImportPayload', () => {
  const downloaded = JSON.stringify({
    id: 'original',
    name: 'SOL Crash',
    description: 'a scenario',
    tags: ['pyth'],
    overrides: [{ id: 'ov', values: { 'price_message.price': 8500000000 } }],
  });

  it('replaces the id so an import cannot collide with its source', () => {
    const result = scenarioImportPayload(downloaded, 'fresh-id');
    expect('error' in result).toBe(false);
    const payload = JSON.parse((result as { payload: string }).payload);
    expect(payload.id).toBe('fresh-id');
    expect(payload.name).toBe('SOL Crash');
    expect(payload.overrides[0].values['price_message.price']).toBe(8500000000);
    expect(payload.tags).toEqual(['pyth']);
  });

  it('keeps integers beyond double precision exact', () => {
    const huge = '{"id":"x","name":"x","overrides":[{"values":{"price_message.price":9223372036854775807}}]}';
    const result = scenarioImportPayload(huge, 'fresh-id') as { payload: string };
    expect(result.payload).toContain('9223372036854775807');
  });

  it('defaults a missing name, description and tags', () => {
    const bare = '{"id":"x","overrides":[]}';
    const payload = JSON.parse((scenarioImportPayload(bare, 'fresh-id') as { payload: string }).payload);
    expect(payload.name).toBe('Imported scenario');
    expect(payload.description).toBe('');
    expect(payload.tags).toEqual([]);
  });

  it('rejects invalid JSON and anything that is not a scenario', () => {
    expect(scenarioImportPayload('not json', 'id')).toEqual({ error: 'That file is not valid JSON' });
    expect(scenarioImportPayload('[]', 'id')).toEqual({ error: 'That file does not contain a scenario' });
    expect(scenarioImportPayload('{"id":"x"}', 'id')).toEqual({
      error: 'That file does not contain a scenario',
    });
  });
});

describe('scenarioDownloadFile', () => {
  const response = JSON.stringify([
    { id: 'other', name: 'Other', overrides: [], tags: [] },
    {
      id: 'wanted',
      name: 'SOL Price Crash $85',
      description: 'a scenario',
      tags: ['pyth'],
      overrides: [{ id: 'ov', values: { 'price_message.price': 8500000000 } }],
    },
  ]);

  it('returns the requested scenario as a POST-shaped body', () => {
    const file = scenarioDownloadFile(response, 'wanted');
    expect(file).not.toBeNull();
    const parsed = JSON.parse(file!.contents);
    expect(parsed.id).toBe('wanted');
    expect(parsed.tags).toEqual(['pyth']);
    expect(parsed.overrides[0].values['price_message.price']).toBe(8500000000);
  });

  it('derives a filename from the scenario name', () => {
    expect(scenarioDownloadFile(response, 'wanted')!.filename).toBe('scenario-sol-price-crash-85.json');
  });

  it('falls back to the id when the name has no usable characters', () => {
    const unnamed = JSON.stringify([{ id: 'abc123', name: '///', overrides: [] }]);
    expect(scenarioDownloadFile(unnamed, 'abc123')!.filename).toBe('scenario-abc123.json');
  });

  it('keeps integers beyond double precision exact', () => {
    const huge = '[{"id":"big","name":"big","overrides":[{"values":{"price_message.price":9223372036854775807}}]}]';
    expect(scenarioDownloadFile(huge, 'big')!.contents).toContain('9223372036854775807');
  });

  it('round-trips an object-map scenario without losing a large integer', () => {
    const exact = '10103697788335729001';
    const objectMap =
      `{"wanted":{"name":"Object map","tags":["pyth"],` +
      `"overrides":[{"id":"ov","values":{"sqrt_price":${exact}}}]}}`;

    const file = scenarioDownloadFile(objectMap, 'wanted');
    expect(file).not.toBeNull();
    expect(file!.contents).toContain(`"id": "wanted"`);
    expect(file!.contents).toContain(exact);

    const imported = scenarioImportPayload(file!.contents, 'fresh-id');
    expect('error' in imported).toBe(false);
    const payload = (imported as { payload: string }).payload;
    expect(payload).toContain(exact);

    const scenario = parseScenariosJson(payload) as Record<string, unknown>;
    expect(scenario.id).toBe('fresh-id');
    expect(scenario.tags).toEqual(['pyth']);
  });

  it('returns null for an unknown id, an invalid object body, or invalid JSON', () => {
    expect(scenarioDownloadFile(response, 'missing')).toBeNull();
    expect(scenarioDownloadFile('{"id":"wanted"}', 'wanted')).toBeNull();
    expect(scenarioDownloadFile('not json', 'wanted')).toBeNull();
  });
});

describe('flattenOverrideValues', () => {
  // The account-shaped editing state: values edited in the UI sit nested under
  // price_message, while feed_id (constant_ref) and posted_slot live at the top level.
  const editedAccountData = {
    feed_id: '0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d',
    posted_slot: 111111111,
    price_message: {
      price: 5000000000,
      conf: 500000000,
      publish_time: 1700000000,
    },
  };

  it('resolves nested edited fields through their dotted paths', () => {
    const result = flattenOverrideValues(editedAccountData, [
      'posted_slot',
      'price_message.price',
      'price_message.conf',
      'price_message.publish_time',
    ]);
    expect(result).toEqual({
      feed_id: '0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d',
      posted_slot: 111111111,
      'price_message.price': 5000000000,
      'price_message.conf': 500000000,
      'price_message.publish_time': 1700000000,
    });
  });

  it('keeps top-level values that are not in modifiedFields, like constant_ref selections', () => {
    const result = flattenOverrideValues(editedAccountData, ['price_message.price']);
    expect(result.feed_id).toBe(editedAccountData.feed_id);
    expect(result.posted_slot).toBe(111111111);
  });

  it('passes through values already flat from the backend without modifiedFields', () => {
    const restored = { 'price_message.price': 123, posted_slot: 7 };
    expect(flattenOverrideValues(restored, undefined)).toEqual(restored);
  });

  it('does not duplicate a path that is already flat', () => {
    const restored = { 'price_message.price': 123 };
    expect(flattenOverrideValues(restored, ['price_message.price'])).toEqual(restored);
  });

  it('never emits nested objects', () => {
    const result = flattenOverrideValues(editedAccountData, ['price_message']);
    expect(Object.values(result).some((v) => v !== null && typeof v === 'object' && !Array.isArray(v))).toBe(false);
  });

  it('omits paths that do not resolve', () => {
    const result = flattenOverrideValues(editedAccountData, ['price_message.missing', 'nothing.here']);
    expect(result).not.toHaveProperty('price_message.missing');
    expect(result).not.toHaveProperty('nothing.here');
  });

  it('keeps arrays as values', () => {
    const result = flattenOverrideValues({ feed_id: [1, 2, 3] }, []);
    expect(result.feed_id).toEqual([1, 2, 3]);
  });

  it('returns empty object for undefined input', () => {
    expect(flattenOverrideValues(undefined, ['a.b'])).toEqual({});
  });
});

describe('u64 precision across the edit/save flow (path 2)', () => {
  // An odd u64 above Number.MAX_SAFE_INTEGER (2**53 - 1). Odd + large so any rounding
  // (which snaps to an even double) is detectable. Kept as a string so the source
  // literal is never itself rounded.
  const EXACT = '10103697788335729001';

  it('parseScenariosJson keeps an unsafe u64 exact and serializeScenarioJson round-trips it', () => {
    const getJson =
      `[{"id":"s","name":"n","overrides":[{"id":"o","templateId":"t",` + `"values":{"sqrt_price":${EXACT}}}]}]`;
    expect(serializeScenarioJson(parseScenariosJson(getJson))).toContain(EXACT);
  });

  it('keeps safe integers as plain numbers', () => {
    const parsed = parseScenariosJson('{"v":55555555555}') as { v: unknown };
    expect(typeof parsed.v).toBe('number');
    expect(parsed.v).toBe(55555555555);
  });

  it('toScenarioNumber returns a LosslessNumber for an unsafe value and a number for a safe one', () => {
    const big = toScenarioNumber(EXACT);
    expect(big).toBeInstanceOf(LosslessNumber);
    expect(String(big)).toBe(EXACT);
    expect(typeof toScenarioNumber('42')).toBe('number');
  });

  it('flattenOverrideValues treats a LosslessNumber as a value, not a nested object', () => {
    const flat = flattenOverrideValues({ sqrt_price: new LosslessNumber(EXACT), nested: { a: 1 } }, []);
    expect(String(flat.sqrt_price)).toBe(EXACT);
    expect(flat.nested).toBeUndefined();
  });

  it('end to end: GET -> flatten -> PATCH body keeps the exact u64', () => {
    const getJson =
      `[{"id":"s","name":"n","overrides":[{"id":"o","templateId":"t",` + `"values":{"sqrt_price":${EXACT}}}]}]`;
    const scenarios = parseScenariosJson(getJson) as Array<{ overrides: Array<{ values: Record<string, unknown> }> }>;
    const flat = flattenOverrideValues(scenarios[0].overrides[0].values, []);
    const patchBody = serializeScenarioJson({ id: 's', overrides: [{ values: flat }] });
    expect(patchBody).toContain(EXACT);
  });

  it('serializes a LosslessNumber as a JSON number for the register/Play RPC payload, not an object', () => {
    const body = {
      method: 'surfnet_registerScenario',
      params: [{ overrides: [{ values: { sqrt_price: new LosslessNumber(EXACT) } }] }],
    };
    const serialized = serializeScenarioJson(body);
    expect(serialized).toContain(`"sqrt_price":${EXACT}`);
    expect(serialized).not.toContain('isLosslessNumber');
    // Native JSON.stringify would corrupt the LosslessNumber into an object — the Play bug.
    expect(JSON.stringify(body)).toContain('isLosslessNumber');
  });

  it('pretty-prints a snapshot losslessly, keeping the exact u64 and indentation', () => {
    const serialized = serializeScenarioJson({ lamports: new LosslessNumber(EXACT) }, 2);
    expect(serialized).toContain(`"lamports": ${EXACT}`);
    expect(serialized).toContain('\n');
  });

  it('snapshotDownloadContents downloads only result.value (the account map), dropping the RPC envelope', () => {
    const account = 'HJPjoWUrhoZzkNfRpHuieeFk9WcZWjwy6PBjZ81ngndJ';
    // Raw RPC response: result carries both context and the account map under value.
    const raw = `{"result":{"context":{"slot":438604952,"apiVersion":"4.1.2"},"value":{"${account}":{"lamports":${EXACT},"owner":"11111111111111111111111111111111"}}}}`;
    const out = snapshotDownloadContents(raw);
    expect(out).not.toBeNull();
    // surfpool restore expects the bare account map — no context, no RPC envelope.
    expect(out).not.toContain('context');
    expect(out).not.toContain('438604952');
    expect(out).toContain(account);
    // Large balances stay exact.
    expect(out).toContain(`"lamports": ${EXACT}`);
    // Top-level keys are the accounts themselves, not result/context/value.
    const parsed = parseScenariosJson(out as string) as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual([account]);
  });

  it('snapshotDownloadContents returns null when there is no snapshot value or invalid JSON', () => {
    expect(snapshotDownloadContents('{"result":{"context":{"slot":1}}}')).toBeNull();
    expect(snapshotDownloadContents('not json')).toBeNull();
  });
});
