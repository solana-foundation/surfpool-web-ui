import { getProtocolIcon } from '@/lib/protocol-icons';
import { ArrowRightIcon, ScaleIcon } from '@heroicons/react/24/solid';
import Image from 'next/image';

interface ScenarioPresetsProps {
  onPumpGraduationSelect: () => void;
  onPumpSwapPriceShockSelect: () => void;
  onPhoenixStateSelect: () => void;
  onPmmFairValueSelect: () => void;
  onWhirlpoolStateSelect: () => void;
  onMeteoraStateSelect: () => void;
  onRaydiumStateSelect: () => void;
  onPancakeswapStateSelect: () => void;
}

export default function ScenarioPresets({
  onPumpGraduationSelect,
  onPumpSwapPriceShockSelect,
  onPhoenixStateSelect,
  onPmmFairValueSelect,
  onWhirlpoolStateSelect,
  onMeteoraStateSelect,
  onRaydiumStateSelect,
  onPancakeswapStateSelect,
}: ScenarioPresetsProps) {
  return (
    <section aria-labelledby="scenario-presets-heading" className="mx-auto mb-8 max-w-7xl px-6 lg:px-8">
      <div className="mx-auto mb-3 max-w-4xl">
        <h2 id="scenario-presets-heading" className="text-sm font-semibold text-zinc-200">
          Scenario presets
        </h2>
        <p className="mt-1 text-sm text-zinc-500">Prepare common protocol states without an AI prompt.</p>
      </div>

      <div className="mx-auto grid max-w-4xl gap-3 md:grid-cols-2">
        <button
          type="button"
          onClick={onPumpGraduationSelect}
          className="group flex items-center gap-4 rounded-2xl border border-zinc-700/50 bg-zinc-900/60 p-4 text-left shadow-lg shadow-black/10 transition-colors hover:border-pink-500/40 hover:bg-zinc-900"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-zinc-800 ring-1 ring-zinc-700/70">
            <Image src={getProtocolIcon('pump')} alt="" width={28} height={28} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-zinc-100">Pump graduation</span>
            <span className="mt-1 block text-sm leading-5 text-zinc-500">
              Prepare a live Token-2022 bonding curve one buy before migration.
            </span>
          </span>
          <ArrowRightIcon className="size-4 shrink-0 text-zinc-600 transition-colors group-hover:text-pink-400" />
        </button>

        <button
          type="button"
          onClick={onPumpSwapPriceShockSelect}
          className="group flex items-center gap-4 rounded-2xl border border-zinc-700/50 bg-zinc-900/60 p-4 text-left shadow-lg shadow-black/10 transition-colors hover:border-violet-500/40 hover:bg-zinc-900"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-zinc-800 ring-1 ring-zinc-700/70">
            <Image src={getProtocolIcon('pumpswap')} alt="" width={28} height={28} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-zinc-100">PumpSwap price shock</span>
            <span className="mt-1 block text-sm leading-5 text-zinc-500">
              Shift a migrated coin&apos;s price through virtual quote reserves.
            </span>
          </span>
          <ArrowRightIcon className="size-4 shrink-0 text-zinc-600 transition-colors group-hover:text-violet-400" />
        </button>
        <button
          type="button"
          onClick={onPhoenixStateSelect}
          className="group flex items-center gap-4 rounded-2xl border border-zinc-700/50 bg-zinc-900/60 p-4 text-left shadow-lg shadow-black/10 transition-colors hover:border-cyan-500/40 hover:bg-zinc-900"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-zinc-800 ring-1 ring-zinc-700/70">
            <Image src={getProtocolIcon('phoenix-eternal')} alt="" width={28} height={28} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-zinc-100">Phoenix state</span>
            <span className="mt-1 block text-sm leading-5 text-zinc-500">
              Move a market, or leave traders ready for liquidation.
            </span>
          </span>
          <ArrowRightIcon className="size-4 shrink-0 text-zinc-600 transition-colors group-hover:text-cyan-400" />
        </button>

        <button
          type="button"
          onClick={onPmmFairValueSelect}
          className="group flex items-center gap-4 rounded-2xl border border-zinc-700/50 bg-zinc-900/60 p-4 text-left shadow-lg shadow-black/10 transition-colors hover:border-fuchsia-500/40 hover:bg-zinc-900"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-zinc-800 ring-1 ring-zinc-700/70">
            {/* The preset covers every PMM, so it shows the fair value it sets rather than one protocol's logo. */}
            <ScaleIcon className="size-6 text-zinc-300 transition-colors group-hover:text-fuchsia-400" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-zinc-100">PMM fair value</span>
            <span className="mt-1 block text-sm leading-5 text-zinc-500">
              Choose a PMM and market and set its fair value.
            </span>
          </span>
          <ArrowRightIcon className="size-4 shrink-0 text-zinc-600 transition-colors group-hover:text-fuchsia-400" />
        </button>

        <button
          type="button"
          onClick={onWhirlpoolStateSelect}
          className="group flex items-center gap-4 rounded-2xl border border-zinc-700/50 bg-zinc-900/60 p-4 text-left shadow-lg shadow-black/10 transition-colors hover:border-cyan-500/40 hover:bg-zinc-900"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-zinc-800 ring-1 ring-zinc-700/70">
            <Image src={getProtocolIcon('whirlpool')} alt="" width={28} height={28} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-zinc-100">Whirlpool state</span>
            <span className="mt-1 block text-sm leading-5 text-zinc-500">
              Shock a pool&apos;s price or change its swap fee rate.
            </span>
          </span>
          <ArrowRightIcon className="size-4 shrink-0 text-zinc-600 transition-colors group-hover:text-cyan-400" />
        </button>

        <button
          type="button"
          onClick={onMeteoraStateSelect}
          className="group flex items-center gap-4 rounded-2xl border border-zinc-700/50 bg-zinc-900/60 p-4 text-left shadow-lg shadow-black/10 transition-colors hover:border-emerald-500/40 hover:bg-zinc-900"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-zinc-800 ring-1 ring-zinc-700/70">
            <Image src={getProtocolIcon('meteora')} alt="" width={28} height={28} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-zinc-100">Meteora state</span>
            <span className="mt-1 block text-sm leading-5 text-zinc-500">
              Shock a DLMM pair or DAMM v2 pool&apos;s price, set a DAMM v2 pool&apos;s fee, or halt a DLMM pair.
            </span>
          </span>
          <ArrowRightIcon className="size-4 shrink-0 text-zinc-600 transition-colors group-hover:text-emerald-400" />
        </button>

        <button
          type="button"
          onClick={onRaydiumStateSelect}
          className="group flex items-center gap-4 rounded-2xl border border-zinc-700/50 bg-zinc-900/60 p-4 text-left shadow-lg shadow-black/10 transition-colors hover:border-cyan-500/40 hover:bg-zinc-900"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-zinc-800 ring-1 ring-zinc-700/70">
            <Image src={getProtocolIcon('raydium')} alt="" width={28} height={28} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-zinc-100">Raydium state</span>
            <span className="mt-1 block text-sm leading-5 text-zinc-500">
              Shock a CLMM or CPMM pool&apos;s price, freeze an AMM v4 pool, or change a CLMM fee tier.
            </span>
          </span>
          <ArrowRightIcon className="size-4 shrink-0 text-zinc-600 transition-colors group-hover:text-cyan-400" />
        </button>

        <button
          type="button"
          onClick={onPancakeswapStateSelect}
          className="group flex items-center gap-4 rounded-2xl border border-zinc-700/50 bg-zinc-900/60 p-4 text-left shadow-lg shadow-black/10 transition-colors hover:border-yellow-500/40 hover:bg-zinc-900"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-zinc-800 ring-1 ring-zinc-700/70">
            <Image src={getProtocolIcon('pancakeswap')} alt="" width={28} height={28} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-zinc-100">PancakeSwap state</span>
            <span className="mt-1 block text-sm leading-5 text-zinc-500">
              Shock a CLMM pool&apos;s price or change a CLMM fee tier.
            </span>
          </span>
          <ArrowRightIcon className="size-4 shrink-0 text-zinc-600 transition-colors group-hover:text-yellow-400" />
        </button>
      </div>
    </section>
  );
}
