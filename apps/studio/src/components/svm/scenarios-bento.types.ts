import type { Scenario, ScenarioStep } from '@/lib/scenarios-data';
import type { BentoItem } from './generic-bento';

export interface ScenariosBentoProps {
  scenarios: Scenario[];
  onRefresh?: () => void;
  onDetailPaneChange?: (isOpen: boolean) => void;
  initialSelectedId?: string;
  initialTab?: string;
}

export interface GenerationLog {
  timestamp: string;
  prompt: string;
  modelId: string;
  modelName: string;
  providerName: string;
  protocols: string[];
  response: string;
  status: 'success' | 'error';
  errorMessage?: string;
}

export interface ScenarioBentoItem extends BentoItem {
  created_at?: string;
  updated_at?: string;
  steps?: ScenarioStep[];
  tags?: string[];
}

export interface ExampleScenario {
  label: string;
  prompt: string;
  icon: string;
  protocols: string[];
}

export const exampleScenarios: ExampleScenario[] = [
  {
    label: 'Market Crash',
    prompt: 'SOL crashes from $145 to $85 in 10s, then rebounds to $110',
    icon: '📉',
    protocols: ['pyth'],
  },
  {
    label: 'DEX Arbitrage',
    prompt: 'JTO is 1% cheaper on Raydium AMM than on Raydium CLMM, enabling a SOL → JTO → SOL arbitrage',
    icon: '🔺',
    protocols: ['raydium'],
  },
  {
    label: 'Liquidation Arbitrage',
    prompt:
      'Crash a Kamino collateral price in the Scope oracle so an obligation becomes unhealthy, while Whirlpool pools keep their real price - the gap makes liquidating it profitable',
    icon: '💰',
    protocols: ['kamino', 'whirlpool'],
  },
  {
    label: 'HumidiFi Price Shock',
    prompt:
      "Create an editable scenario on the HumidiFi SOL/USDC market where HumidiFi's price for SOL drops to $100, so swaps fill at that price. Prepare state only; do not build or execute a swap.",
    icon: '💧',
    protocols: ['humidifi'],
  },
  {
    label: 'PMM Arbitrage',
    prompt:
      'SOL drops 5% on the Orca Whirlpool SOL/USDC pool while GoonFi still prices it at the old level, so buying SOL on Whirlpool and selling it to GoonFi is profitable',
    icon: '⚖️',
    protocols: ['goonfi', 'whirlpool'],
  },
  {
    label: 'SolFi Risk-Off',
    prompt:
      'Create an editable WSOL/USDC scenario where SOL crashes to $50, so the PMM becomes cautious about accumulating more SOL without completely leaving the market. It should keep serving small trades, buy SOL at a 1% discount, spend no more than 25 USDC on sellers, and continue selling SOL at its normal 0.1% spread. To achieve this, use the SolFi price override, apply a directional spread, and limit the USDC vault balance.',
    icon: '🛡️',
    protocols: ['solfi'],
  },
  {
    label: 'Cross-Pair Arbitrage',
    prompt:
      "Keep BisonFi's SOL/USDC pool at its current price and set its SOL/USDT pool 1.5% higher, while USDT still trades at $1 on Orca Whirlpool, so buying SOL for USDC on BisonFi, selling it for USDT on BisonFi and swapping the USDT back to USDC on Whirlpool is profitable",
    icon: '🐃',
    protocols: ['bisonfi', 'whirlpool'],
  },
  {
    label: 'Triangular Arbitrage',
    prompt:
      'Create a triangular arbitrage opportunity across BTC/USD, ETH/USD, and ETH/BTC price feeds that yields a profitable trading cycle',
    icon: '🔄',
    protocols: ['pyth'],
  },
  {
    label: 'Fresh Launch',
    prompt: "Reset Fartcoin's bonding curve to its fresh launch state so it can be bought from the start again",
    icon: '🚀',
    protocols: ['pump'],
  },
  {
    label: 'Pump Graduation',
    prompt:
      'Create an editable Pump Graduation scenario for token mint <PASTE_TOKEN_MINT_HERE> using the specialized Pump graduation tool. Call the tool exactly once with this tokenMint. If validation fails, report the error and do not retry without tokenMint. Prepare only the three state overrides; do not build buy, migrate, or sell transactions.',
    icon: '🪙',
    protocols: ['pump'],
  },
  {
    label: 'PumpSwap Pool',
    prompt:
      "Set The Official 67 Coin's canonical PumpSwap pool virtual_quote_reserves to 15000000000000 so buying it becomes far more expensive",
    icon: '💧',
    protocols: ['pumpswap'],
  },
  {
    label: 'PumpSwap Price Shock',
    prompt:
      'Create an editable PumpSwap price shock for token mint <PASTE_TOKEN_MINT_HERE>. Fetch the existing override templates, then call create_scenario once with the pump-amm-canonical-pool template, base_mint set to that mint, virtual_quote_reserves set to 15000000000000, slot 1, and fetchBeforeUse enabled. Prepare state only; do not build or execute a swap.',
    icon: '⚡',
    protocols: ['pumpswap'],
  },
  {
    label: 'Phoenix Price Shock',
    prompt:
      'Create an editable Phoenix price shock that drops the mark price of market <PASTE_MARKET_SYMBOL_OR_ADDRESS> by 10% from its current mark. Prepare state only; do not submit trades or liquidations.',
    icon: '📉',
    protocols: ['phoenix-eternal'],
  },
  {
    label: 'Chainlink Price Crash',
    prompt: "Crash SOL to $60 on Chainlink's SOL / USD data feed",
    icon: '🔗',
    protocols: ['chainlink'],
  },
  {
    label: 'Whirlpool Fee Spike',
    prompt:
      'Raise the swap fee of the deepest Whirlpool SOL/USDC pool to 1%, making every swap through it more expensive.',
    icon: '🔥',
    protocols: ['whirlpool'],
  },
  {
    label: 'Meteora Pair Halt',
    prompt: 'Disable the deepest Meteora DLMM SOL/USDC pair so it rejects new swaps.',
    icon: '🧊',
    protocols: ['meteora'],
  },
  {
    label: 'Meteora DAMM v2 Pool Halt',
    prompt: 'Halt swaps on the deepest Meteora DAMM v2 SOL/USDC pool.',
    icon: '🛑',
    protocols: ['meteora'],
  },
  {
    label: 'Raydium Pool Freeze',
    prompt:
      'Freeze the deepest Raydium AMM v4 SOL/USDC pool so it only allows withdrawals, blocking new swaps and deposits.',
    icon: '🧊',
    protocols: ['raydium'],
  },
  {
    label: 'Raydium CLMM Swap Freeze',
    prompt:
      'Disable swaps on the deepest Raydium CLMM SOL/USDC pool, leaving deposits, withdrawals and fee collection open.',
    icon: '⛔',
    protocols: ['raydium'],
  },
  {
    label: 'Raydium CPMM Swap Halt',
    prompt: 'Halt swaps on the deepest Raydium CPMM SOL/USDC pool, leaving deposits and withdrawals open.',
    icon: '🛑',
    protocols: ['raydium'],
  },
  {
    label: 'PancakeSwap Swap Freeze',
    prompt:
      'Disable swaps on the deepest PancakeSwap SOL/USDC pool, leaving deposits, withdrawals and fee collection open.',
    icon: '⛔',
    protocols: ['pancakeswap'],
  },
];
