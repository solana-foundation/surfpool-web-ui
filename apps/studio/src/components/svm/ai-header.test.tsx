import { getApiKey, streamAIResponse } from '@/lib/ai-client';
import { renderWithConfig } from '@/test-utils';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import AIHeader from './ai-header';

// Polyfill ResizeObserver for headless UI
beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as any;
});

// Mock next/navigation
vi.mock('next/navigation', () => ({
  useRouter: vi.fn().mockReturnValue({
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

// Mock ai-client to avoid actual API calls and localStorage access
vi.mock('@/lib/ai-client', () => ({
  streamAIResponse: vi.fn(),
  getApiKey: vi.fn().mockReturnValue(null),
  setApiKey: vi.fn(),
  AI_PROVIDERS: [
    {
      id: 'ollama',
      name: 'Ollama',
      icon: '/assets/ollama.svg',
      requiresKey: false,
      models: [],
    },
    {
      id: 'groq',
      name: 'Groq',
      icon: '/assets/groq.svg',
      requiresKey: true,
      models: [{ id: 'groq-llama', name: 'Llama 3', description: 'Fast', provider: 'groq' }],
    },
  ],
  DEFAULT_MODEL_ID: 'groq-llama',
  getModelById: vi.fn().mockReturnValue({ id: 'groq-llama', name: 'Llama 3', description: 'Fast', provider: 'groq' }),
  getProviderById: vi.fn().mockReturnValue({ id: 'groq', name: 'Groq', icon: '/assets/groq.svg', requiresKey: true }),
  fetchOllamaStatus: vi.fn().mockResolvedValue({ available: false, models: [] }),
}));

// Mock @headlessui/react to avoid ResizeObserver and React version issues
vi.mock('@headlessui/react', () => ({
  Popover: ({ children, className }: any) => <div className={className}>{children}</div>,
  PopoverButton: ({ children, className, ...props }: any) => (
    <button className={className} {...props}>
      {children}
    </button>
  ),
  PopoverPanel: ({ children }: any) => null, // Panels are hidden by default
  CloseButton: ({ children, as: _as, ...props }: any) => <button {...props}>{children}</button>,
}));

// Mock @surfpool/ui Dialog and Switch to avoid headless UI internals (and its own React copy).
vi.mock('@surfpool/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@surfpool/ui')>();
  return {
    ...actual,
    Dialog: ({ children, open }: any) => (open ? <div data-testid="dialog">{children}</div> : null),
    DialogTitle: ({ children }: any) => <div>{children}</div>,
    DialogBody: ({ children }: any) => <div>{children}</div>,
    DialogActions: ({ children }: any) => <div>{children}</div>,
    Switch: ({ checked, disabled }: any) => <button role="switch" aria-checked={!!checked} disabled={disabled} />,
  };
});

describe('AIHeader', () => {
  beforeEach(() => {
    vi.mocked(getApiKey).mockReturnValue('test-api-key');
    vi.mocked(streamAIResponse).mockReset();
  });

  it('renders the prompt textarea', () => {
    renderWithConfig(<AIHeader />);
    expect(screen.getByPlaceholderText('Describe a scenario to simulate...')).toBeInTheDocument();
  });

  it('renders all example scenario buttons', () => {
    renderWithConfig(<AIHeader />);
    expect(screen.getByText('Market Crash')).toBeInTheDocument();
    expect(screen.getByText('DEX Arbitrage')).toBeInTheDocument();
    expect(screen.getByText('Liquidation Arbitrage')).toBeInTheDocument();
    expect(screen.getByText('Triangular Arbitrage')).toBeInTheDocument();
    expect(screen.getByText('Fresh Launch')).toBeInTheDocument();
    expect(screen.getByText('Pump Graduation')).toBeInTheDocument();
    expect(screen.getByText('PumpSwap Pool')).toBeInTheDocument();
    expect(screen.getByText('PumpSwap Price Shock')).toBeInTheDocument();
    expect(screen.getByText('SolFi Risk-Off')).toBeInTheDocument();
    expect(screen.getByText('Cross-Pair Arbitrage')).toBeInTheDocument();
    expect(screen.getByText('Phoenix Price Shock')).toBeInTheDocument();
    expect(screen.getByText('Chainlink Price Crash')).toBeInTheDocument();
    expect(screen.getByText('HumidiFi Price Shock')).toBeInTheDocument();
    expect(screen.getByText('PMM Arbitrage')).toBeInTheDocument();
  });

  it('renders example scenarios in a two-row scroller without a native scrollbar', () => {
    renderWithConfig(<AIHeader />);

    const scroller = screen.getByLabelText('Example scenarios');
    expect(scroller).toHaveClass('overflow-x-auto', '[scrollbar-width:none]', '[&::-webkit-scrollbar]:hidden');
    expect(screen.getAllByRole('group', { name: /Example scenarios row/ })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Scroll example scenarios left' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Scroll example scenarios right' })).toBeInTheDocument();
  });

  it('loads the specialized Pump graduation prompt', () => {
    renderWithConfig(<AIHeader />);

    fireEvent.click(screen.getByText('Pump Graduation'));

    expect((screen.getByPlaceholderText('Describe a scenario to simulate...') as HTMLTextAreaElement).value).toContain(
      'specialized Pump graduation tool'
    );
    expect((screen.getByPlaceholderText('Describe a scenario to simulate...') as HTMLTextAreaElement).value).toContain(
      '<PASTE_TOKEN_MINT_HERE>'
    );
  });

  it('loads an editable PumpSwap price shock prompt for a custom mint', () => {
    renderWithConfig(<AIHeader />);

    fireEvent.click(screen.getByText('PumpSwap Price Shock'));

    const prompt = (screen.getByPlaceholderText('Describe a scenario to simulate...') as HTMLTextAreaElement).value;
    expect(prompt).toContain('<PASTE_TOKEN_MINT_HERE>');
    expect(prompt).toContain('pump-amm-canonical-pool');
    expect(prompt).toContain('create_scenario');
    expect(prompt).toContain('do not build or execute a swap');
  });

  it('loads the deployed-program-verified SolFi PMM risk-off scenario', () => {
    renderWithConfig(<AIHeader />);

    fireEvent.click(screen.getByText('SolFi Risk-Off'));

    const prompt = (screen.getByPlaceholderText('Describe a scenario to simulate...') as HTMLTextAreaElement).value;
    expect(prompt).toContain('SOL crashes to $50');
    expect(prompt).toContain(
      'the PMM becomes cautious about accumulating more SOL without completely leaving the market'
    );
    expect(prompt).toContain('buy SOL at a 1% discount');
    expect(prompt).toContain('spend no more than 25 USDC');
    expect(prompt).toContain('continue selling SOL at its normal 0.1% spread');
    expect(prompt).toContain('To achieve this');
  });

  it('loads the BisonFi cross-pair arbitrage prompt', () => {
    renderWithConfig(<AIHeader />);

    fireEvent.click(screen.getByText('Cross-Pair Arbitrage'));

    const prompt = (screen.getByPlaceholderText('Describe a scenario to simulate...') as HTMLTextAreaElement).value;
    expect(prompt).toContain('BisonFi');
    expect(prompt).toContain('Orca Whirlpool');
    expect(prompt).toContain('SOL/USDT');
    expect(prompt).toContain('1.5%');
  });

  it('loads a Phoenix price shock prompt for a market the user pastes', () => {
    renderWithConfig(<AIHeader />);

    fireEvent.click(screen.getByText('Phoenix Price Shock'));

    const prompt = (screen.getByPlaceholderText('Describe a scenario to simulate...') as HTMLTextAreaElement).value;
    expect(prompt).toContain('<PASTE_MARKET_SYMBOL_OR_ADDRESS>');
    expect(prompt).toContain('10%');
  });

  it('sends the Chainlink chip to the model limited to Chainlink', async () => {
    vi.mocked(getApiKey).mockReturnValue('test-api-key');
    vi.mocked(streamAIResponse).mockImplementation(async function* () {
      yield { type: 'done' as const, content: null };
    });
    renderWithConfig(<AIHeader />);

    fireEvent.click(screen.getByText('Chainlink Price Crash'));
    fireEvent.keyDown(screen.getByPlaceholderText('Describe a scenario to simulate...'), { key: 'Enter' });

    await waitFor(() => expect(streamAIResponse).toHaveBeenCalled());
    const prompt = vi.mocked(streamAIResponse).mock.calls[0][1];
    expect(prompt).toContain('SOL / USD');
    expect(prompt).toContain('Use only these protocols: Chainlink.');
    // A chip states only the goal; template ids live in the backend's llm_context.
    expect(prompt).not.toContain('chainlink-data-feed');
  });

  it('renders the model selector button', () => {
    renderWithConfig(<AIHeader />);
    expect(screen.getByLabelText('Select AI model')).toBeInTheDocument();
  });

  it('does not refresh the scenarios page when generation finishes without creating a scenario', async () => {
    vi.mocked(streamAIResponse).mockImplementation(async function* () {
      yield { type: 'text' as const, content: 'I need more information.' };
      yield { type: 'done' as const, content: null };
    });
    const onRefresh = vi.fn();
    renderWithConfig(<AIHeader onRefresh={onRefresh} />);

    fireEvent.change(screen.getByPlaceholderText('Describe a scenario to simulate...'), {
      target: { value: 'Set the vault to 5 USDC' },
    });
    fireEvent.click(screen.getByLabelText('Generate scenario'));

    await waitFor(() => expect(screen.getByText(/I need more information/)).toBeInTheDocument());
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('refreshes only after create_scenario returns a created scenario URL', async () => {
    vi.mocked(streamAIResponse).mockImplementation(async function* () {
      yield {
        type: 'tool_result' as const,
        content: {
          name: 'get_override_template',
          result: { id: 'not-a-scenario' },
        },
      };
      yield {
        type: 'tool_result' as const,
        content: {
          name: 'create_scenario',
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  error: null,
                  url: 'http://127.0.0.1:18488/scenarios?id=five-usdc&tab=editor',
                }),
              },
            ],
          },
        },
      };
      yield { type: 'done' as const, content: null };
    });
    const onRefresh = vi.fn();
    renderWithConfig(<AIHeader onRefresh={onRefresh} />);

    fireEvent.change(screen.getByPlaceholderText('Describe a scenario to simulate...'), {
      target: { value: 'Set the vault to 5 USDC' },
    });
    fireEvent.click(screen.getByLabelText('Generate scenario'));

    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
  });

  it('refreshes after the Phoenix collateral tool creates a scenario', async () => {
    vi.mocked(streamAIResponse).mockImplementation(async function* () {
      yield {
        type: 'tool_result' as const,
        content: {
          name: 'create_phoenix_collateral_scenario',
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  error: null,
                  url: 'http://127.0.0.1:18488/scenarios?id=phoenix-collateral&tab=editor',
                }),
              },
            ],
          },
        },
      };
      yield { type: 'done' as const, content: null };
    });
    const onRefresh = vi.fn();
    renderWithConfig(<AIHeader onRefresh={onRefresh} />);

    fireEvent.change(screen.getByPlaceholderText('Describe a scenario to simulate...'), {
      target: { value: 'Create a Phoenix collateral scenario' },
    });
    fireEvent.click(screen.getByLabelText('Generate scenario'));

    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
  });
});
