import { GOONFI_FEATURED_MARKETS } from '@/lib/pmms/goonfi';
import { HUMIDIFI_FEATURED_MARKETS } from '@/lib/pmms/humidifi';
import { fetchDynamicRefOptions } from '@/lib/scenarios-api';
import { comboboxResults } from '@/test-utils';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ScenarioEditor from './scenario-editor';

vi.mock('@/hooks/use-app-config', () => ({
  useAppConfig: () => ({ studioUrl: 'http://studio', rpcUrl: 'http://rpc' }),
}));
vi.mock('@surfpool/ui', async () => ({
  Combobox: (await import('@/test-utils')).MockCombobox,
  ComboboxLabel: ({ children }: any) => <span>{children}</span>,
  ComboboxOption: ({ children }: any) => <div>{children}</div>,
  Dropdown: ({ children }: any) => <div>{children}</div>,
  DropdownButton: ({ children, title, disabled }: any) => (
    <button title={title} disabled={disabled}>
      {children}
    </button>
  ),
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownItem: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
  DropdownLabel: ({ children }: any) => <span>{children}</span>,
  DropdownDescription: ({ children }: any) => <span>{children}</span>,
  Select: ({ children, ...props }: any) => <select {...props}>{children}</select>,
  Switch: ({ checked, onChange }: any) => {
    const handleChange = (event: any) => onChange(event.target.checked);

    return <input type="checkbox" checked={checked} onChange={handleChange} />;
  },
}));
vi.mock('./transaction-inspector', () => ({ default: () => null }));
vi.mock('@/lib/scenarios-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/scenarios-api')>()),
  fetchDynamicRefOptions: vi.fn().mockResolvedValue([]),
}));

const collateralTemplate = {
  id: 'trader-collateral-field',
  name: 'Collateral field',
  protocol: 'Phoenix Eternal',
  description: 'Set collateral',
  accountType: 'Trader',
  address: { pubkey: 'trader' },
  properties: [{ path: 'traderState.quoteLotCollateral' }],
  idl: {
    types: [
      {
        name: 'Trader',
        type: { kind: 'struct', fields: [{ name: 'traderState', type: { defined: { name: 'TraderState' } } }] },
      },
      { name: 'TraderState', type: { kind: 'struct', fields: [{ name: 'quoteLotCollateral', type: 'i64' }] } },
    ],
  },
};

const bisonFiTemplate = {
  id: 'bisonfi-depth',
  name: 'Depth',
  protocol: 'BisonFi',
  description: 'Set market depth',
  accountType: 'Pool',
  address: { pubkey: '' },
  rawLayout: true,
  properties: [{ path: 'base_reserve', offset: 0, encoding: 'u64' }],
};
const PAUSED_CLOCK_WARNING_TEXT =
  'Time-sensitive scenario: pausing the clock may make the program refuse transactions due to time mismatches. Running clock is recommended.';
const PAUSED_PLAY = 'Pause clock and step through slots';
const RUNNING_PLAY = 'Run clock and play all slots';

const fetchMock = vi.fn();

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', fetchMock);
  vi.mocked(fetchDynamicRefOptions).mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const stepAction = (template: any, account: unknown = template.address, overrides: Record<string, unknown> = {}) => ({
  protocolId: 'phoenix-eternal',
  actionId: template.id,
  protocol: 'Phoenix Eternal',
  action: template.name,
  account,
  overrides,
});

const renderEditor = (
  ...actions: Array<ReturnType<typeof stepAction> & { keepAlive?: unknown[]; modifiedFields?: string[] }>
) =>
  render(
    <ScenarioEditor scenarioId="editor-test" initialSteps={[{ id: 'slot', name: 'Slot', type: 'slot', actions }]} />
  );

async function loadEditor(
  template: any = collateralTemplate,
  values: Record<string, unknown> = {},
  account: unknown = template.address
) {
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => (url.endsWith('/templates') ? [template] : { result: { value: null } }),
  }));
  renderEditor(stepAction(template, account, values));
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
}

async function openEditor(
  template: any = collateralTemplate,
  values: Record<string, unknown> = {},
  account: unknown = template.address
) {
  await loadEditor(template, values, account);
  fireEvent.click(await screen.findByTitle(`Phoenix Eternal: ${template.name}`));
  fireEvent.click(await screen.findByText(template.name));
}

const savedOverride = async (button = 'Update Action', index = -1) => {
  fireEvent.click(await screen.findByRole('button', { name: button }));
  const patch = await waitFor(() => {
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(call).toBeDefined();
    return call!;
  });
  return JSON.parse(patch[1].body).overrides.at(index);
};

const pda = { pda: { programId: 'pool-program', seeds: [{ string: 'pool' }, { propertyRef: 'mint' }] } };
const mints = [
  { id: 'old', label: 'Old', value: 'OldMint' },
  { id: 'new', label: 'New', value: 'NewMint' },
];
const mintTemplate = {
  ...collateralTemplate,
  id: 'pump-bonding-curve-custom',
  address: pda,
  properties: [{ path: 'mint', type: 'constant_ref', constant: 'mints' }],
  constants: { mints: { label: 'Mint', options: mints } },
};

it('re-derives the address of a PDA template after a seed edit, even over a saved pubkey', async () => {
  await openEditor(mintTemplate, { mint: 'OldMint' }, { pubkey: 'OldPool' });
  fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'NewMint' } });
  expect(await savedOverride()).toMatchObject({ account: pda, values: { mint: 'NewMint' } });
});

it('reads a saved PDA action from the account it was saved with', async () => {
  await openEditor(mintTemplate, { mint: 'OldMint' }, { pubkey: 'OldPool' });
  await waitFor(() => {
    const read = fetchMock.mock.calls.find(
      ([, init]) => typeof init?.body === 'string' && JSON.parse(init.body).method === 'getAccountInfo'
    );
    expect(read && JSON.parse(read[1].body).params[0]).toBe('OldPool');
  });
});

it('selects a saved value a small static catalog lacks as its custom option, showing the value', async () => {
  await openEditor(mintTemplate, { mint: 'CustomMint' });
  const select = await screen.findByRole('combobox');
  expect(select).toHaveValue('CustomMint');
  expect(select).toHaveDisplayValue('Custom · CustomMint');
});

const marketTemplates = [
  {
    name: 'Market move',
    id: 'phoenix-market-move',
    prices: ['target_ticks'],
  },
  {
    name: 'Risk factors',
    id: 'phoenix-market-risk-factors',
    prices: ['maintenanceRiskFactor'],
  },
];

const marketTemplate = (market: (typeof marketTemplates)[number]) => ({
  ...collateralTemplate,
  ...market,
  accountType: 'PerpAssetMap',
  address: { pubkey: 'template-map' },
  properties: [
    { path: 'symbol', type: 'dynamic_ref', source: 'list_phoenix_markets' },
    ...market.prices.map((path) => ({ path, type: 'input', value_type: 'string' })),
  ],
  idl: {
    types: [
      {
        name: 'PerpAssetMap',
        type: {
          kind: 'struct',
          fields: [{ name: 'discriminator', type: { array: ['u8', 8] } }],
        },
      },
    ],
  },
});

it.each(marketTemplates)('edits and saves $name using input template fields', async (market) => {
  const template = marketTemplate(market);
  const values: Record<string, string> = { symbol: 'SOL' };
  for (const name of market.prices) values[name] = '1';
  await openEditor(template, values, { pubkey: 'saved-map' });
  const target = '18446744073709551615';
  for (const name of market.prices) {
    const input = await screen.findByPlaceholderText(`Enter ${name}...`);
    expect(input).toHaveAttribute('type', 'text');
    fireEvent.change(input, { target: { value: target } });
    values[name] = target;
  }
  expect(await screen.findByLabelText('symbol')).toHaveValue('Custom · SOL');
  const override = await savedOverride();
  expect(override.templateId).toBe(market.id);
  expect(override.account).toEqual({ pubkey: 'template-map' });
  expect(override.values).toEqual(values);
});

const rpcParams = () =>
  fetchMock.mock.calls.filter(([url]) => url === 'http://rpc').map(([, init]) => JSON.parse(init.body).params);

const keepAliveTemplate = {
  ...collateralTemplate,
  id: 'trader-collateral-keep-alive',
  name: 'Kept-alive collateral',
  keepAlive: [{ template: 'fresh', address: { type: 'override' }, values: { slot: '$slot' } }],
};

const keepAliveSwitch = () => screen.getByText('Keep alive').nextElementSibling as HTMLInputElement;

async function reopenOverride(
  template: any,
  keepAlive?: unknown[],
  ...laterSlotActions: Parameters<typeof renderEditor>
) {
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => (url.endsWith('/templates') ? [template] : { result: { value: null } }),
  }));
  const actions = [
    { ...stepAction(template, template.address, { 'traderState.quoteLotCollateral': 5 }), keepAlive },
    ...laterSlotActions,
  ];
  render(
    <ScenarioEditor
      scenarioId="editor-test"
      initialSteps={actions.map((action, index) => ({
        id: `slot-${index}`,
        name: 'Slot',
        type: 'slot',
        actions: [action],
      }))}
    />
  );
  fireEvent.click(await screen.findByTitle(`Phoenix Eternal: ${template.name}`));
  fireEvent.click(await screen.findByText(template.name));
  await waitFor(() => expect(screen.getByPlaceholderText('Enter quoteLotCollateral...')).toHaveValue(5));
}

it('shows keep alive off for a reopened keepAlive: [] override and sends [] back', async () => {
  await reopenOverride(keepAliveTemplate, []);
  expect(keepAliveSwitch()).not.toBeChecked();
  expect((await savedOverride()).keepAlive).toEqual([]);
});

it('keeps keepAlive: [] behind a hidden switch, on save and on Play', async () => {
  await reopenOverride(collateralTemplate, []);
  expect(screen.queryByText('Keep alive')).not.toBeInTheDocument();
  expect((await savedOverride()).keepAlive).toEqual([]);

  fireEvent.keyDown(window, { key: 'Escape' });
  fireEvent.click(await screen.findByText(RUNNING_PLAY));
  await waitFor(() => expect(registrations()).toHaveLength(1));
  expect(registrations()[0].params[0].overrides[0].keepAlive).toEqual([]);
});

it.each([
  { saved: 'no keepAlive', keepAlive: undefined },
  { saved: 'a non-empty keepAlive', keepAlive: [{ template: 'fresh' }] },
])('shows keep alive on for an override with $saved and sends none', async ({ keepAlive }) => {
  await reopenOverride(keepAliveTemplate, keepAlive);
  expect(keepAliveSwitch()).toBeChecked();
  expect(await savedOverride()).not.toHaveProperty('keepAlive');
});

it('sends keepAlive: [] when keep alive is turned off', async () => {
  await reopenOverride(keepAliveTemplate);
  fireEvent.click(keepAliveSwitch());
  expect((await savedOverride()).keepAlive).toEqual([]);
});

it('sends no keepAlive when keep alive is turned back on for a reopened keepAlive: [] override', async () => {
  await reopenOverride(keepAliveTemplate, []);
  fireEvent.click(keepAliveSwitch());
  expect(await savedOverride()).not.toHaveProperty('keepAlive');
});

it('never sends a boolean keepAlive, also for actions cached before keepAlive became a list', async () => {
  const cached = (keepAlive: boolean) => keepAlive as unknown as unknown[];
  await reopenOverride(keepAliveTemplate, cached(false), {
    ...stepAction(keepAliveTemplate),
    action: 'Not reopened',
    keepAlive: cached(true),
  });
  expect(keepAliveSwitch()).toBeChecked();
  await savedOverride();
  const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
  const { overrides } = JSON.parse(patch[1].body);
  expect(overrides).toHaveLength(2);
  for (const override of overrides) expect(override).not.toHaveProperty('keepAlive');
});

const poolTemplate = {
  ...collateralTemplate,
  id: 'jupiter-perps-pool',
  name: 'Pool LP price guard',
  protocol: 'Phoenix Eternal',
  accountType: 'Pool',
  address: { pubkey: 'pool' },
  properties: [{ path: 'max_lp_token_price_change_bps' }],
  idl: {
    types: [
      {
        name: 'Pool',
        type: {
          kind: 'struct',
          fields: [
            { name: 'name', type: 'string' },
            { name: 'bump', type: 'u8' },
            { name: 'aum_usd', type: 'u64' },
            { name: 'max_lp_token_price_change_bps', type: 'u64' },
          ],
        },
      },
    ],
  },
};
const poolAccount = { name: 'Pool', bump: 252, aum_usd: 999, aum_usd_updated_at: 1, max_lp_token_price_change_bps: 25 };

const readsPoolAccount = () =>
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () =>
      url.endsWith('/templates') ? [poolTemplate] : { result: { value: { data: { parsed: { ...poolAccount } } } } },
  }));

it('saves only the edited field of the account it reads, not the rest of the account', async () => {
  await openEditor(poolTemplate);
  readsPoolAccount();
  fireEvent.click(await screen.findByRole('heading', { name: poolTemplate.name }));
  const input = await screen.findByPlaceholderText('Enter max_lp_token_price_change_bps...');
  await waitFor(() => expect(input).toHaveValue(25));

  fireEvent.change(input, { target: { value: '50' } });

  expect((await savedOverride()).values).toEqual({ max_lp_token_price_change_bps: 50 });
});

it('saves only the edited field again when a new override is reopened and updated without edits', async () => {
  await loadEditor(poolTemplate);
  fireEvent.click(await screen.findByTitle(`Phoenix Eternal: ${poolTemplate.name}`));
  readsPoolAccount();
  const protocolIcons = await waitFor(() => {
    const icons = screen.getAllByAltText('Phoenix Eternal');
    expect(icons).toHaveLength(2);
    return icons;
  });
  fireEvent.click(protocolIcons[1]);
  const input = await screen.findByPlaceholderText('Enter max_lp_token_price_change_bps...');
  await waitFor(() => expect(input).toHaveValue(25));
  fireEvent.change(input, { target: { value: '50' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add to Selected Slot' }));

  fireEvent.click((await screen.findAllByText(poolTemplate.name))[1]);
  await waitFor(() => expect(screen.getByPlaceholderText('Enter max_lp_token_price_change_bps...')).toHaveValue(50));
  fetchMock.mockClear();

  expect((await savedOverride('Update Action', 1)).values).toEqual({ max_lp_token_price_change_bps: 50 });
});

it('keeps every saved value of a reopened override saved without edits', async () => {
  const values = { max_lp_token_price_change_bps: 40, 'limit.max_aum_usd': 5, aum_usd: 7 };
  readsPoolAccount();
  renderEditor({ ...stepAction(poolTemplate, poolTemplate.address, values), modifiedFields: Object.keys(values) });
  fireEvent.click(await screen.findByTitle(`Phoenix Eternal: ${poolTemplate.name}`));
  fireEvent.click(await screen.findByText(poolTemplate.name));
  await waitFor(() => expect(screen.getByPlaceholderText('Enter max_lp_token_price_change_bps...')).toHaveValue(40));

  expect((await savedOverride()).values).toEqual(values);
});

it('reads the own account of a fixed-address template with IDL fields as parsed JSON', async () => {
  await openEditor(collateralTemplate, {}, { pubkey: 'saved-trader' });
  await waitFor(() => expect(rpcParams()).toEqual([['trader', { commitment: 'confirmed', encoding: 'jsonParsed' }]]));
});

it('keeps the trader of a dialog-created collateral override when it is saved from the editor', async () => {
  const trader = 'HB66UQf7Bv82q9VPhg9Hz6RcDaTMY1yJm8KVDA8VG7Gp';
  const template = {
    ...collateralTemplate,
    id: 'phoenix-trader-collateral',
    name: 'Phoenix Trader Collateral',
    address: { pubkey: '' },
    properties: [{ path: 'effective_collateral_usdc', type: 'input', value_type: 'string' }],
  };
  await loadEditor(template, { effective_collateral_usdc: '1000' }, { pubkey: trader });
  fetchMock.mockImplementation(async () => ({
    ok: true,
    json: async () => ({ result: { value: { data: ['', 'base64'] } } }),
  }));
  fireEvent.click(await screen.findByTitle(`Phoenix Eternal: ${template.name}`));
  fireEvent.click(await screen.findByText(template.name));
  await waitFor(() =>
    expect(rpcParams()).toEqual([
      [trader, { commitment: 'confirmed', encoding: 'base64', dataSlice: { offset: 0, length: 0 } }],
    ])
  );
  fireEvent.change(await screen.findByPlaceholderText('Enter effective_collateral_usdc...'), {
    target: { value: '2000' },
  });
  expect(await savedOverride()).toMatchObject({
    account: { pubkey: trader },
    values: { effective_collateral_usdc: '2000' },
  });
});

it.each(marketTemplates)('sends only the inputs of a newly selected $name action', async (market) => {
  const template = marketTemplate(market);
  vi.mocked(fetchDynamicRefOptions).mockResolvedValue([{ value: 'SOL', address: 'solOrderbook' }]);
  await openEditor(template);
  // As on a surfnet with the Phoenix IDL: jsonParsed decodes the map, base64 returns its bytes.
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const config = url === 'http://rpc' ? JSON.parse(`${init?.body}`).params[1] : undefined;
    const data =
      config?.encoding === 'jsonParsed' ? { parsed: { numAssets: 90, padding0: [0, 0, 0, 0, 0, 0] } } : ['', 'base64'];
    return { ok: true, json: async () => ({ result: { value: { data } } }) };
  });

  fireEvent.click(await screen.findByRole('heading', { name: template.name }));
  fireEvent.click(await screen.findByRole('button', { name: 'SOL' }));
  const values: Record<string, string> = { symbol: 'SOL' };
  for (const name of market.prices) {
    fireEvent.change(await screen.findByPlaceholderText(`Enter ${name}...`), { target: { value: '1' } });
    values[name] = '1';
  }

  expect((await savedOverride()).values).toEqual(values);
  expect(rpcParams().at(-1)).toEqual([
    'template-map',
    { commitment: 'confirmed', encoding: 'base64', dataSlice: { offset: 0, length: 0 } },
  ]);
});

it('picks the listed market a template field is given by symbol in any case or by orderbook address', async () => {
  const amat = 'AvPTRe4XjC1xdVhwzUiVwDDfqrqm6eVaKMAnS39raEjW';
  vi.mocked(fetchDynamicRefOptions).mockResolvedValue([
    { value: 'AMAT', address: amat },
    { value: 'AMD', address: 'ABBz13DENxvLRLh6pjHxNsxBPNNbEnfiMPPXrx8sK7qN' },
  ]);
  await openEditor(marketTemplate(marketTemplates[0]), { symbol: 'AMD', target_ticks: '1' }, { pubkey: 'saved-map' });
  const field = await screen.findByLabelText('symbol');
  await waitFor(() => expect(field).toHaveValue('AMD'));

  fireEvent.change(field, { target: { value: 'amat' } });
  expect(comboboxResults('symbol')).toEqual(['AMAT']);
  fireEvent.change(field, { target: { value: amat } });
  expect(comboboxResults('symbol')).toEqual(['AMAT']);
  fireEvent.click(screen.getByRole('button', { name: 'AMAT' }));

  expect((await savedOverride()).values.symbol).toBe('AMAT');
});

it('keeps a value a template field has no option for as a custom value', async () => {
  const unlisted = '6tgCsPZqZi4rcQWLLgoMHE1XAnRqA7mYYRByGUYxyFwB';
  vi.mocked(fetchDynamicRefOptions).mockResolvedValue([
    { value: 'AMAT', address: 'AvPTRe4XjC1xdVhwzUiVwDDfqrqm6eVaKMAnS39raEjW' },
  ]);
  await openEditor(marketTemplate(marketTemplates[0]), { symbol: 'AMAT', target_ticks: '1' }, { pubkey: 'saved-map' });
  const field = await screen.findByLabelText('symbol');
  await waitFor(() => expect(field).toHaveValue('AMAT'));

  fireEvent.change(field, { target: { value: unlisted } });
  expect(comboboxResults('symbol')).toEqual([`Custom · ${unlisted}`]);
  fireEvent.click(screen.getByRole('button', { name: `Custom · ${unlisted}` }));

  expect((await savedOverride()).values.symbol).toBe(unlisted);
});

it('ignores an older account response that resolves after a newer selection', async () => {
  const other = { ...collateralTemplate, id: 'other-collateral', name: 'Other collateral', address: { pubkey: 'b' } };
  const pending: Array<{ account: string; resolve: (collateral: number) => void }> = [];
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (url.endsWith('/templates')) return Promise.resolve({ ok: true, json: async () => [collateralTemplate, other] });
    if (url !== 'http://rpc') return Promise.resolve({ ok: true, json: async () => ({}) });
    return new Promise((resolve) => {
      pending.push({
        account: JSON.parse(`${init?.body}`).params[0],
        resolve: (collateral) =>
          resolve({
            ok: true,
            json: async () => ({
              result: { value: { data: { parsed: { traderState: { quoteLotCollateral: collateral } } } } },
            }),
          }),
      });
    });
  });
  renderEditor(stepAction(collateralTemplate));
  fireEvent.click(await screen.findByTitle(`Phoenix Eternal: ${collateralTemplate.name}`));
  fireEvent.click(await screen.findByText(collateralTemplate.name));
  await waitFor(() => expect(pending).toHaveLength(1));
  pending[0].resolve(1);

  fireEvent.click(await screen.findByRole('heading', { name: 'Other collateral' }));
  await waitFor(() => expect(pending).toHaveLength(2));
  fireEvent.click(screen.getByRole('heading', { name: collateralTemplate.name }));
  await waitFor(() => expect(pending).toHaveLength(3));
  expect(pending.map(({ account }) => account)).toEqual(['trader', 'b', 'trader']);

  pending[2].resolve(3);
  const collateral = () => (screen.getByPlaceholderText('Enter quoteLotCollateral...') as HTMLInputElement).value;
  await waitFor(() => expect(collateral()).toBe('3'));
  pending[1].resolve(2);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(collateral()).toBe('3');
});

it('keeps the later of two saved overrides reopened before the first one loaded', async () => {
  // Only a template without an address reads the account each saved override was created for.
  const traderTemplate = { ...collateralTemplate, address: { pubkey: '' } };
  let releaseFirst = () => {};
  const firstLoaded = new Promise<void>((resolve) => (releaseFirst = resolve));
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (String(init?.body).includes('first-trader')) await firstLoaded;
    return {
      ok: true,
      json: async () => (url.endsWith('/templates') ? [traderTemplate] : { result: { value: null } }),
    };
  });
  const saved = (pubkey: string, collateral: string) =>
    stepAction(traderTemplate, { pubkey }, { 'traderState.quoteLotCollateral': collateral });
  renderEditor(saved('first-trader', '1'), saved('second-trader', '2'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  const savedAction = async (index: number) => (await screen.findAllByText(collateralTemplate.name))[index];
  // The first click selects the slot, the next ones reopen a saved override.
  fireEvent.click(await savedAction(0));
  fireEvent.click(await savedAction(0));
  await waitFor(() => expect(String(fetchMock.mock.calls.at(-1)?.[1]?.body)).toContain('first-trader'));
  fireEvent.click(await savedAction(1));
  const input = await screen.findByPlaceholderText('Enter quoteLotCollateral...');
  await waitFor(() => expect(input).toHaveValue(2));

  releaseFirst();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.getByPlaceholderText('Enter quoteLotCollateral...')).toHaveValue(2);
});

const TRADER = 'HB66UQf7Bv82q9VPhg9Hz6RcDaTMY1yJm8KVDA8VG7Gp';
const OTHER_TRADER = '6tgCsPZqZi4rcQWLLgoMHE1XAnRqA7mYYRByGUYxyFwB';
const FOREIGN_ACCOUNT = 'So11111111111111111111111111111111111111112';
const MISSING_ACCOUNT = 'AvPTRe4XjC1xdVhwzUiVwDDfqrqm6eVaKMAnS39raEjW';
const PHOENIX_PROGRAM = 'EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih';
const typedAccountTemplate = {
  ...collateralTemplate,
  id: 'typed-collateral',
  name: 'Typed collateral',
  address: { pubkey: '' },
};
const ownedTypedAccountTemplate = {
  ...typedAccountTemplate,
  id: 'owned-typed-collateral',
  name: 'Owned collateral',
  idl: { ...collateralTemplate.idl, address: PHOENIX_PROGRAM },
};
// A new object per read, since the editor writes edits into the account it read
const traderAccount = (pubkey: string) =>
  ({
    [TRADER]: { owner: PHOENIX_PROGRAM, data: { parsed: { traderState: { quoteLotCollateral: 42 } } } },
    [OTHER_TRADER]: { owner: PHOENIX_PROGRAM, data: ['', 'base64'] },
    [FOREIGN_ACCOUNT]: { owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', data: ['', 'base64'] },
  })[pubkey] ?? null;
const collateral = () => screen.getByPlaceholderText('Enter quoteLotCollateral...');
const readAccounts = () => rpcParams().map(([pubkey]) => pubkey);

const mockTraderAccount = (...templates: any[]) =>
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const pubkey = url === 'http://rpc' ? JSON.parse(`${init?.body}`).params[0] : undefined;
    const value = traderAccount(pubkey);
    return { ok: true, json: async () => (url.endsWith('/templates') ? templates : { result: { value } }) };
  });

const pickTypedAccountTemplate = async (template: any = typedAccountTemplate) => {
  mockTraderAccount(collateralTemplate, template);
  renderEditor(stepAction(collateralTemplate));
  fireEvent.click(await screen.findByTitle(`Phoenix Eternal: ${collateralTemplate.name}`));
  fireEvent.click(await screen.findByText('Phoenix Eternal', { selector: 'span' }));
  await screen.findByPlaceholderText('Enter quoteLotCollateral...');
  expect(screen.queryByLabelText('Account')).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('heading', { name: template.name }));
  return screen.findByLabelText('Account');
};

const pasted = (pubkey: string) => `Custom · ${pubkey}`;
const saveButton = () => screen.getByRole('button', { name: 'Add to Selected Slot' });

const chooseAccount = (pubkey: string) => {
  fireEvent.change(screen.getByLabelText('Account'), { target: { value: pubkey } });
  fireEvent.click(screen.getByRole('button', { name: pasted(pubkey.trim()) }));
};

it('adds an override of a template without an address on the account pasted for it', async () => {
  const account = await pickTypedAccountTemplate();
  expect(account).toHaveValue('');
  expect(saveButton()).toBeDisabled();
  expect(readAccounts()).toEqual(['trader']);

  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.change(account, { target: { value: ` ${TRADER} ` } });
  expect(comboboxResults('Account')).toEqual([pasted(TRADER)]);
  expect(readAccounts()).toEqual(['trader']);
  fireEvent.click(screen.getByRole('button', { name: pasted(TRADER) }));
  await waitFor(() => expect(collateral()).toHaveValue(42));
  expect(screen.getByLabelText('Account')).toHaveValue(pasted(TRADER));
  fireEvent.change(collateral(), { target: { value: '7' } });

  const saved = await savedOverride('Add to Selected Slot');
  expect(saved).toMatchObject({
    templateId: typedAccountTemplate.id,
    account: { pubkey: TRADER },
    values: { 'traderState.quoteLotCollateral': 7 },
  });
  // The switch set before the account was pasted survives the read of the account.
  expect(saved.fetchBeforeUse).toBeTruthy();
  expect(readAccounts()).toEqual(['trader', TRADER]);
});

it('offers no account for text that is not an address, and keeps the override from being saved', async () => {
  const account = await pickTypedAccountTemplate();

  fireEvent.change(account, { target: { value: `${TRADER}.` } });
  expect(comboboxResults('Account')).toEqual([]);
  expect(saveButton()).toBeDisabled();
  expect(readAccounts()).toEqual(['trader']);
});

it('shows and reads the saved account of a reopened override, and clears the fields for an account with no data', async () => {
  mockTraderAccount(typedAccountTemplate);
  renderEditor(stepAction(typedAccountTemplate, { pubkey: TRADER }, { 'traderState.quoteLotCollateral': 5 }));
  fireEvent.click(await screen.findByTitle(`Phoenix Eternal: ${typedAccountTemplate.name}`));
  fireEvent.click(await screen.findByText(typedAccountTemplate.name));

  expect(await screen.findByLabelText('Account')).toHaveValue(pasted(TRADER));
  await waitFor(() => expect(collateral()).toHaveValue(5));

  chooseAccount(OTHER_TRADER);
  await waitFor(() => expect(collateral()).toHaveValue(null));
  expect((await savedOverride()).account).toEqual({ pubkey: OTHER_TRADER });
  expect(readAccounts()).toEqual([TRADER, OTHER_TRADER]);
});

it('keeps the edits of a pasted account that is picked again', async () => {
  await pickTypedAccountTemplate();
  chooseAccount(TRADER);
  await waitFor(() => expect(collateral()).toHaveValue(42));
  fireEvent.change(collateral(), { target: { value: '7' } });

  chooseAccount(TRADER);
  await new Promise((resolve) => setTimeout(resolve, 50));

  expect(collateral()).toHaveValue(7);
  expect(readAccounts()).toEqual(['trader', TRADER]);
  expect((await savedOverride('Add to Selected Slot')).values).toEqual({ 'traderState.quoteLotCollateral': 7 });
});

it('keeps an override off a pasted account that does not exist or that another program owns', async () => {
  await pickTypedAccountTemplate(ownedTypedAccountTemplate);

  chooseAccount(MISSING_ACCOUNT);
  expect(await screen.findByText('No account at this address.')).toBeInTheDocument();
  expect(saveButton()).toBeDisabled();

  chooseAccount(FOREIGN_ACCOUNT);
  expect(await screen.findByText('Not a Phoenix Eternal account.')).toBeInTheDocument();
  expect(saveButton()).toBeDisabled();

  chooseAccount(TRADER);
  await waitFor(() => expect(collateral()).toHaveValue(42));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(saveButton()).toBeEnabled();
});

const UNREADABLE = 'Could not read this account. Pick it again to retry.';

it('keeps an override off a pasted account the RPC could not read, until a read of it works', async () => {
  await pickTypedAccountTemplate(ownedTypedAccountTemplate);
  const reply = fetchMock.getMockImplementation()!;
  let failedReads = 0;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const pubkey = url === 'http://rpc' ? JSON.parse(`${init?.body}`).params[0] : undefined;
    if (pubkey === TRADER && failedReads < 2) {
      failedReads += 1;
      if (failedReads === 1)
        return { ok: true, json: async () => ({ error: { code: -32000, message: 'rate limited' } }) };
      throw new Error('network down');
    }
    return reply(url, init);
  });

  chooseAccount(TRADER);
  expect(await screen.findByText(UNREADABLE)).toBeInTheDocument();
  expect(saveButton()).toBeDisabled();

  chooseAccount(TRADER);
  await waitFor(() => expect(failedReads).toBe(2));
  expect(await screen.findByText(UNREADABLE)).toBeInTheDocument();
  expect(saveButton()).toBeDisabled();

  chooseAccount(TRADER);
  await waitFor(() => expect(collateral()).toHaveValue(42));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(saveButton()).toBeEnabled();
});

it('keeps the saved edits of a reopened override when the read of its account is retried', async () => {
  mockTraderAccount(typedAccountTemplate);
  const reply = fetchMock.getMockImplementation()!;
  let failed = false;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const pubkey = url === 'http://rpc' ? JSON.parse(`${init?.body}`).params[0] : undefined;
    if (pubkey === TRADER && !failed) {
      failed = true;
      throw new Error('network down');
    }
    return reply(url, init);
  });
  const values = { 'traderState.quoteLotCollateral': 5 };
  const saved = {
    ...stepAction(typedAccountTemplate, { pubkey: TRADER }, values),
    modifiedFields: Object.keys(values),
  };
  renderEditor(saved);
  fireEvent.click(await screen.findByTitle(`Phoenix Eternal: ${typedAccountTemplate.name}`));
  fireEvent.click(await screen.findByText(typedAccountTemplate.name));

  expect(await screen.findByText(UNREADABLE)).toBeInTheDocument();
  expect(collateral()).toHaveValue(5);

  chooseAccount(TRADER);
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  expect(collateral()).toHaveValue(5);
  expect((await savedOverride()).values).toEqual(values);
});

it('keeps a "Fetch before use" choice made while the pasted account is read', async () => {
  await pickTypedAccountTemplate();
  const reply = fetchMock.getMockImplementation()!;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const pubkey = url === 'http://rpc' ? JSON.parse(`${init?.body}`).params[0] : undefined;
    if (pubkey === TRADER) await held;
    return reply(url, init);
  });

  chooseAccount(TRADER);
  fireEvent.click(screen.getByRole('checkbox'));
  release();
  await waitFor(() => expect(collateral()).toHaveValue(42));
  expect((await savedOverride('Add to Selected Slot')).fetchBeforeUse).toBeTruthy();
});

it('checks that a pasted account of a template without an IDL exists, without decoding it', async () => {
  await pickTypedAccountTemplate({
    ...typedAccountTemplate,
    id: 'raw-collateral',
    name: 'Raw collateral',
    idl: null,
    rawLayout: true,
    properties: [{ path: 'collateral', offset: 0, encoding: 'u64' }],
  });

  chooseAccount(MISSING_ACCOUNT);
  expect(await screen.findByText('No account at this address.')).toBeInTheDocument();
  expect(saveButton()).toBeDisabled();

  chooseAccount(TRADER);
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  expect(saveButton()).toBeEnabled();
  expect(rpcParams().at(-1)).toEqual([
    TRADER,
    { commitment: 'confirmed', encoding: 'base64', dataSlice: { offset: 0, length: 0 } },
  ]);
});

it('steps forward to the slot after the processed one, which surfnet reads ahead of the finalized default', async () => {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    if (body.method === 'getEpochInfo') {
      const absoluteSlot = body.params?.[0]?.commitment === 'processed' ? 663 : 632;
      return { ok: true, json: async () => ({ result: { absoluteSlot } }) };
    }
    return {
      ok: true,
      json: async () => (url.endsWith('/templates') ? [collateralTemplate] : { result: { value: null } }),
    };
  });
  render(
    <ScenarioEditor
      scenarioId="editor-test"
      initialSteps={[0, 1].map((height) => ({
        id: `slot-${height}`,
        name: `Slot ${height}`,
        type: 'slot',
        actions: [stepAction(collateralTemplate)],
      }))}
    />
  );
  fireEvent.click(await screen.findByText(PAUSED_PLAY));
  fireEvent.click(await screen.findByTitle('Step forward'));

  await waitFor(() => {
    const travel = fetchMock.mock.calls
      .map(([, init]) => (typeof init?.body === 'string' ? JSON.parse(init.body) : {}))
      .find((body) => body.method === 'surfnet_timeTravel');
    expect(travel?.params).toEqual([{ absoluteSlot: 664 }]);
  });
});

it('fills the oracle input of a GoonFi vault override from the featured market and saves it', async () => {
  const template = {
    id: 'goonfi-vault-balance',
    name: 'GoonFi vault balance',
    protocol: 'GoonFi',
    description: 'Limit a payout vault',
    rawLayout: true,
    address: { pubkey: '' },
    properties: [
      { path: 'amount', offset: 64, encoding: 'u64' },
      { path: 'oracle', type: 'input', value_type: 'pubkey' },
    ],
  };
  const [sol] = GOONFI_FEATURED_MARKETS;
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => (url.endsWith('/templates') ? [template] : { result: { value: null } }),
  }));
  renderEditor({ ...stepAction(template, { pubkey: '' }), protocolId: 'goonfi', protocol: 'GoonFi' });
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  fireEvent.click(await screen.findByTitle(`GoonFi: ${template.name}`));
  fireEvent.click(await screen.findByText(template.name));

  fireEvent.click(
    within(await screen.findByLabelText('GoonFi vault results')).getByRole('button', {
      name: /^SOL \/ USDC \(USDC vault\)/,
    })
  );
  await waitFor(() => expect(screen.getByPlaceholderText('Enter oracle...')).toHaveValue(sol.oracle));

  const override = await savedOverride();
  expect(override.account).toEqual({ pubkey: sol.quoteVault });
  expect(override.values).toEqual({ oracle: sol.oracle });
});

it('fills the market input of a HumidiFi vault override from the featured market and saves it', async () => {
  const [sol] = HUMIDIFI_FEATURED_MARKETS;
  const template = {
    id: 'humidifi-vault-balance',
    name: 'Override Vault Balance',
    protocol: 'HumidiFi',
    description: 'Change one HumidiFi vault',
    rawLayout: true,
    address: { pubkey: '' },
    properties: [
      { path: 'amount', offset: 64, encoding: 'u64' },
      { path: 'market', type: 'input', value_type: 'pubkey' },
    ],
  };
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => (url.endsWith('/templates') ? [template] : { result: { value: null } }),
  }));
  render(
    <ScenarioEditor
      scenarioId="humidifi-market-test"
      initialSteps={[
        {
          id: 'slot',
          name: 'Slot',
          type: 'slot',
          actions: [
            {
              protocolId: 'humidifi',
              actionId: template.id,
              protocol: 'HumidiFi',
              action: template.name,
              account: { pubkey: '' },
              overrides: {},
            },
          ],
        },
      ]}
    />
  );
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  fireEvent.click(await screen.findByTitle(`HumidiFi: ${template.name}`));
  fireEvent.click(await screen.findByText(template.name));
  const vault = { name: `${sol.label} (${sol.quoteSymbol} vault)` };
  await screen.findByRole('button', vault);

  fireEvent.click(screen.getByRole('button', vault));
  await waitFor(() => expect(screen.getByPlaceholderText('Enter market...')).toHaveValue(sol.market));

  fireEvent.click(screen.getByRole('button', { name: 'Update Action' }));
  const patch = await waitFor(() => {
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(call).toBeDefined();
    return call!;
  });
  const override = JSON.parse(patch[1].body).overrides[0];
  expect(override.account).toEqual({ pubkey: sol.quoteVault });
  expect(override.values).toEqual({ market: sol.market });
});

it('keeps a saved SolFi account and its values without loading the account', async () => {
  const oracle = '2ny7eGyZCoeEVTkNLf5HcnJFBKkyA4p4gcrtb3b8y8ou';
  const template = {
    id: 'solfi-price',
    name: 'SolFi price',
    protocol: 'SolFi',
    description: 'Reprice the oracle',
    rawLayout: true,
    address: { pubkey: '' },
    properties: [{ path: 'price_coefficient', offset: 0, encoding: 'u64' }],
  };
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => (url.endsWith('/templates') ? [template] : {}),
  }));
  render(
    <ScenarioEditor
      scenarioId="solfi-restore-test"
      initialSteps={[
        {
          id: 'slot',
          name: 'Slot',
          type: 'slot',
          actions: [
            {
              protocolId: 'solfi',
              actionId: template.id,
              protocol: 'SolFi',
              action: template.name,
              account: { pubkey: oracle },
              overrides: { price_coefficient: '500' },
            },
          ],
        },
      ]}
    />
  );
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  fireEvent.click(await screen.findByTitle(`SolFi: ${template.name}`));
  fireEvent.click(await screen.findByText(template.name));

  const coefficient = await screen.findByPlaceholderText('Enter price_coefficient...');
  await waitFor(() => expect(coefficient).toHaveValue(500));
  expect(rpcParams()).toEqual([]);

  fireEvent.change(coefficient, { target: { value: '600' } });
  const override = await savedOverride();
  expect(override.account).toEqual({ pubkey: oracle });
  expect(override.values.price_coefficient).toBe(600);
});

it('fills the oracle input of a SolFi vault override from the featured market and saves it', async () => {
  const template = {
    id: 'solfi-vault-balance',
    name: 'SolFi vault balance',
    protocol: 'SolFi',
    description: 'Limit a payout vault',
    rawLayout: true,
    address: { pubkey: '' },
    properties: [
      { path: 'amount', offset: 64, encoding: 'u64' },
      { path: 'oracle', type: 'input', value_type: 'pubkey' },
    ],
  };
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => (url.endsWith('/templates') ? [template] : { result: { value: null } }),
  }));
  render(
    <ScenarioEditor
      scenarioId="solfi-oracle-test"
      initialSteps={[
        {
          id: 'slot',
          name: 'Slot',
          type: 'slot',
          actions: [
            {
              protocolId: 'solfi',
              actionId: template.id,
              protocol: 'SolFi',
              action: template.name,
              account: { pubkey: '' },
              overrides: {},
            },
          ],
        },
      ]}
    />
  );
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  fireEvent.click(await screen.findByTitle(`SolFi: ${template.name}`));
  fireEvent.click(await screen.findByText(template.name));

  fireEvent.click(
    within(await screen.findByLabelText('SolFi vault results')).getByRole('button', {
      name: /^SOL \/ USDC \(USDC vault\)/,
    })
  );
  const oracle = '2ny7eGyZCoeEVTkNLf5HcnJFBKkyA4p4gcrtb3b8y8ou';
  await waitFor(() => expect(screen.getByPlaceholderText('Enter oracle...')).toHaveValue(oracle));

  const override = await savedOverride();
  expect(override.account).toEqual({ pubkey: 'GhFfLFSprPpfoRaWakPMmJTMJBHuz6C694jYwxy2dAic' });
  expect(override.values).toEqual({ oracle });
});

it('keeps a saved BisonFi market and its values without loading the pool', async () => {
  const account = { pubkey: '8FnX3xo2yYw3EUE6w3nQA4GfXGS9wpK6oj3veJpbFzLo' };
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => (url.endsWith('/templates') ? [bisonFiTemplate] : {}),
  }));
  render(
    <ScenarioEditor
      scenarioId="bisonfi-test"
      initialSteps={[
        {
          id: 'slot',
          name: 'Slot',
          type: 'slot',
          actions: [
            {
              protocolId: 'bisonfi',
              actionId: bisonFiTemplate.id,
              protocol: 'BisonFi',
              action: bisonFiTemplate.name,
              account,
              overrides: { base_reserve: '3' },
            },
          ],
        },
      ]}
    />
  );
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  fireEvent.click(await screen.findByTitle(`BisonFi: ${bisonFiTemplate.name}`));
  fireEvent.click(await screen.findByText(bisonFiTemplate.name));

  const reserve = await screen.findByPlaceholderText('Enter base_reserve...');
  await waitFor(() => expect(reserve).toHaveValue(3));
  expect(fetchMock.mock.calls.some(([url]) => url === 'http://rpc')).toBe(false);

  fireEvent.change(reserve, { target: { value: '5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Update Action' }));
  await waitFor(() => {
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(patch).toBeDefined();
    const override = JSON.parse(patch![1].body).overrides[0];
    expect(override.account).toEqual(account);
    expect(override.values.base_reserve).toBe(5);
  });
});

it('sends a typed u128 past u64 as a decimal string, the only form the backend reads exactly', async () => {
  const template = {
    id: 'raw-u128-field',
    name: 'Override Wide Value',
    protocol: 'Phoenix Eternal',
    description: 'Set a 128-bit field',
    address: { pubkey: '' },
    rawLayout: true,
    properties: [{ path: 'wide_value', offset: 0, encoding: 'u128' }],
  };
  await loadEditor(template, {}, { pubkey: 'account' });
  fetchMock.mockImplementation(async () => ({
    ok: true,
    json: async () => ({ result: { value: { data: ['', 'base64'] } } }),
  }));
  fireEvent.click(await screen.findByTitle(`Phoenix Eternal: ${template.name}`));
  fireEvent.click(await screen.findByText(template.name));
  fireEvent.change(await screen.findByPlaceholderText('Enter wide_value...'), {
    target: { value: '15474250491067253436239052800' },
  });

  expect((await savedOverride()).values).toEqual({ wide_value: '15474250491067253436239052800' });
});

const rpcCalls = () =>
  fetchMock.mock.calls.filter(([url]) => url === 'http://rpc').map(([, init]) => JSON.parse(init.body));
const rpcMethods = () => rpcCalls().map((call) => call.method);
const registrations = () => rpcCalls().filter((call) => call.method === 'surfnet_registerScenario');

const clockSensitiveTemplate = { ...collateralTemplate, tags: ['clock-sensitive'] };

const column = (id: string) => ({
  id,
  name: 'Slot',
  type: 'slot' as const,
  actions: [
    {
      protocolId: 'phoenix-eternal',
      actionId: collateralTemplate.id,
      protocol: 'Phoenix Eternal',
      action: collateralTemplate.name,
      account: collateralTemplate.address,
      overrides: { 'traderState.quoteLotCollateral': id },
    },
  ],
});

// A step marks its column as executing 100 ms later, which must not land after the test environment is gone
const stepSettled = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 150)));

const renderColumns = (template: any, ids: string[]) => {
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => (url.endsWith('/templates') ? [template] : { result: { absoluteSlot: 500 } }),
  }));
  render(<ScenarioEditor scenarioId="columns" initialSteps={ids.map(column)} />);
};

it('plays with a paused clock: pauses it, registers the whole plan once, and lands one column per step', async () => {
  renderColumns(clockSensitiveTemplate, ['1', '2']);

  fireEvent.click(await screen.findByText(PAUSED_PLAY));
  await waitFor(() =>
    expect(rpcMethods()).toEqual([
      'surfnet_pauseClock',
      'surfnet_registerScenario',
      'getEpochInfo',
      'surfnet_timeTravel',
    ])
  );
  const [, plan] = rpcCalls();
  expect(plan.params[0].name).toBe('Scenario');
  expect(plan.params[0].overrides.map((override: any) => [override.scenarioRelativeSlot, override.values])).toEqual([
    [0, { 'traderState.quoteLotCollateral': '1' }],
    [1, { 'traderState.quoteLotCollateral': '2' }],
  ]);

  fireEvent.click(await screen.findByTitle('Step forward'));
  await waitFor(() => expect(rpcMethods().slice(4)).toEqual(['getEpochInfo', 'surfnet_timeTravel']));
  expect(rpcCalls().at(-1).params).toEqual([{ absoluteSlot: 501 }]);
  expect(registrations()).toHaveLength(1);
  expect(await screen.findByTitle('Complete - back to read mode')).toBeInTheDocument();
  await stepSettled();
});

it('resumes the clock and stays in read mode when the plan is rejected', async () => {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = url === 'http://rpc' ? JSON.parse(`${init?.body}`).method : undefined;
    const rejected = { error: { code: -32602, message: 'base slot 500 plus relative slot 1 overflows' } };
    return {
      ok: true,
      json: async () =>
        url.endsWith('/templates')
          ? [clockSensitiveTemplate]
          : method === 'surfnet_registerScenario'
            ? rejected
            : { result: { absoluteSlot: 500 } },
    };
  });
  render(<ScenarioEditor scenarioId="rejected" initialSteps={[column('1')]} />);

  fireEvent.click(await screen.findByText(PAUSED_PLAY));
  await waitFor(() =>
    expect(rpcMethods()).toEqual(['surfnet_pauseClock', 'surfnet_registerScenario', 'surfnet_resumeClock'])
  );
  expect(screen.getByTitle('Play scenario')).toBeInTheDocument();
});

it('retries a step whose time travel failed', async () => {
  let failNextTimeTravel = false;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = url === 'http://rpc' ? JSON.parse(`${init?.body}`).method : undefined;
    if (method === 'surfnet_timeTravel' && failNextTimeTravel) {
      failNextTimeTravel = false;
      return { ok: true, json: async () => ({ error: { code: -32603, message: 'Failed to confirm clock update' } }) };
    }
    return {
      ok: true,
      json: async () => (url.endsWith('/templates') ? [clockSensitiveTemplate] : { result: { absoluteSlot: 500 } }),
    };
  });
  render(<ScenarioEditor scenarioId="retry" initialSteps={[column('1'), column('2')]} />);
  fireEvent.click(await screen.findByText(PAUSED_PLAY));
  await waitFor(() => expect(rpcCalls()).toHaveLength(4));

  failNextTimeTravel = true;
  fireEvent.click(await screen.findByTitle('Step forward'));
  await waitFor(() => expect(rpcCalls()).toHaveLength(6));
  expect(await screen.findByTitle('Step forward')).toBeInTheDocument();

  fireEvent.click(screen.getByTitle('Step forward'));
  await waitFor(() => expect(rpcCalls()).toHaveLength(8));
  expect(rpcMethods().slice(4)).toEqual(['getEpochInfo', 'surfnet_timeTravel', 'getEpochInfo', 'surfnet_timeTravel']);
  expect(registrations()).toHaveLength(1);
  await stepSettled();
});

it('plays with the running clock: resumes the clock, registers the whole plan once and offers no step', async () => {
  renderColumns(collateralTemplate, ['1', '2', '3']);

  fireEvent.click(await screen.findByText(RUNNING_PLAY));
  await waitFor(() => expect(rpcMethods()).toEqual(['surfnet_resumeClock', 'surfnet_registerScenario']));
  expect(registrations()[0].params[0].overrides.map((override: any) => override.scenarioRelativeSlot)).toEqual([
    0, 1, 2,
  ]);
  expect(await screen.findByTitle('Complete - back to read mode')).toBeInTheDocument();
  expect(screen.queryByTitle('Step forward')).not.toBeInTheDocument();

  fireEvent.click(screen.getByTitle('Complete - back to read mode'));
  expect(await screen.findByTitle('Play scenario')).toBeInTheDocument();
  expect(rpcMethods()).toEqual(['surfnet_resumeClock', 'surfnet_registerScenario']);
});

it('registers keepAlive only as [], never as a boolean or a non-empty array', async () => {
  const keepAlives = [undefined, [], [{ template: 'fresh' }], true as unknown as unknown[]];
  const steps = keepAlives.map((keepAlive, index) => {
    const step = column(`${index}`);
    return { ...step, actions: [{ ...step.actions[0], keepAlive }] };
  });
  fetchMock.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () => (url.endsWith('/templates') ? [collateralTemplate] : { result: { absoluteSlot: 500 } }),
  }));
  render(<ScenarioEditor scenarioId="keep-alive-play" initialSteps={steps} />);

  fireEvent.click(await screen.findByText(RUNNING_PLAY));
  await waitFor(() => expect(registrations()).toHaveLength(1));
  const { overrides } = registrations()[0].params[0];
  expect(overrides.map((override: any) => 'keepAlive' in override)).toEqual([false, true, false, false]);
  expect(overrides[1].keepAlive).toEqual([]);
});

it('does not register a running Play when the clock cannot be resumed', async () => {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => ({
    ok: !(url === 'http://rpc' && JSON.parse(`${init?.body}`).method === 'surfnet_resumeClock'),
    json: async () => (url.endsWith('/templates') ? [collateralTemplate] : { result: { absoluteSlot: 500 } }),
  }));
  render(<ScenarioEditor scenarioId="resume-fails" initialSteps={[column('1')]} />);

  fireEvent.click(await screen.findByText(RUNNING_PLAY));
  expect(await screen.findByTitle('Play scenario')).toBeInTheDocument();
  expect(rpcMethods()).toEqual(['surfnet_resumeClock']);
});

it('resumes the clock when a paused playback is stopped', async () => {
  renderColumns(clockSensitiveTemplate, ['1', '2']);
  fireEvent.click(await screen.findByText(PAUSED_PLAY));
  fireEvent.click(await screen.findByTitle('Stop scenario'));
  await waitFor(() => expect(rpcMethods().at(-1)).toBe('surfnet_resumeClock'));
});

it('resumes the clock when a paused Play cannot move it to the next slot, and registers the plan again on the next Play', async () => {
  let failTimeTravel = true;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = url === 'http://rpc' ? JSON.parse(`${init?.body}`).method : undefined;
    if (method === 'surfnet_timeTravel' && failTimeTravel) {
      return { ok: true, json: async () => ({ error: { code: -32603, message: 'Failed to confirm clock update' } }) };
    }
    return {
      ok: true,
      json: async () => (url.endsWith('/templates') ? [collateralTemplate] : { result: { absoluteSlot: 500 } }),
    };
  });
  render(<ScenarioEditor scenarioId="advance-fails" initialSteps={[column('1')]} />);

  fireEvent.click(await screen.findByText(PAUSED_PLAY));
  await waitFor(() =>
    expect(rpcMethods()).toEqual([
      'surfnet_pauseClock',
      'surfnet_registerScenario',
      'getEpochInfo',
      'surfnet_timeTravel',
      'surfnet_resumeClock',
    ])
  );
  expect(screen.getByTitle('Play scenario')).toBeInTheDocument();

  failTimeTravel = false;
  fireEvent.click(screen.getByText(PAUSED_PLAY));
  await waitFor(() =>
    expect(rpcMethods().slice(5)).toEqual([
      'surfnet_pauseClock',
      'surfnet_registerScenario',
      'getEpochInfo',
      'surfnet_timeTravel',
    ])
  );
});

it('ignores a second Play while the first one is still registering', async () => {
  let finishRegistering!: () => void;
  const registering = new Promise<void>((resolve) => {
    finishRegistering = () => resolve();
  });
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === 'http://rpc' && JSON.parse(`${init?.body}`).method === 'surfnet_registerScenario') {
      await registering;
    }
    return {
      ok: true,
      json: async () => (url.endsWith('/templates') ? [collateralTemplate] : { result: { absoluteSlot: 500 } }),
    };
  });
  render(<ScenarioEditor scenarioId="double-play" initialSteps={[column('1')]} />);

  fireEvent.click(await screen.findByText(PAUSED_PLAY));
  expect(await screen.findByTitle('Preparing scenario…')).toBeDisabled();
  fireEvent.click(screen.getByText(RUNNING_PLAY));
  finishRegistering();

  await waitFor(() =>
    expect(rpcMethods()).toEqual([
      'surfnet_pauseClock',
      'surfnet_registerScenario',
      'getEpochInfo',
      'surfnet_timeTravel',
    ])
  );
});

it('offers both clocks without a warning when no used template is clock-sensitive', async () => {
  await loadEditor();
  expect(await screen.findByText(PAUSED_PLAY)).toBeInTheDocument();
  expect(screen.getByText(RUNNING_PLAY)).toBeInTheDocument();
  expect(screen.queryByText(/Time-sensitive scenario/)).not.toBeInTheDocument();
});

it('offers both clocks and warns on the paused one when a used template is clock-sensitive', async () => {
  await loadEditor(clockSensitiveTemplate);
  expect(await screen.findByText(PAUSED_PLAY)).toBeInTheDocument();
  expect(screen.getByText(RUNNING_PLAY)).toBeInTheDocument();
  expect(screen.getByText(PAUSED_CLOCK_WARNING_TEXT)).toBeInTheDocument();
});

it('ignores a second Step and keeps Stop disabled while the first one is still moving the clock', async () => {
  let finishTimeTravel!: () => void;
  let holdTimeTravel = false;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const method = url === 'http://rpc' ? JSON.parse(`${init?.body}`).method : undefined;
    if (method === 'surfnet_timeTravel' && holdTimeTravel) {
      await new Promise<void>((resolve) => {
        finishTimeTravel = resolve;
      });
    }
    return {
      ok: true,
      json: async () => (url.endsWith('/templates') ? [collateralTemplate] : { result: { absoluteSlot: 500 } }),
    };
  });
  render(
    <ScenarioEditor
      scenarioId="double-step"
      initialSteps={[1, 2, 3].map((height) => ({
        id: `${height}`,
        name: 'Slot',
        type: 'slot',
        actions: [stepAction(collateralTemplate)],
      }))}
    />
  );
  fireEvent.click(await screen.findByText(PAUSED_PLAY));
  await waitFor(() => expect(rpcCalls()).toHaveLength(4));

  const step = await screen.findByTitle('Step forward');
  holdTimeTravel = true;
  // Both clicks land before React renders again, so only a guard outside state can stop the second
  act(() => {
    step.click();
    step.click();
  });
  expect(screen.getByTitle('Stop scenario')).toBeDisabled();
  await waitFor(() => expect(rpcCalls()).toHaveLength(6));
  holdTimeTravel = false;
  finishTimeTravel();
  await waitFor(() => expect(screen.getByTitle('Stop scenario')).toBeEnabled());
  expect(rpcCalls()).toHaveLength(6);

  fireEvent.click(await screen.findByTitle('Step forward'));
  await waitFor(() => expect(rpcCalls()).toHaveLength(8));
  expect(rpcMethods().slice(4)).toEqual(['getEpochInfo', 'surfnet_timeTravel', 'getEpochInfo', 'surfnet_timeTravel']);
  expect(registrations()).toHaveLength(1);
  await stepSettled();
});
