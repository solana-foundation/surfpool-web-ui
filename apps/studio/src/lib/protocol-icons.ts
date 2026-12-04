// Protocol definitions
export interface Protocol {
  id: string;
  name: string;
  icon: string;
}

export const PROTOCOLS: Protocol[] = [
  { id: 'pyth', name: 'Pyth', icon: '/assets/pyth.svg' },
  { id: 'chainlink', name: 'Chainlink', icon: '/assets/chainlink.svg' },
  { id: 'switchboard', name: 'Switchboard', icon: '/assets/switchboard.svg' },
  { id: 'jupiter', name: 'Jupiter', icon: '/assets/jupiter.svg' },
  { id: 'raydium', name: 'Raydium', icon: '/assets/raydium.svg' },
  { id: 'whirlpool', name: 'Whirlpool', icon: '/assets/whirlpool.svg' },
  { id: 'kamino', name: 'Kamino', icon: '/assets/kamino.svg' },
  { id: 'meteora', name: 'Meteora', icon: '/assets/meteora.svg' },
  { id: 'pump', name: 'Pump', icon: '/assets/pump.svg' },
  { id: 'pumpswap', name: 'PumpSwap', icon: '/assets/pumpswap.svg' },
  { id: 'solfi', name: 'SolFi', icon: '/assets/solfi-badged.png' },
  { id: 'bisonfi', name: 'BisonFi', icon: '/assets/bisonfi.svg' },
  { id: 'phoenix-eternal', name: 'Phoenix Eternal', icon: '/assets/phoenix.svg' },
  { id: 'humidifi', name: 'HumidiFi', icon: '/assets/humidifi.svg' },
  { id: 'goonfi', name: 'GoonFi', icon: '/assets/goonfi.svg' },
  { id: 'pancakeswap', name: 'PancakeSwap', icon: '/assets/pancakeswap.svg' },
];

// Shared protocol icon mappings (derived from PROTOCOLS for backwards compatibility)
export const PROTOCOL_ICONS: Record<string, string> = Object.fromEntries(PROTOCOLS.map((p) => [p.id, p.icon]));

export function getProtocolIcon(protocolId: string, fallback = '/assets/surfpool.svg'): string {
  return PROTOCOL_ICONS[protocolId] || fallback;
}
