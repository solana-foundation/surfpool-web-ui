import type { ScenarioBentoItem } from '@/components/svm/scenarios-bento.types';
import { getAddressDecoder, getBase64Encoder, isAddress } from '@solana/kit';
import { isSafeNumber, LosslessNumber, parse, stringify } from 'lossless-json';
import { callMCPTool, fetchMCPTools } from './ai-client';
import { getProtocolAiContext } from './featured-accounts';
import {
  buildDammV2FeeScenario,
  buildDammV2PriceShockScenario,
  METEORA_DAMM_V2_POOL_FEES_TEMPLATE_ID,
  METEORA_DAMM_V2_POOL_STATE_TEMPLATE_ID,
  planDammV2Fee,
  planDammV2PriceShock,
  validateDammV2FeeBps,
} from './meteora-damm-v2-price-shock';
import {
  assertBinArray,
  buildMeteoraPriceShockScenario,
  METEORA_POOL_STATE_TEMPLATE_ID,
  type MeteoraAccount,
  planMeteoraPriceShock,
  validatePriceFactor,
} from './meteora-price-shock';
import {
  AMM_CONFIG_LEN,
  AMM_CONFIG_OFFSET,
  buildPancakeswapPriceShockScenario,
  checkAccount,
  checkPoolState,
  pancakeswapScenario,
  planPancakeswapPriceShock,
  type PoolAccount,
  validatePriceFactor as validatePancakeswapPriceFactor,
} from './pancakeswap-price-shock';
import { PROTOCOLS } from './protocol-icons';
import { buildCpmmPriceShockScenario, cpmmVaultAmountsAfterShock, cpmmVaults } from './raydium-cpmm-price-shock';
import {
  buildPriceShockScenario,
  checkAmmConfig,
  clmmAmmConfig,
  planPriceShock,
  RAYDIUM_CLMM_POOL_STATE_TEMPLATE_ID,
  type RaydiumClmmAccount,
  liquidityAfterShock as raydiumLiquidityAfterShock,
  tickArrayAddress,
  validatePriceFactor as validateRaydiumPriceFactor,
} from './raydium-price-shock';
import type { Scenario } from './scenarios-data';
import {
  assertTickArrayExists,
  assertWhirlpoolAccount,
  liquidityAfterShock,
  MAX_WHIRLPOOL_FEE_BPS,
  planWhirlpoolPriceShock,
  type WhirlpoolAccount,
} from './whirlpool-price-shock';

// Solana u64/u128 fields exceed Number.MAX_SAFE_INTEGER, which native JSON silently rounds.
const parseScenarioNumber = (value: string): number | LosslessNumber =>
  isSafeNumber(value) ? Number(value) : new LosslessNumber(value);

export function parseScenariosJson(text: string): unknown {
  return parse(text, null, parseScenarioNumber);
}

export function serializeScenarioJson(body: unknown, space?: number): string {
  return stringify(body, null, space) ?? '';
}

/**
 * Prepare a surfnet snapshot RPC response for download. `surfpool start --snapshot` expects the
 * bare account map (result.value), not the full RPC result (which also carries `context`), and
 * large u64/u128 balances must stay exact — so this extracts result.value and serializes it
 * losslessly. Returns null when the response carries no snapshot value.
 */
export function snapshotDownloadContents(rawResponse: string): string | null {
  let parsed: unknown;
  try {
    parsed = parse(rawResponse);
  } catch {
    return null;
  }
  const value = (parsed as { result?: { value?: unknown } } | null)?.result?.value;
  if (value === undefined || value === null) return null;
  return stringify(value, null, 2) ?? '';
}

export function toScenarioNumber(input: string): number | LosslessNumber {
  if (input.trim() === '' || Number.isNaN(Number(input))) return Number(input);
  return isSafeNumber(input) ? Number(input) : new LosslessNumber(input);
}

/**
 * Turn the contents of a downloaded scenario file into a POST /v1/scenarios body.
 * The id is replaced so importing never collides with the scenario it came from,
 * and lossless-json keeps i64 values exact on the way back in.
 */
export function scenarioImportPayload(
  fileContents: string,
  newId: string
): { payload: string; name: string } | { error: string } {
  let parsed: unknown;
  try {
    parsed = parse(fileContents);
  } catch {
    return { error: 'That file is not valid JSON' };
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { error: 'That file does not contain a scenario' };
  }

  const scenario = parsed as Record<string, unknown>;
  if (!Array.isArray(scenario.overrides)) {
    return { error: 'That file does not contain a scenario' };
  }

  const name = typeof scenario.name === 'string' && scenario.name ? scenario.name : 'Imported scenario';

  return {
    payload:
      stringify({
        ...scenario,
        id: newId,
        name,
        description: typeof scenario.description === 'string' ? scenario.description : '',
        tags: Array.isArray(scenario.tags) ? scenario.tags : [],
      }) ?? '',
    name,
  };
}

/**
 * Pick one scenario out of a raw GET /v1/scenarios response and prepare it for
 * download. lossless-json keeps i64 fields exact, which JSON.parse would round;
 * the contents are a valid POST /v1/scenarios body.
 */
export function scenarioDownloadFile(
  scenariosJson: string,
  scenarioId: string
): { filename: string; contents: string } | null {
  let scenarios: unknown;
  try {
    scenarios = parse(scenariosJson);
  } catch {
    return null;
  }
  let scenario: Record<string, unknown> | undefined;
  if (Array.isArray(scenarios)) {
    scenario = scenarios.find((entry) => (entry as { id?: unknown })?.id === scenarioId) as
      | Record<string, unknown>
      | undefined;
  } else if (scenarios !== null && typeof scenarios === 'object') {
    const entry = Object.entries(scenarios as Record<string, unknown>).find(
      ([id, value]) => id === scenarioId || (value as { id?: unknown })?.id === scenarioId
    );
    if (entry && entry[1] !== null && typeof entry[1] === 'object' && !Array.isArray(entry[1])) {
      const value = entry[1] as Record<string, unknown>;
      scenario = typeof value.id === 'string' ? value : { ...value, id: entry[0] };
    }
  }
  if (!scenario) return null;

  const name = typeof scenario.name === 'string' ? scenario.name : '';
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  return {
    filename: `scenario-${slug || scenarioId}.json`,
    contents: stringify(scenario, null, 2) ?? '',
  };
}

export type PumpGraduationScenarioResult = {
  id: string;
  tokenMint?: string;
  completingBuyAmount?: number;
  migrationReserve?: number;
  addresses?: {
    bondingCurve: string;
    curveVault: string;
    canonicalPool: string;
  };
};

export async function createPumpGraduationScenario(
  studioUrl: string,
  tokenMint: string
): Promise<PumpGraduationScenarioResult> {
  return createScenarioWithMcp(studioUrl, 'create_pump_graduation_scenario', {
    tokenMint: tokenMint.trim(),
  });
}

export type PumpSwapPriceShockScenarioResult = {
  id: string;
  tokenMint?: string;
  canonicalPool?: string;
  virtualQuoteReserves?: string;
};

type ScenarioTemplate = {
  id: string;
  address: unknown;
};

function findScenarioTemplate(templates: ScenarioTemplate[], templateId: string): ScenarioTemplate | undefined {
  for (const template of templates) {
    if (template.id === templateId) return template;
  }
  return undefined;
}

export async function createPumpSwapPriceShockScenario(
  studioUrl: string,
  tokenMint: string,
  virtualQuoteReserves: string,
  fetchBeforeUse: boolean
): Promise<PumpSwapPriceShockScenarioResult> {
  const templatesResponse = await fetch(`${studioUrl}/v1/scenarios/templates`);
  if (!templatesResponse.ok) {
    throw new Error(`Failed to load scenario templates: ${templatesResponse.status}`);
  }

  const templates = (await templatesResponse.json()) as ScenarioTemplate[];
  const template = findScenarioTemplate(templates, 'pump-amm-canonical-pool');
  if (!template) throw new Error('PumpSwap canonical pool template is unavailable');

  const scenarioId = crypto.randomUUID();
  const normalizedMint = tokenMint.trim();
  const normalizedReserves = virtualQuoteReserves.trim();
  const scenario = {
    id: scenarioId,
    name: 'PumpSwap Price Shock',
    description: 'Shift a canonical PumpSwap pool price through its virtual quote reserves.',
    overrides: [
      {
        id: crypto.randomUUID(),
        templateId: template.id,
        values: {
          base_mint: normalizedMint,
          virtual_quote_reserves: new LosslessNumber(normalizedReserves),
        },
        scenarioRelativeSlot: 1,
        label: 'PumpSwap virtual quote reserve shock',
        enabled: true,
        fetchBeforeUse,
        account: template.address,
      },
    ],
    tags: ['pumpswap', 'price-shock'],
  };
  const body = stringify(scenario);
  if (!body) throw new Error('Failed to serialize PumpSwap price shock scenario');

  const response = await fetch(`${studioUrl}/v1/scenarios`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Failed to create PumpSwap price shock scenario: ${response.status}`);
  }

  const result = (await response.json()) as { id?: string };
  if (!result.id) throw new Error('Surfpool returned no scenario id');
  return { id: result.id };
}

async function callMcpToolJson<T>(
  studioUrl: string,
  toolName: string,
  args: Record<string, unknown>
): Promise<T | undefined> {
  const { sessionId } = await fetchMCPTools(studioUrl);
  const result = (await callMCPTool(studioUrl, toolName, args, sessionId)) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  let text: string | undefined;
  for (const content of result.content ?? []) {
    if (content.type === 'text' && content.text) {
      text = content.text;
      break;
    }
  }
  return text ? (JSON.parse(text) as T) : undefined;
}

async function createScenarioWithMcp(
  studioUrl: string,
  toolName: string,
  args: Record<string, string>
): Promise<{ id: string }> {
  const payload = await callMcpToolJson<{ error?: string | null; url?: string | null }>(studioUrl, toolName, args);
  if (!payload) throw new Error(`Surfpool MCP tool ${toolName} returned no result`);
  if (payload.error) throw new Error(payload.error);
  if (!payload.url) throw new Error(`Surfpool MCP tool ${toolName} returned no scenario URL`);

  const scenarioId = new URL(payload.url).searchParams.get('id');
  if (!scenarioId) throw new Error(`Surfpool MCP tool ${toolName} returned an invalid scenario URL`);
  return { id: scenarioId };
}

export type PhoenixScenarioResult = {
  id: string;
};

/** One option of a `dynamic_ref` property: a market's symbol, its orderbook and the extra fields its source adds. */
export interface DynamicRefOption {
  value: string;
  address?: string;
  markTicks?: number;
  tickSize?: number;
  baseLotDecimals?: number;
  backstopRiskFactorBps?: number;
}

type DynamicRefSourceMarket = { symbol: string; orderbook: string } & Omit<DynamicRefOption, 'value' | 'address'>;

/** What the MCP tool named in a `dynamic_ref` source returns: its markets, or an error. */
type DynamicRefSourceResult = { markets: DynamicRefSourceMarket[]; error?: null } | { error: string };

// Without a port the MCP tools read 127.0.0.1:8899, which may not be the surfnet Studio runs on.
const surfnetPortArg = (rpcUrl: string): { surfnetPort?: number } => {
  try {
    const port = Number(new URL(rpcUrl).port);
    return port > 0 ? { surfnetPort: port } : {};
  } catch {
    return {};
  }
};

/**
 * Options for a `dynamic_ref` property, read live from the MCP tool named in its `source`. Every source
 * tool returns `{ markets: [{ symbol, orderbook, ...extra }] }` or `{ error }`, as `list_phoenix_markets`
 * does. Each market becomes an option valued by its symbol, with its orderbook as the address and the
 * extra fields kept. An error, or a tool that cannot be reached, gives no options.
 */
export async function fetchDynamicRefOptions(
  studioUrl: string,
  rpcUrl: string,
  source: string
): Promise<DynamicRefOption[]> {
  try {
    const payload = await callMcpToolJson<DynamicRefSourceResult>(studioUrl, source, surfnetPortArg(rpcUrl));
    if (!payload || typeof payload.error === 'string') return [];
    return (payload.markets ?? []).map(({ symbol, orderbook, ...market }) => ({
      value: symbol,
      address: orderbook,
      ...market,
    }));
  } catch {
    return [];
  }
}

interface PhoenixOverride {
  templateId: string;
  label: string;
  values: Record<string, string>;
  account?: string;
  slot?: number;
}

/**
 * Phoenix scenarios are built here and posted to the generic API. A market template carries the
 * perp asset map address; a trader template targets the Trader account it is given.
 */
async function createPhoenixScenario(
  studioUrl: string,
  name: string,
  description: string,
  tags: string[],
  overrides: PhoenixOverride[],
  // Off unless asked: a refetch would reset this account apart from the market's other accounts, and the
  // dialog's lists already load it into the surfnet.
  fetchBeforeUse = false
): Promise<PhoenixScenarioResult> {
  const templatesResponse = await fetch(`${studioUrl}/v1/scenarios/templates`);
  if (!templatesResponse.ok) {
    throw new Error(`Failed to load scenario templates: ${templatesResponse.status}`);
  }

  const templates = (await templatesResponse.json()) as ScenarioTemplate[];

  const scenario = {
    id: crypto.randomUUID(),
    name,
    description,
    // Overrides in one slot apply in this order.
    overrides: overrides.map(({ templateId, label, values, account, slot = 0 }) => {
      const template = findScenarioTemplate(templates, templateId);
      if (!template) throw new Error(`Phoenix template ${templateId} is unavailable`);
      return {
        id: crypto.randomUUID(),
        templateId: template.id,
        values,
        scenarioRelativeSlot: slot,
        label,
        enabled: true,
        fetchBeforeUse,
        account: account ? { pubkey: account } : template.address,
      };
    }),
    tags,
  };
  const body = stringify(scenario);
  if (!body) throw new Error('Failed to serialize Phoenix scenario');

  const response = await fetch(`${studioUrl}/v1/scenarios`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Failed to create Phoenix scenario: ${response.status}`);
  }

  const result = (await response.json()) as { id?: string };
  if (!result.id) throw new Error('Surfpool returned no scenario id');

  return { id: result.id };
}

// A move leaves the resting orders it crosses until the uncross after it matches them.
const marketMoveOverrides = (symbol: string, targetTicks: string, slot = 0): PhoenixOverride[] => [
  {
    templateId: 'phoenix-market-move',
    label: `Phoenix ${symbol} market move`,
    values: { symbol, target_ticks: targetTicks },
    slot,
  },
  { templateId: 'phoenix-market-uncross', label: `Phoenix ${symbol} uncross`, values: { symbol }, slot },
];

export async function createPhoenixMarketMoveScenario(
  studioUrl: string,
  symbol: string,
  targetTicks: string,
  fetchBeforeUse = false
): Promise<PhoenixScenarioResult> {
  return createPhoenixScenario(
    studioUrl,
    `Phoenix ${symbol.trim()} Market Move`,
    'Move one Phoenix Eternal market to a new price: oracle readings, maker liquidity and the order book together.',
    ['phoenix-eternal', 'market-move', 'risk'],
    marketMoveOverrides(symbol.trim(), targetTicks.trim()),
    fetchBeforeUse
  );
}

export async function createPhoenixOraclePriceScenario(
  studioUrl: string,
  symbol: string,
  targetTicks: string,
  fetchBeforeUse = false
): Promise<PhoenixScenarioResult> {
  return createPhoenixScenario(
    studioUrl,
    `Phoenix ${symbol.trim()} Oracle Price`,
    "Set one Phoenix Eternal market's oracle price; the order book and the makers' quotes stay where they are.",
    ['phoenix-eternal', 'oracle-price', 'risk'],
    [
      {
        templateId: 'phoenix-oracle-price',
        label: `Phoenix ${symbol.trim()} oracle price`,
        values: { symbol: symbol.trim(), target_ticks: targetTicks.trim() },
      },
    ],
    fetchBeforeUse
  );
}

export interface PhoenixMarketMove {
  symbol: string;
  targetTicks: string;
}

// Phoenix counts USDC in quote lots of a millionth.
const usdcFromQuoteLots = (quoteLots: string) => {
  const lots = BigInt(quoteLots);
  const whole = lots < BigInt(0) ? -lots : lots;
  const fraction = String(whole % BigInt(1000000)).padStart(6, '0');
  return `${lots < BigInt(0) ? '-' : ''}${whole / BigInt(1000000)}.${fraction}`;
};

/**
 * Sets each trader's effective collateral, given in quote lots. With `moves`, which follow one slot later, each trader
 * cancels its resting orders first.
 */
export async function createPhoenixCollateralLiquidationScenario(
  studioUrl: string,
  traders: { trader: string; collateral: string }[],
  moves: PhoenixMarketMove[] = [],
  fetchBeforeUse = false
): Promise<PhoenixScenarioResult> {
  return createPhoenixScenario(
    studioUrl,
    `Phoenix ${traders.length}-Trader ${moves.length ? 'Price-Move' : 'Collateral'} Liquidation`,
    moves.length
      ? "Cancel the chosen Phoenix Eternal traders' orders and leave them healthy, then move their markets one slot later so a keeper can liquidate them."
      : "Lower the chosen Phoenix Eternal traders' effective collateral until a keeper can liquidate them, without moving any price; a keeper force-cancels their risk-increasing orders first.",
    ['phoenix-eternal', 'liquidation', 'collateral'],
    [
      ...traders.flatMap(({ trader, collateral }): PhoenixOverride[] => [
        // The move would otherwise fill the trader's resting orders and change the positions its collateral is
        // worked out for.
        ...(moves.length
          ? [{ templateId: 'phoenix-trader-cancel-orders', label: 'Phoenix trader cancel orders', values: { trader } }]
          : []),
        {
          templateId: 'phoenix-trader-collateral',
          label: 'Phoenix trader collateral',
          values: { effective_collateral_usdc: usdcFromQuoteLots(collateral) },
          account: trader,
        },
      ]),
      ...moves.flatMap(({ symbol, targetTicks }) => marketMoveOverrides(symbol, targetTicks, 1)),
    ],
    fetchBeforeUse
  );
}

export interface PhoenixTraderPosition {
  symbol: string;
  orderbook: string;
  side: 'long' | 'short';
  baseLots: string;
  maintenanceMarginQuoteLots: string;
}

type MarginField = 'collateral' | 'effectiveCollateral' | 'maintenanceMargin' | 'backstopMargin' | 'highRiskMargin';
type PhoenixMargin = Record<MarginField, string> & { liquidatable: boolean };

export interface PhoenixTraderPositions {
  trader: string;
  positions: PhoenixTraderPosition[];
  hot: boolean;
  margin: PhoenixMargin;
  marginAfterMoves?: PhoenixMargin;
  // Why phoenix-trader-cancel-orders or phoenix-trader-collateral would refuse the trader, if one would.
  refusal?: string | null;
}

/** A trader's open Phoenix positions and margin, as Phoenix sees them once the trader's resting orders are cancelled. */
export async function fetchPhoenixTraderPositions(
  studioUrl: string,
  rpcUrl: string,
  trader: string,
  moves?: PhoenixMarketMove[]
): Promise<PhoenixTraderPositions> {
  const payload = await callMcpToolJson<{ error?: string | null } & PhoenixTraderPositions>(
    studioUrl,
    'list_phoenix_trader_positions',
    { trader: trader.trim(), ...(moves && { moves }), ...surfnetPortArg(rpcUrl) }
  );
  if (!payload) throw new Error('Surfpool MCP tool list_phoenix_trader_positions returned no result');
  if (payload.error) throw new Error(payload.error);
  return payload;
}

export async function createPhoenixMaintenanceMarginScenario(
  studioUrl: string,
  symbol: string,
  riskFactor: string,
  fetchBeforeUse = false
): Promise<PhoenixScenarioResult> {
  return createPhoenixScenario(
    studioUrl,
    `Phoenix ${symbol.trim()} Maintenance Margin Factor`,
    'Set the maintenance margin risk factor for one Phoenix Eternal market.',
    ['phoenix-eternal', 'maintenance-margin', 'risk'],
    [
      {
        templateId: 'phoenix-market-risk-factors',
        label: `Phoenix ${symbol.trim()} maintenance margin factor`,
        values: { symbol: symbol.trim(), maintenanceRiskFactor: riskFactor.trim() },
      },
    ],
    fetchBeforeUse
  );
}

export type WhirlpoolScenarioResult = { id: string };

async function whirlpoolPoolTemplate(studioUrl: string): Promise<ScenarioTemplate> {
  const response = await fetch(`${studioUrl}/v1/scenarios/templates`);
  if (!response.ok) throw new Error(`Failed to load scenario templates: ${response.status}`);

  const template = findScenarioTemplate((await response.json()) as ScenarioTemplate[], 'whirlpool-pool-state');
  if (!template) throw new Error('Whirlpool template whirlpool-pool-state is unavailable');
  return template;
}

async function postWhirlpoolScenario(
  studioUrl: string,
  name: string,
  description: string,
  tags: string[],
  override: Record<string, unknown>
): Promise<WhirlpoolScenarioResult> {
  const scenario = {
    id: crypto.randomUUID(),
    name,
    description,
    overrides: [{ id: crypto.randomUUID(), ...override, enabled: true, fetchBeforeUse: true }],
    tags,
  };
  const response = await fetch(`${studioUrl}/v1/scenarios`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(scenario),
  });
  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Failed to create Whirlpool scenario: ${response.status}`);
  }

  const result = (await response.json()) as { id?: string };
  if (!result.id) throw new Error('Surfpool returned no scenario id');
  return { id: result.id };
}

async function fetchWhirlpoolAccounts(rpcUrl: string, pubkeys: string[]): Promise<(WhirlpoolAccount | null)[]> {
  const batches = Array.from({ length: Math.ceil(pubkeys.length / 100) }, (_, index) =>
    pubkeys.slice(index * 100, index * 100 + 100)
  );
  const readBatch = async (batch: string[]): Promise<(WhirlpoolAccount | null)[]> => {
    const response = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getMultipleAccounts',
        params: [batch, { encoding: 'base64', commitment: 'confirmed' }],
      }),
    });
    if (!response.ok) throw new Error(`Failed to read accounts from Surfnet: ${response.status}`);
    const payload = (await response.json()) as {
      result?: { value: ({ owner: string; data: [string, string] } | null)[] };
      error?: { message?: string };
    };
    if (payload.error) throw new Error(`Failed to read accounts from Surfnet: ${payload.error.message ?? 'RPC error'}`);
    const values = payload.result?.value;
    // Callers match accounts to addresses by position, so a short or long answer would misalign every one.
    if (!Array.isArray(values) || values.length !== batch.length) {
      throw new Error(
        `Failed to read accounts from Surfnet: expected ${batch.length} accounts, got ${Array.isArray(values) ? values.length : 'none'}`
      );
    }
    return values.map((value) =>
      value ? { owner: value.owner, data: new Uint8Array(getBase64Encoder().encode(value.data[0])) } : null
    );
  };
  return (await Promise.all(batches.map(readBatch))).flat();
}

export async function createWhirlpoolPriceShockScenario(
  studioUrl: string,
  rpcUrl: string,
  pool: string,
  priceFactor: string
): Promise<WhirlpoolScenarioResult> {
  const normalizedPool = pool.trim();
  const factor = Number(priceFactor.trim());
  const [template, [poolAccount]] = await Promise.all([
    whirlpoolPoolTemplate(studioUrl),
    fetchWhirlpoolAccounts(rpcUrl, [normalizedPool]),
  ]);
  if (!poolAccount) throw new Error(`Whirlpool pool ${normalizedPool} was not found`);

  const plan = await planWhirlpoolPriceShock(normalizedPool, poolAccount, factor);
  const pathAccounts = await fetchWhirlpoolAccounts(
    rpcUrl,
    plan.pathTickArrays.map((tickArray) => tickArray.address)
  );
  assertTickArrayExists(plan, pathAccounts[pathAccounts.length - 1]);
  const liquidity = liquidityAfterShock(plan, pathAccounts);

  return postWhirlpoolScenario(
    studioUrl,
    `Whirlpool Price Shock (${normalizedPool.slice(0, 6)}…)`,
    `Move Whirlpool pool ${normalizedPool} to ${factor}x its price, onto tick ${plan.newTickCurrentIndex} of the tick array starting at ${plan.tickArrayStartIndex}.`,
    ['whirlpool', 'orca', 'price-shock'],
    {
      templateId: template.id,
      values: {
        sqrt_price: plan.newSqrtPrice.toString(),
        tick_current_index: plan.newTickCurrentIndex,
        liquidity: liquidity.toString(),
      },
      scenarioRelativeSlot: 0,
      label: `Whirlpool price x${factor}`,
      account: { pubkey: normalizedPool },
    }
  );
}

// fee_rate is hundredths of a basis point, so the bps the dialog collects is multiplied by 100.
export async function createWhirlpoolFeeRateScenario(
  studioUrl: string,
  rpcUrl: string,
  pool: string,
  feeBps: string
): Promise<WhirlpoolScenarioResult> {
  const normalizedPool = pool.trim();
  const bps = feeBps.trim();
  if (!/^\d+$/.test(bps) || Number(bps) > MAX_WHIRLPOOL_FEE_BPS) {
    throw new Error(`fee must be a whole number of basis points up to ${MAX_WHIRLPOOL_FEE_BPS}, not "${feeBps}"`);
  }
  const [template, [poolAccount]] = await Promise.all([
    whirlpoolPoolTemplate(studioUrl),
    fetchWhirlpoolAccounts(rpcUrl, [normalizedPool]),
  ]);
  if (!poolAccount) throw new Error(`Whirlpool pool ${normalizedPool} was not found`);
  assertWhirlpoolAccount(normalizedPool, poolAccount);

  return postWhirlpoolScenario(
    studioUrl,
    `Whirlpool Fee Rate (${normalizedPool.slice(0, 6)}…)`,
    "Change a Whirlpool pool's swap fee rate.",
    ['whirlpool', 'fee-rate'],
    {
      templateId: template.id,
      values: { fee_rate: Number(bps) * 100 },
      scenarioRelativeSlot: 0,
      label: 'Whirlpool fee rate',
      account: { pubkey: normalizedPool },
    }
  );
}

async function meteoraTemplate(studioUrl: string, templateId: string): Promise<ScenarioTemplate> {
  const response = await fetch(`${studioUrl}/v1/scenarios/templates`);
  if (!response.ok) throw new Error(`Failed to load scenario templates: ${response.status}`);
  const template = findScenarioTemplate((await response.json()) as ScenarioTemplate[], templateId);
  if (!template) throw new Error(`Meteora template ${templateId} is unavailable`);
  return template;
}

async function postMeteoraScenario(studioUrl: string, scenario: Record<string, unknown>): Promise<{ id: string }> {
  const body = stringify(scenario);
  if (!body) throw new Error('Failed to serialize Meteora scenario');

  const headers = { 'Content-Type': 'application/json' };
  const response = await fetch(`${studioUrl}/v1/scenarios`, { method: 'POST', headers, body });
  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Failed to create Meteora scenario: ${response.status}`);
  }

  const result = (await response.json()) as { id?: string };
  if (!result.id) throw new Error('Surfpool returned no scenario id');
  return { id: result.id };
}

async function fetchRpcAccount(rpcUrl: string, account: string): Promise<MeteoraAccount | null> {
  const params = [account, { encoding: 'base64', commitment: 'confirmed' }];
  const response = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params }),
  });
  if (!response.ok) throw new Error(`Failed to read ${account} from the surfnet: ${response.status}`);

  const payload = (await response.json()) as {
    error?: { message?: string };
    result?: { value: { owner: string; data: [string, string] } | null };
  };
  if (payload.error) throw new Error(payload.error.message ?? `Failed to read ${account} from the surfnet`);
  const value = payload.result?.value;
  if (!value) return null;
  return { owner: value.owner, data: new Uint8Array(getBase64Encoder().encode(value.data[0])) };
}

// Checks the bin array covering the shocked bin exists, so a scenario that would strand swaps is never created.
export async function createMeteoraPriceShockScenario(
  studioUrl: string,
  rpcUrl: string,
  pool: string,
  priceFactor: string
): Promise<{ id: string }> {
  const normalizedPool = pool.trim();
  const factor = Number(priceFactor.trim());
  validatePriceFactor(factor);

  const poolAccount = await fetchRpcAccount(rpcUrl, normalizedPool);
  if (!poolAccount) throw new Error(`Meteora DLMM pool ${normalizedPool} was not found`);
  const plan = await planMeteoraPriceShock(normalizedPool, poolAccount, factor);
  assertBinArray(plan, await fetchRpcAccount(rpcUrl, plan.binArray));

  const template = await meteoraTemplate(studioUrl, METEORA_POOL_STATE_TEMPLATE_ID);
  return postMeteoraScenario(studioUrl, buildMeteoraPriceShockScenario(plan, template.id));
}

/** A DAMM v2 shock writes the price and both tracked reserves, which the program pays from. */
export async function createMeteoraDammV2PriceShockScenario(
  studioUrl: string,
  rpcUrl: string,
  pool: string,
  priceFactor: string
): Promise<{ id: string }> {
  const normalizedPool = pool.trim();
  const factor = Number(priceFactor.trim());
  validatePriceFactor(factor);

  const poolAccount = await fetchRpcAccount(rpcUrl, normalizedPool);
  if (!poolAccount) throw new Error(`Meteora DAMM v2 pool ${normalizedPool} was not found`);
  const plan = planDammV2PriceShock(normalizedPool, poolAccount, factor);

  const template = await meteoraTemplate(studioUrl, METEORA_DAMM_V2_POOL_STATE_TEMPLATE_ID);
  return postMeteoraScenario(studioUrl, buildDammV2PriceShockScenario(plan, template.id));
}

/** Holds a DAMM v2 pool at a flat base fee, refusing a pool on the deprecated rate limiter. */
export async function createMeteoraDammV2FeeScenario(
  studioUrl: string,
  rpcUrl: string,
  pool: string,
  feeBps: string
): Promise<{ id: string }> {
  const normalizedPool = pool.trim();
  if (!isAddress(normalizedPool)) throw new Error(`Invalid pool address: ${normalizedPool}`);
  const bps = Number(feeBps.trim());
  validateDammV2FeeBps(bps);

  const poolAccount = await fetchRpcAccount(rpcUrl, normalizedPool);
  if (!poolAccount) throw new Error(`Meteora DAMM v2 pool ${normalizedPool} was not found`);
  const plan = planDammV2Fee(normalizedPool, poolAccount, bps);

  const template = await meteoraTemplate(studioUrl, METEORA_DAMM_V2_POOL_FEES_TEMPLATE_ID);
  return postMeteoraScenario(studioUrl, buildDammV2FeeScenario(plan, template.id));
}

// DLMM pools are keypair accounts with no PDA to derive, so the given address is the override's pubkey.
export async function createMeteoraPairHaltScenario(studioUrl: string, pool: string): Promise<{ id: string }> {
  const normalizedPool = pool.trim();
  if (!isAddress(normalizedPool)) throw new Error(`Invalid pool address: ${normalizedPool}`);
  const template = await meteoraTemplate(studioUrl, METEORA_POOL_STATE_TEMPLATE_ID);
  return postMeteoraScenario(studioUrl, {
    id: crypto.randomUUID(),
    name: `Meteora Pair Halt (${normalizedPool.slice(0, 6)}…)`,
    description: 'Disable a Meteora DLMM pair so it rejects swaps.',
    overrides: [
      {
        id: crypto.randomUUID(),
        templateId: template.id,
        values: { status: 1 },
        scenarioRelativeSlot: 0,
        label: 'Meteora pair halt',
        enabled: true,
        fetchBeforeUse: true,
        account: { pubkey: normalizedPool },
      },
    ],
    tags: ['meteora', 'pair-halt'],
  });
}

export type RaydiumScenarioResult = { id: string };

async function raydiumTemplate(studioUrl: string, templateId: string): Promise<ScenarioTemplate> {
  const response = await fetch(`${studioUrl}/v1/scenarios/templates`);
  if (!response.ok) throw new Error(`Failed to load scenario templates: ${response.status}`);
  const template = findScenarioTemplate((await response.json()) as ScenarioTemplate[], templateId);
  if (!template) throw new Error(`Raydium template ${templateId} is unavailable`);
  return template;
}

async function postRaydiumScenario(
  studioUrl: string,
  scenario: Record<string, unknown>
): Promise<RaydiumScenarioResult> {
  const body = stringify(scenario);
  if (!body) throw new Error('Failed to serialize Raydium scenario');
  const response = await fetch(`${studioUrl}/v1/scenarios`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  if (!response.ok) throw new Error((await response.text()) || `Failed to create Raydium scenario: ${response.status}`);
  const result = (await response.json()) as { id?: string };
  if (!result.id) throw new Error('Surfpool returned no scenario id');
  return { id: result.id };
}

function templateScenario(
  name: string,
  description: string,
  override: { templateId: string; values: Record<string, unknown>; label: string; account: unknown },
  tags: string[]
) {
  return {
    id: crypto.randomUUID(),
    name,
    description,
    overrides: [{ id: crypto.randomUUID(), ...override, scenarioRelativeSlot: 0, enabled: true, fetchBeforeUse: true }],
    tags,
  };
}

async function fetchRaydiumAccounts(rpcUrl: string, accounts: string[]): Promise<(RaydiumClmmAccount | null)[]> {
  const found: (RaydiumClmmAccount | null)[] = [];
  for (let start = 0; start < accounts.length; start += 100) {
    const requested = accounts.slice(start, start + 100);
    const response = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getMultipleAccounts',
        params: [requested, { encoding: 'base64', commitment: 'confirmed' }],
      }),
    });
    if (!response.ok) throw new Error(`Failed to read accounts from the surfnet: ${response.status}`);

    const payload = (await response.json()) as {
      result?: { value: ({ owner: string; data: [string, string] } | null)[] };
      error?: { message?: string };
    };
    if (payload.error) throw new Error(payload.error.message || 'Failed to read accounts from the surfnet');
    const values = payload.result?.value ?? [];
    if (values.length !== requested.length) {
      throw new Error(`The surfnet returned ${values.length} accounts for ${requested.length} requested`);
    }
    for (const value of values) {
      found.push(value ? { owner: value.owner, data: new Uint8Array(getBase64Encoder().encode(value.data[0])) } : null);
    }
  }
  return found;
}

/** sqrt_price_x64, tick_current and liquidity move together; the tick arrays on the path give the new liquidity. */
export async function createRaydiumClmmPriceShockScenario(
  studioUrl: string,
  rpcUrl: string,
  pool: string,
  priceFactor: string
): Promise<RaydiumScenarioResult> {
  const normalizedPool = pool.trim();
  const factor = Number(priceFactor.trim());
  if (!priceFactor.trim() || Number.isNaN(factor)) {
    throw new Error(`Invalid price factor "${priceFactor}": expected a decimal number such as 0.5`);
  }
  validateRaydiumPriceFactor(factor);
  if (!isAddress(normalizedPool)) throw new Error(`Invalid pool address: ${normalizedPool}`);

  await raydiumTemplate(studioUrl, RAYDIUM_CLMM_POOL_STATE_TEMPLATE_ID);
  const [poolAccount] = await fetchRaydiumAccounts(rpcUrl, [normalizedPool]);
  if (!poolAccount) throw new Error(`Raydium CLMM pool ${normalizedPool} was not found`);

  const plan = planPriceShock(normalizedPool, poolAccount, factor);
  const pathArrays = await Promise.all(plan.pathStartIndexes.map((start) => tickArrayAddress(normalizedPool, start)));
  const pathAccounts = await fetchRaydiumAccounts(rpcUrl, pathArrays);

  return postRaydiumScenario(studioUrl, buildPriceShockScenario(plan, raydiumLiquidityAfterShock(plan, pathAccounts)));
}

/** A CPMM pool prices off its two vaults, so the shock writes both token balances, not the pool. */
export async function createRaydiumCpmmPriceShockScenario(
  studioUrl: string,
  rpcUrl: string,
  pool: string,
  priceFactor: string
): Promise<RaydiumScenarioResult> {
  const normalizedPool = pool.trim();
  const factor = Number(priceFactor.trim());
  if (!priceFactor.trim() || Number.isNaN(factor)) {
    throw new Error(`Invalid price factor "${priceFactor}": expected a decimal number such as 0.5`);
  }
  validateRaydiumPriceFactor(factor);
  if (!isAddress(normalizedPool)) throw new Error(`Invalid pool address: ${normalizedPool}`);

  await raydiumTemplate(studioUrl, 'spl-token-account-balance');
  const [poolAccount] = await fetchRaydiumAccounts(rpcUrl, [normalizedPool]);
  if (!poolAccount) throw new Error(`Raydium CPMM pool ${normalizedPool} was not found`);
  const vaults = cpmmVaults(normalizedPool, poolAccount);
  const amounts = cpmmVaultAmountsAfterShock(poolAccount, await fetchRaydiumAccounts(rpcUrl, vaults), vaults, factor);

  return postRaydiumScenario(studioUrl, buildCpmmPriceShockScenario(normalizedPool, factor, vaults, amounts));
}

/** AMM v4 pools are keypair accounts (no PDA to derive), so the pool address is the override's pubkey. */
export async function createRaydiumAmmPoolStatusScenario(studioUrl: string, pool: string, status: string) {
  const normalizedPool = pool.trim();
  if (!isAddress(normalizedPool)) throw new Error(`Invalid pool address: ${normalizedPool}`);

  const template = await raydiumTemplate(studioUrl, 'raydium-amm-pool-state');
  const scenario = templateScenario(
    `Raydium AMM v4 Pool Status (${normalizedPool.slice(0, 6)}…)`,
    "Change which operations a Raydium AMM v4 pool's status allows.",
    {
      templateId: template.id,
      values: { status: Number(status) },
      label: 'Raydium AMM v4 pool status',
      account: { pubkey: normalizedPool },
    },
    ['raydium', 'pool-status']
  );
  return postRaydiumScenario(studioUrl, scenario);
}

/** A fee tier is the AmmConfig a pool points to, so it is read off the pool and overridden by pubkey. */
export async function createRaydiumClmmFeeTierScenario(
  studioUrl: string,
  rpcUrl: string,
  pool: string,
  feeBps: string
): Promise<RaydiumScenarioResult> {
  const normalizedPool = pool.trim();
  if (!isAddress(normalizedPool)) throw new Error(`Invalid pool address: ${normalizedPool}`);
  if (!/^\d+$/.test(feeBps.trim()) || Number(feeBps.trim()) >= 10000) {
    throw new Error(`fee must be a whole number of basis points below 10000, not "${feeBps}"`);
  }

  const template = await raydiumTemplate(studioUrl, 'raydium-clmm-amm-config');
  const [poolAccount] = await fetchRaydiumAccounts(rpcUrl, [normalizedPool]);
  if (!poolAccount) throw new Error(`Raydium CLMM pool ${normalizedPool} was not found`);
  const config = clmmAmmConfig(normalizedPool, poolAccount);
  const [configAccount] = await fetchRaydiumAccounts(rpcUrl, [config]);
  checkAmmConfig(config, configAccount);

  const bps = feeBps.trim();
  const scenario = templateScenario(
    `Raydium CLMM Fee Tier ${bps} bps (${normalizedPool.slice(0, 6)}…)`,
    "Change the trade fee of a Raydium CLMM pool's fee tier. Every pool on that tier is affected.",
    {
      templateId: template.id,
      values: { trade_fee_rate: Number(bps) * 100 },
      label: 'Raydium CLMM fee tier',
      account: { pubkey: config },
    },
    ['raydium', 'fee-tier']
  );
  return postRaydiumScenario(studioUrl, scenario);
}

export type PancakeswapScenarioResult = { id: string };

const PANCAKESWAP_CONFIG_TEMPLATE_ID = 'pancakeswap-clmm-amm-config';

async function postPancakeswapScenario(studioUrl: string, scenario: object): Promise<PancakeswapScenarioResult> {
  const body = stringify(scenario);
  if (!body) throw new Error('Failed to serialize PancakeSwap scenario');

  const response = await fetch(`${studioUrl}/v1/scenarios`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Failed to create PancakeSwap scenario: ${response.status}`);
  }

  const result = (await response.json()) as { id?: string };
  if (!result.id) throw new Error('Surfpool returned no scenario id');
  return { id: result.id };
}

async function fetchSurfnetAccounts(rpcUrl: string, accounts: string[]): Promise<(PoolAccount | null)[]> {
  const found: (PoolAccount | null)[] = [];
  for (let start = 0; start < accounts.length; start += 100) {
    const batch = accounts.slice(start, start + 100);
    const response = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getMultipleAccounts',
        params: [batch, { encoding: 'base64', commitment: 'confirmed' }],
      }),
    });
    if (!response.ok) throw new Error(`Failed to read accounts from the surfnet: ${response.status}`);

    const result = (await response.json()) as {
      error?: { message?: string };
      result?: { value: ({ owner: string; data: [string, string] } | null)[] };
    };
    if (result.error) throw new Error(`Failed to read accounts from the surfnet: ${result.error.message}`);
    const values = result.result?.value ?? [];
    // Callers match each account to its request by position, so a short reply would shift them all.
    if (values.length !== batch.length) {
      throw new Error(
        `Failed to read accounts from the surfnet: asked for ${batch.length} accounts, got ${values.length}`
      );
    }
    for (const value of values) {
      found.push(
        value ? { owner: value.owner, data: Uint8Array.from(atob(value.data[0]), (char) => char.charCodeAt(0)) } : null
      );
    }
  }
  return found;
}

// sqrt_price_x64, tick_current and liquidity move together; the tick arrays on the path give the new liquidity.
export async function createPancakeswapPriceShockScenario(
  studioUrl: string,
  rpcUrl: string,
  pool: string,
  priceFactor: string
): Promise<PancakeswapScenarioResult> {
  const normalizedPool = pool.trim();
  if (!isAddress(normalizedPool)) throw new Error(`Invalid pool address: ${normalizedPool}`);
  const factor = Number(priceFactor.trim());
  validatePancakeswapPriceFactor(factor);

  const [poolAccount] = await fetchSurfnetAccounts(rpcUrl, [normalizedPool]);
  if (!poolAccount) throw new Error(`PancakeSwap pool ${normalizedPool} was not found`);

  const plan = await planPancakeswapPriceShock(normalizedPool, poolAccount, factor);
  const pathAccounts = await fetchSurfnetAccounts(
    rpcUrl,
    plan.pathTickArrays.map((tickArray) => tickArray.address)
  );
  return postPancakeswapScenario(studioUrl, buildPancakeswapPriceShockScenario(plan, pathAccounts));
}

export async function createPancakeswapClmmFeeTierScenario(
  studioUrl: string,
  rpcUrl: string,
  pool: string,
  feeBps: string
): Promise<PancakeswapScenarioResult> {
  const normalizedPool = pool.trim();
  if (!isAddress(normalizedPool)) throw new Error(`Invalid pool address: ${normalizedPool}`);
  const bps = feeBps.trim();
  if (!/^\d+$/.test(bps) || Number(bps) >= 10000) {
    throw new Error(`fee must be a whole number of basis points below 10000, not "${feeBps}"`);
  }

  const [poolAccount] = await fetchSurfnetAccounts(rpcUrl, [normalizedPool]);
  if (!poolAccount) throw new Error(`PancakeSwap pool ${normalizedPool} was not found`);
  checkPoolState(normalizedPool, poolAccount);
  const config = getAddressDecoder().decode(poolAccount.data.subarray(AMM_CONFIG_OFFSET, AMM_CONFIG_OFFSET + 32));

  const [configAccount] = await fetchSurfnetAccounts(rpcUrl, [config]);
  if (!configAccount) throw new Error(`AmmConfig ${config} of pool ${normalizedPool} was not found`);
  checkAccount(config, configAccount, AMM_CONFIG_LEN, 'AmmConfig');

  const scenario = pancakeswapScenario(
    `PancakeSwap CLMM Fee Tier ${bps} bps (${normalizedPool.slice(0, 6)}…)`,
    "Change the trade fee of a PancakeSwap CLMM pool's fee tier. Every pool on that tier is affected.",
    {
      templateId: PANCAKESWAP_CONFIG_TEMPLATE_ID,
      values: { trade_fee_rate: Number(bps) * 100 },
      scenarioRelativeSlot: 0,
      label: 'PancakeSwap CLMM fee tier',
      account: { pubkey: config },
    },
    ['pancakeswap', 'fee-tier']
  );
  return postPancakeswapScenario(studioUrl, scenario);
}

/**
 * Build the POST body for creating a new scenario.
 */
export function createScenarioPayload(scenario: Scenario) {
  return {
    id: scenario.id,
    name: scenario.name,
    description: scenario.description,
    overrides: [],
    tags: [],
  };
}

/**
 * The backend override document as PATCH payloads must send it. The index
 * signature lets fields the UI does not know about (loaded via
 * `ScenarioAction.original`) pass through a full-replace PATCH unharmed.
 */
export type OverridePayload = {
  id: string;
  templateId: string;
  values: Record<string, unknown>;
  scenarioRelativeSlot: number;
  label: string;
  enabled: boolean;
  fetchBeforeUse: boolean;
  keepAlive?: unknown[];
  account?: unknown;
  [passthrough: string]: unknown;
};

// Only [] has meaning: keep-alive off for the account from this override on. Absent, or any other value,
// keeps the template's. The engine refuses a boolean, so a payload sends keepAlive only when this is true.
export const isKeepAliveOff = (keepAlive: unknown) => Array.isArray(keepAlive) && keepAlive.length === 0;

/**
 * Convert a scenario's steps/actions into the backend "overrides" format
 * and return the full PATCH payload. Mirrors the scenario editor's sync
 * payload: everything loaded from the backend (override ids, values, account,
 * fetchBeforeUse, keepAlive, enabled, tags) is carried through, so a metadata-only
 * update cannot strip a scenario of its data.
 */
export function buildUpdatePayload(scenario: Scenario) {
  const overrides = (scenario.steps || []).flatMap((step, stepIndex) => {
    const slotNumber = step.slotNumber ?? stepIndex;
    return (step.actions || []).map((action) => {
      const original = (action.original ?? {}) as Partial<OverridePayload>;
      const override: OverridePayload = {
        ...original,
        id: action.overrideId || `${action.actionId}_${slotNumber}`,
        templateId: action.actionId,
        values: flattenOverrideValues(action.overrides, action.modifiedFields),
        scenarioRelativeSlot: slotNumber,
        label: action.action,
        enabled: original.enabled ?? true,
        fetchBeforeUse: action.fetchBeforeUse || false,
        keepAlive: action.keepAlive,
      };
      if (!isKeepAliveOff(override.keepAlive)) delete override.keepAlive;
      if (action.account) {
        override.account = action.account;
      }
      return override;
    });
  });

  return {
    id: scenario.id,
    name: scenario.name,
    description: scenario.description || '',
    overrides,
    tags: scenario.tags || [],
  };
}

/**
 * Collect an action's override values into the flat dot-notation map the backend expects.
 *
 * Only the paths in modifiedFields are sent. In the editor, overrides is the whole account as it
 * was read when the override was selected, so any other field is a stale snapshot that would
 * overwrite the live account when the scenario plays. A path is either a flat key (values
 * restored from the backend) or a dotted path into the nested editing state. Without
 * modifiedFields, every top-level value is the intended one and is kept.
 */
export function flattenOverrideValues(
  overrides: Record<string, unknown> | undefined,
  modifiedFields?: string[]
): Record<string, unknown> {
  const flat: Record<string, unknown> = {};
  if (!overrides) return flat;

  // A LosslessNumber is a scalar u64, not a nested object to recurse into.
  const isNestedObject = (value: unknown): boolean =>
    value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof LosslessNumber);

  for (const path of modifiedFields ?? Object.keys(overrides)) {
    let current: unknown = overrides;
    if (Object.prototype.hasOwnProperty.call(overrides, path)) {
      current = overrides[path];
    } else {
      // Arrays are walked too: a path such as prices.3.price.value edits one entry of an array.
      for (const key of path.split('.')) {
        if ((isNestedObject(current) || Array.isArray(current)) && Object.prototype.hasOwnProperty.call(current, key)) {
          current = (current as Record<string, unknown>)[key];
        } else {
          current = undefined;
          break;
        }
      }
    }

    if (current !== undefined && !isNestedObject(current)) {
      flat[path] = current;
    }
  }

  return flat;
}

/**
 * Map a Scenario to a ScenarioBentoItem for display in GenericBento.
 */
export function scenarioToBentoItem(scenario: Scenario): ScenarioBentoItem {
  return {
    id: String(scenario.id),
    name: String(scenario.name),
    description: String(scenario.description || 'No description available'),
    status: scenario.status
      ? {
          online: scenario.status === 'active' || scenario.status === 'running',
          status: String(scenario.status),
        }
      : undefined,
    created_at: scenario.created_at,
    updated_at: scenario.updated_at,
    steps: scenario.steps,
    tags: scenario.tags,
    metadata: scenario.metadata,
  };
}

/**
 * Augment a base prompt with selected protocol names.
 */
export function buildAiPrompt(basePrompt: string, selectedProtocolIds: Set<string>): string {
  const trimmed = basePrompt.trim();
  const selectedProtocolNames = PROTOCOLS.filter((p) => selectedProtocolIds.has(p.id)).map((p) => p.name);

  if (selectedProtocolNames.length === 0) {
    return trimmed;
  }

  const protocolContext = [...selectedProtocolIds]
    .map(getProtocolAiContext)
    .filter((context): context is string => Boolean(context))
    .join('\n\n');

  return `${trimmed}\n\nUse only these protocols: ${selectedProtocolNames.join(', ')}.${
    protocolContext ? `\n\n${protocolContext}` : ''
  }`;
}

/** Extract the created scenario id from the MCP result returned by create_scenario. */
export function createdScenarioIdFromToolResult(result: unknown): string | null {
  const candidates: unknown[] = [result];
  if (result && typeof result === 'object') {
    const record = result as Record<string, unknown>;
    if (record.isError === true) return null;
    candidates.push(record.structuredContent);
    if (Array.isArray(record.content)) {
      for (const item of record.content) {
        if (!item || typeof item !== 'object') continue;
        const text = (item as Record<string, unknown>).text;
        if (typeof text !== 'string') continue;
        try {
          candidates.push(JSON.parse(text));
        } catch {
          // Non-JSON text cannot identify a created scenario.
        }
      }
    }
  }

  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    const record = candidate as Record<string, unknown>;
    if (record.error) continue;
    for (const key of ['scenarioId', 'scenario_id', 'id']) {
      if (typeof record[key] === 'string' && record[key]) return record[key] as string;
    }
    if (typeof record.url === 'string') {
      try {
        const id = new URL(record.url).searchParams.get('id');
        if (id) return id;
      } catch {
        // Ignore malformed URLs returned by a tool.
      }
    }
  }

  return null;
}
