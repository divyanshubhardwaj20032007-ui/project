import { useState } from 'react';
import { EASY_ROUTE_SHARE_BY_TASK, LEVER_METHODOLOGY } from '../../shared/costEngine';
import { CATALOG_SNAPSHOT_DATE, MODEL_CATALOG } from '../../shared/models';
import { MODEL_TIER_LABELS, PROVIDER_IDS, PROVIDER_LABELS, ProviderId, TASK_LABELS, TASK_TYPES } from '../../shared/types';
import { formatPct } from '../lib/format';

export function MethodologySection() {
  const [providerFilter, setProviderFilter] = useState<'all' | ProviderId>('all');

  const filteredModels =
    providerFilter === 'all'
      ? MODEL_CATALOG
      : MODEL_CATALOG.filter((m) => m.provider === providerFilter);

  return (
    <div className="border-t border-[#E2E8F0] bg-[#FFFFFF]">
      {/* Non-overlapping lever order */}
      <section
        id="methodology"
        aria-labelledby="methodology-heading"
        className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8"
      >
        <div className="max-w-2xl">
          <h2 id="methodology-heading" className="text-2xl font-semibold tracking-tight text-[#0F172A]">
            Why savings are never double-counted
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#475569]">
            Most cost calculators multiply every discount against the original baseline, inflating projected savings past reality. Meterline applies five deterministic steps sequentially against the remaining spend after the prior step, so the sum always matches the exact monthly difference.
          </p>
        </div>

        <ol className="mt-8 grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-5 border-t border-[#E2E8F0] pt-8">
          {LEVER_METHODOLOGY.map((lever) => (
            <li key={lever.key}>
              <p className="font-mono text-xs font-medium text-[#0F766E]">Step {lever.step}</p>
              <h3 className="mt-1 text-sm font-semibold text-[#0F172A]">{lever.title}</h3>
              <p className="mt-2 text-xs leading-relaxed text-[#475569]">{lever.summary}</p>
            </li>
          ))}
        </ol>

        <div className="mt-8 border-t border-[#E2E8F0] pt-6">
          <p className="text-xs font-medium text-[#475569]">
            Default easy-traffic routing shares (Step D, disabled when quality is &ldquo;must stay frontier&rdquo;)
          </p>
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#475569]">
            {TASK_TYPES.map((t) => (
              <span key={t} className="tabular-nums">
                {TASK_LABELS[t]}: <strong className="font-mono text-[#0F172A]">{formatPct(EASY_ROUTE_SHARE_BY_TASK[t] * 100)}</strong>
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* Model pricing catalog */}
      <section
        id="catalog"
        aria-labelledby="catalog-heading"
        className="border-t border-[#E2E8F0] bg-[#F8FAFC]"
      >
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div>
              <h2 id="catalog-heading" className="text-2xl font-semibold tracking-tight text-[#0F172A]">
                Reference model pricing
              </h2>
              <p className="mt-1 text-sm text-[#475569]">
                {CATALOG_SNAPSHOT_DATE} across 6 providers · USD per 1M tokens.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#E2E8F0]/70 p-1">
              <button
                type="button"
                onClick={() => setProviderFilter('all')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  providerFilter === 'all'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                All ({MODEL_CATALOG.length})
              </button>
              {PROVIDER_IDS.map((pid) => (
                <button
                  key={pid}
                  type="button"
                  onClick={() => setProviderFilter(pid)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    providerFilter === pid
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {pid === 'llama_hosted' ? 'Llama' : PROVIDER_LABELS[pid].split(' ')[0]}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-6 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-[#FFFFFF]">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#64748B]">
                  <th className="px-4 py-3">Model</th>
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3">Tier</th>
                  <th className="px-4 py-3 text-right">Input / 1M</th>
                  <th className="px-4 py-3 text-right">Output / 1M</th>
                  <th className="px-4 py-3">Caching</th>
                  <th className="px-4 py-3">Batch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {filteredModels.map((m) => (
                  <tr key={m.id} className="hover:bg-[#F8FAFC]/80">
                    <td className="px-4 py-3 font-medium text-[#0F172A] whitespace-nowrap">{m.name}</td>
                    <td className="px-4 py-3 text-[#475569] whitespace-nowrap">{m.providerLabel}</td>
                    <td className="px-4 py-3 text-xs text-[#64748B] whitespace-nowrap">
                      {MODEL_TIER_LABELS[m.tier]}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#0F172A] tabular-nums whitespace-nowrap">
                      ${m.inputPer1M.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[#0F172A] tabular-nums whitespace-nowrap">
                      ${m.outputPer1M.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#475569] whitespace-nowrap">
                      {m.supportsCaching ? `${Math.round(m.cacheReadDiscount * 100)}% read off` : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#475569] whitespace-nowrap">
                      {m.supportsBatch ? `${Math.round(m.batchDiscount * 100)}% off` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
