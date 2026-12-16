import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ScenarioPresets from './scenario-presets';

describe('ScenarioPresets', () => {
  it('opens the Pump graduation preset', () => {
    const onPumpGraduationSelect = vi.fn();

    render(
      <ScenarioPresets
        onPumpGraduationSelect={onPumpGraduationSelect}
        onPumpSwapPriceShockSelect={vi.fn()}
        onPhoenixStateSelect={vi.fn()}
        onPmmFairValueSelect={vi.fn()}
        onWhirlpoolStateSelect={vi.fn()}
        onMeteoraStateSelect={vi.fn()}
        onRaydiumStateSelect={vi.fn()}
        onPancakeswapStateSelect={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Pump graduation/i }));

    expect(onPumpGraduationSelect).toHaveBeenCalledOnce();
  });

  it('opens the PumpSwap price shock preset', () => {
    const onPumpSwapPriceShockSelect = vi.fn();

    render(
      <ScenarioPresets
        onPumpGraduationSelect={vi.fn()}
        onPumpSwapPriceShockSelect={onPumpSwapPriceShockSelect}
        onPhoenixStateSelect={vi.fn()}
        onPmmFairValueSelect={vi.fn()}
        onWhirlpoolStateSelect={vi.fn()}
        onMeteoraStateSelect={vi.fn()}
        onRaydiumStateSelect={vi.fn()}
        onPancakeswapStateSelect={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /PumpSwap price shock/i }));

    expect(onPumpSwapPriceShockSelect).toHaveBeenCalledOnce();
  });

  it('opens the Phoenix state preset', () => {
    const onPhoenixStateSelect = vi.fn();

    render(
      <ScenarioPresets
        onPumpGraduationSelect={vi.fn()}
        onPumpSwapPriceShockSelect={vi.fn()}
        onPhoenixStateSelect={onPhoenixStateSelect}
        onPmmFairValueSelect={vi.fn()}
        onWhirlpoolStateSelect={vi.fn()}
        onMeteoraStateSelect={vi.fn()}
        onRaydiumStateSelect={vi.fn()}
        onPancakeswapStateSelect={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Phoenix state/i }));

    expect(onPhoenixStateSelect).toHaveBeenCalledOnce();
  });

  it('opens the PMM fair-value preset', () => {
    const onPmmFairValueSelect = vi.fn();

    render(
      <ScenarioPresets
        onPumpGraduationSelect={vi.fn()}
        onPumpSwapPriceShockSelect={vi.fn()}
        onPhoenixStateSelect={vi.fn()}
        onRaydiumStateSelect={vi.fn()}
        onPancakeswapStateSelect={vi.fn()}
        onPmmFairValueSelect={onPmmFairValueSelect}
        onWhirlpoolStateSelect={vi.fn()}
        onMeteoraStateSelect={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /PMM fair value/i }));

    expect(onPmmFairValueSelect).toHaveBeenCalledOnce();
  });

  it('opens the Whirlpool state preset', () => {
    const onWhirlpoolStateSelect = vi.fn();

    render(
      <ScenarioPresets
        onPumpGraduationSelect={vi.fn()}
        onPumpSwapPriceShockSelect={vi.fn()}
        onPhoenixStateSelect={vi.fn()}
        onPmmFairValueSelect={vi.fn()}
        onWhirlpoolStateSelect={onWhirlpoolStateSelect}
        onMeteoraStateSelect={vi.fn()}
        onRaydiumStateSelect={vi.fn()}
        onPancakeswapStateSelect={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Whirlpool state/i }));

    expect(onWhirlpoolStateSelect).toHaveBeenCalledOnce();
  });

  it('opens the Meteora state preset', () => {
    const onMeteoraStateSelect = vi.fn();

    render(
      <ScenarioPresets
        onPumpGraduationSelect={vi.fn()}
        onPumpSwapPriceShockSelect={vi.fn()}
        onPhoenixStateSelect={vi.fn()}
        onPmmFairValueSelect={vi.fn()}
        onWhirlpoolStateSelect={vi.fn()}
        onMeteoraStateSelect={onMeteoraStateSelect}
        onRaydiumStateSelect={vi.fn()}
        onPancakeswapStateSelect={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Meteora state/i }));

    expect(onMeteoraStateSelect).toHaveBeenCalledOnce();
  });

  it('opens the Raydium state preset', () => {
    const onRaydiumStateSelect = vi.fn();

    render(
      <ScenarioPresets
        onPumpGraduationSelect={vi.fn()}
        onPumpSwapPriceShockSelect={vi.fn()}
        onPhoenixStateSelect={vi.fn()}
        onRaydiumStateSelect={onRaydiumStateSelect}
        onPancakeswapStateSelect={vi.fn()}
        onPmmFairValueSelect={vi.fn()}
        onWhirlpoolStateSelect={vi.fn()}
        onMeteoraStateSelect={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Raydium state/i }));

    expect(onRaydiumStateSelect).toHaveBeenCalledOnce();
  });

  it('opens the PancakeSwap state preset', () => {
    const onPancakeswapStateSelect = vi.fn();

    render(
      <ScenarioPresets
        onPumpGraduationSelect={vi.fn()}
        onPumpSwapPriceShockSelect={vi.fn()}
        onPhoenixStateSelect={vi.fn()}
        onRaydiumStateSelect={vi.fn()}
        onPancakeswapStateSelect={onPancakeswapStateSelect}
        onPmmFairValueSelect={vi.fn()}
        onWhirlpoolStateSelect={vi.fn()}
        onMeteoraStateSelect={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /PancakeSwap state/i }));

    expect(onPancakeswapStateSelect).toHaveBeenCalledOnce();
  });
});
