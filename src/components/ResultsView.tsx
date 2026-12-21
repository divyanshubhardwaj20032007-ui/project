import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Bell, CheckCircle2, ChevronDown, ChevronUp, PhoneCall } from 'lucide-react';
import { LEVER_METHODOLOGY } from '../../shared/costEngine';
import {
  LineCostResult,
  MODEL_TIER_LABELS,
  OptimizationReport,
  QUALITY_SHORT_LABELS,
  TASK_LABELS,
  WorkloadLine,
} from '../../shared/types';
import { subscribePriceWatch } from '../lib/api';
import { formatCompactNumber, formatPct, formatUsd } from '../lib/format';

interface ResultsViewProps {
  report: OptimizationReport;
  workloads: WorkloadLine[];
  isPublicView?: boolean;
  onRequestCall?: () => void;
}

const LEVER_COLORS = {
  downgrade: '#0F766E',
  caching: '#0D9488',
  batch: '#14B8A6',
  routing: '#2DD4BF',
  meterlineCommitted: '#0F172A',
} as const;

export function ResultsView({
  report,
  workloads,
  isPublicView = false,
  onRequestCall,
}: ResultsViewProps) {
  const [chartMode, setChartMode] = useState<'levers' | 'waterfall'>('waterfall');
  const [expandedLineIds, setExpandedLineIds] = useState<Record<string, boolean>>({});
  const [watchEmail, setWatchEmail] = useState('');
  const [watchSubmitting, setWatchSubmitting] = useState(false);
  const [watchResult, setWatchResult] = useState<{ ok: boolean; message: string } | null>(null);

  const toggleLineOptions = (lineId: string) => {
    setExpandedLineIds((prev) => ({ ...prev, [lineId]: !prev[lineId] }));
  };

  const leverBarData = useMemo(
    () => [
      {
        name: 'A. Downgrade',
        amount: Math.round(report.levers.downgrade * 100) / 100,
        color: LEVER_COLORS.downgrade,
        note: 'Cheapest model meeting task & quality bar',
      },
      {
        name: 'B. Caching',
        amount: Math.round(report.levers.caching * 100) / 100,
        color: LEVER_COLORS.caching,
        note: 'Repeated input prefix only, on target model',
      },
      {
        name: 'C. Batch',
        amount: Math.round(report.levers.batch * 100) / 100,
        color: LEVER_COLORS.batch,
        note: 'Batchable share of post-caching spend',
      },
      {
        name: 'D. Routing',
        amount: Math.round(report.levers.routing * 100) / 100,
        color: LEVER_COLORS.routing,
        note: 'Easy non-frontier traffic to small model',
      },
      {
        name: 'E. Meterline 20%',
        amount: Math.round(report.levers.meterlineCommitted * 100) / 100,
        color: LEVER_COLORS.meterlineCommitted,
        note: 'Committed capacity off remaining spend',
      },
    ],
    [report.levers],
  );

  const waterfallData = useMemo(() => {
    const start = report.currentMonthlySpend;
    const afterA = start - report.levers.downgrade;
    const afterB = afterA - report.levers.caching;
    const afterC = afterB - report.levers.batch;
    const afterD = afterC - report.levers.routing;
    const finalSpend = report.optimizedMonthlySpend;

    return [
      { label: 'Baseline', offset: 0, value: start, fill: '#64748B', displayVal: start },
      { label: 'A. Downgrade', offset: afterA, value: report.levers.downgrade, fill: LEVER_COLORS.downgrade, displayVal: -report.levers.downgrade },
      { label: 'B. Caching', offset: afterB, value: report.levers.caching, fill: LEVER_COLORS.caching, displayVal: -report.levers.caching },
      { label: 'C. Batch', offset: afterC, value: report.levers.batch, fill: LEVER_COLORS.batch, displayVal: -report.levers.batch },
      { label: 'D. Routing', offset: afterD, value: report.levers.routing, fill: LEVER_COLORS.routing, displayVal: -report.levers.routing },
      { label: 'E. Committed', offset: finalSpend, value: report.levers.meterlineCommitted, fill: LEVER_COLORS.meterlineCommitted, displayVal: -report.levers.meterlineCommitted },
      { label: 'Optimized', offset: 0, value: finalSpend, fill: '#0F172A', displayVal: finalSpend },
    ];
  }, [report]);

  const handlePriceWatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!watchEmail.trim()) return;
    setWatchSubmitting(true);
    setWatchResult(null);
    try {
      const res = await subscribePriceWatch({ email: watchEmail.trim(), workloads });
      setWatchResult({ ok: true, message: res.message });
      setWatchEmail('');
    } catch (err) {
      setWatchResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Could not save alert.',
      });
    } finally {
      setWatchSubmitting(false);
    }
  };

  return (
    <section
      id="results"
      aria-labelledby="results-heading"
      className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
        <div>
          <h2 id="results-heading" className="text-2xl font-semibold tracking-tight text-[#0F172A]">
            {isPublicView ? 'Shared optimization report' : 'Savings breakdown'}
          </h2>
          <p className="mt-1 text-sm text-[#475569]">
            Calculated deterministically with zero overlapping discounts · {report.catalogSnapshotDate}
          </p>
        </div>
        <span className="text-xs text-[#64748B]">
          Self-serve savings: {formatUsd(report.selfServeMonthlySavings)}/mo · Committed capacity: {formatUsd(report.levers.meterlineCommitted)}/mo
        </span>
      </div>

      {/* Headline KPI strip */}
      <div className="mt-6 grid grid-cols-1 divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="p-6">
          <p className="text-sm font-medium text-[#64748B]">Current monthly spend</p>
          <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-[#0F172A] tabular-nums">
            {formatUsd(report.currentMonthlySpend)}
          </p>
          <p className="mt-1.5 text-xs text-[#64748B] tabular-nums">
            {report.lines.length} workload{report.lines.length === 1 ? '' : 's'} · {report.providerMix.slice(0, 3).join(', ')}
            {report.providerMix.length > 3 ? ` +${report.providerMix.length - 3}` : ''}
          </p>
        </div>

        <div className="p-6">
          <p className="text-sm font-medium text-[#64748B]">Optimized monthly spend</p>
          <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-[#0F766E] tabular-nums">
            {formatUsd(report.optimizedMonthlySpend)}
          </p>
          <p className="mt-1.5 text-xs text-[#64748B] tabular-nums">
            {formatPct(report.totalSavingsPct)} reduction · Self-serve alone: {formatUsd(report.selfServeMonthlySpend)}/mo
          </p>
        </div>

        <div className="p-6">
          <p className="text-sm font-medium text-[#64748B]">Estimated annual savings</p>
          <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-[#0F172A] tabular-nums">
            {formatUsd(report.annualSavings)}
          </p>
          <p className="mt-1.5 text-xs text-[#64748B] tabular-nums">
            {formatUsd(report.totalMonthlySavings)}/mo total · {formatUsd(report.selfServeAnnualSavings)}/yr without commitment
          </p>
        </div>
      </div>

      {/* Honest threshold banner */}
      {report.efficiencyStatus === 'high_savings' && (
        <div className="mt-6 flex flex-col gap-4 rounded-xl border border-[#0F766E]/30 bg-[#F0FDFA] p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="max-w-2xl">
            <p className="text-base font-semibold text-[#0F172A]">
              You have {formatUsd(report.totalMonthlySavings)}/mo in identified savings
            </p>
            <p className="mt-1 text-sm text-[#334155]">
              Above $1,000/mo, a 15-minute Meterline engineering review can validate prompt-caching hit rates, routing guardrails, and committed capacity pricing before you change production traffic.
            </p>
          </div>
          {!isPublicView && onRequestCall && (
            <button
              type="button"
              onClick={onRequestCall}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#115E59] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PhoneCall className="h-4 w-4" aria-hidden="true" />
              Book a Meterline call
            </button>
          )}
        </div>
      )}

      {report.efficiencyStatus === 'already_efficient' && (
        <div className="mt-6 rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] p-6">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-xl">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#15803D]">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Your stack is already efficient</span>
              </div>
              <p className="mt-1.5 text-sm text-[#475569]">
                Total modeled savings are only{' '}
                <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                  {formatUsd(report.totalMonthlySavings)}/mo
                </span>{' '}
                (under $50/mo). We won&apos;t invent savings you won&apos;t actually see. Leave your email and we&apos;ll notify you when provider prices drop for the models you run.
              </p>
            </div>

            {!isPublicView && (
              <div className="w-full max-w-md">
                {watchResult?.ok ? (
                  <p className="text-sm font-medium text-[#15803D]">{watchResult.message}</p>
                ) : (
                  <form onSubmit={handlePriceWatchSubmit} className="flex flex-col gap-2 sm:flex-row">
                    <label htmlFor="price-watch-email" className="sr-only">
                      Email for price-drop alerts
                    </label>
                    <input
                      id="price-watch-email"
                      type="email"
                      required
                      value={watchEmail}
                      onChange={(e) => setWatchEmail(e.target.value)}
                      placeholder="you@company.com"
                      className="flex-1 rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={watchSubmitting}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E293B] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Bell className="h-4 w-4" aria-hidden="true" />
                      Notify me when prices drop
                    </button>
                  </form>
                )}
                {watchResult && !watchResult.ok && (
                  <p className="mt-1.5 text-xs text-[#B91C1C]">{watchResult.message}</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Interactive Chart */}
      <div className="mt-8 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-[#0F172A]">
              Savings contribution by lever
            </h3>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Each step acts only on the remaining spend after earlier steps — exact sum equals total savings.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 rounded-lg bg-[#F1F5F9] p-1 self-start">
            <button
              type="button"
              onClick={() => setChartMode('waterfall')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                chartMode === 'waterfall'
                  ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Spend step-down
            </button>
            <button
              type="button"
              onClick={() => setChartMode('levers')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                chartMode === 'levers'
                  ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Lever comparison
            </button>
          </div>
        </div>

        <div className="mt-6 h-[300px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            {chartMode === 'waterfall' ? (
              <BarChart data={waterfallData} margin={{ top: 10, right: 12, left: 6, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 12, fill: '#475569' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v) => `$${formatCompactNumber(Number(v))}`}
                  tick={{ fontSize: 12, fill: '#64748B', fontFamily: 'JetBrains Mono, monospace' }}
                  axisLine={false}
                  tickLine={false}
                  width={68}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }}
                  formatter={(_value, name, props) => {
                    if (name === 'offset') return [null, null];
                    const raw = props?.payload?.displayVal ?? 0;
                    const formatted =
                      raw < 0 ? `-${formatUsd(Math.abs(raw))}/mo` : `${formatUsd(raw)}/mo`;
                    return [formatted, props?.payload?.label ?? 'Spend'];
                  }}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="offset" stackId="wf" fill="transparent" isAnimationActive={false} />
                <Bar dataKey="value" stackId="wf" radius={[4, 4, 0, 0]} maxBarSize={56}>
                  {waterfallData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            ) : (
              <BarChart
                data={leverBarData}
                layout="vertical"
                margin={{ top: 6, right: 24, left: 16, bottom: 6 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis
                  type="number"
                  tickFormatter={(v) => `$${formatCompactNumber(Number(v))}`}
                  tick={{ fontSize: 12, fill: '#64748B', fontFamily: 'JetBrains Mono, monospace' }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={126}
                  tick={{ fontSize: 12, fill: '#334155' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }}
                  formatter={(value) => [`${formatUsd(Number(value))}/mo`, 'Monthly savings']}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="amount" radius={[0, 4, 4, 0]} maxBarSize={32}>
                  {leverBarData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>

        {/* Exact numeric lever reconciliation strip */}
        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-[#E2E8F0] pt-4 sm:grid-cols-5">
          {LEVER_METHODOLOGY.map((lever) => (
            <div key={lever.key}>
              <p className="text-xs text-[#64748B]">
                {lever.step}. {lever.title}
              </p>
              <p className="mt-1 font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
                {formatUsd(report.levers[lever.key])}/mo
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Per-line breakdown */}
      <div className="mt-8">
        <h3 className="text-lg font-semibold text-[#0F172A]">Per-workload recommendations</h3>
        <p className="mt-1 text-sm text-[#475569]">
          Expand any row to inspect the Top 3 model options, pricing trade-offs, and step-by-step lever math.
        </p>

        <div className="mt-4 divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-[#FFFFFF]">
          {report.lines.map((line: LineCostResult) => {
            const expanded = expandedLineIds[line.lineId] ?? false;

            return (
              <div key={line.lineId} className="p-5 sm:p-6">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                      <h4 className="text-base font-semibold text-[#0F172A]">{line.label}</h4>
                      <span className="text-xs text-[#64748B]">
                        {TASK_LABELS[line.taskType]} · {QUALITY_SHORT_LABELS[line.qualityRequirement]} ·{' '}
                        {formatCompactNumber(line.requestsPerMonth)} req/mo · {formatCompactNumber(line.avgInputTokens)} in / {formatCompactNumber(line.avgOutputTokens)} out
                      </span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[#334155]">
                      <span className="font-medium text-[#0F172A]">
                        {line.currentModelName}{' '}
                        <span className="font-mono text-[#64748B] tabular-nums">
                          ({formatUsd(line.baselineMonthlyCost)}/mo)
                        </span>
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-[#64748B] shrink-0" aria-hidden="true" />
                      <span className="font-medium text-[#0F766E]">{line.recommendedChange}</span>
                    </div>

                    <p className="mt-1.5 text-sm text-[#475569]">{line.reason}</p>
                  </div>

                  <div className="flex flex-row items-baseline justify-between gap-6 border-t border-[#F1F5F9] pt-3 lg:flex-col lg:items-end lg:border-t-0 lg:pt-0 shrink-0">
                    <div className="text-left lg:text-right">
                      <p className="font-mono text-lg font-semibold text-[#0F172A] tabular-nums">
                        {formatUsd(line.totalMonthlySavings)}/mo saved
                      </p>
                      <p className="text-xs text-[#64748B] tabular-nums">
                        {formatPct(line.savingsPct)} lower · Optimized {formatUsd(line.optimizedMonthlyCost)}/mo
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleLineOptions(line.lineId)}
                      aria-expanded={expanded}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:text-[#115E59] whitespace-nowrap cursor-pointer"
                    >
                      {expanded ? 'Hide top 3 models' : 'Compare top 3 models'}
                      {expanded ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="mt-5 border-t border-[#E2E8F0] pt-5">
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                      <div className="lg:col-span-8">
                        <p className="mb-3 text-xs font-semibold text-[#475569]">
                          Top 3 model options (after caching & batch eligibility)
                        </p>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-sm">
                            <thead>
                              <tr className="border-b border-[#E2E8F0] text-xs font-medium text-[#64748B]">
                                <th className="pb-2 pr-4">Model</th>
                                <th className="pb-2 pr-4">Tier</th>
                                <th className="pb-2 pr-4 text-right">Est. cost / mo</th>
                                <th className="pb-2">Trade-off</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#F1F5F9]">
                              {line.topOptions.map((opt) => (
                                <tr key={opt.modelId} className="align-top">
                                  <td className="py-3 pr-4">
                                    <p className="font-medium text-[#0F172A]">{opt.modelName}</p>
                                    <p className="text-xs text-[#64748B]">
                                      {opt.providerLabel}
                                      {opt.supportsCaching ? ' · Cache' : ''}
                                      {opt.supportsBatch ? ' · Batch' : ''}
                                      {!opt.meetsQuality ? ' · Below quality bar' : ''}
                                    </p>
                                  </td>
                                  <td className="py-3 pr-4 text-xs text-[#475569] whitespace-nowrap">
                                    {MODEL_TIER_LABELS[opt.tier]}
                                  </td>
                                  <td className="py-3 pr-4 text-right font-mono font-medium text-[#0F172A] tabular-nums whitespace-nowrap">
                                    {formatUsd(opt.estimatedMonthlyCost)}
                                  </td>
                                  <td className="py-3 text-xs text-[#475569] max-w-xs">
                                    {opt.tradeoffNote}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div className="lg:col-span-4 border-t border-[#E2E8F0] pt-4 lg:border-t-0 lg:border-l lg:pl-6 lg:pt-0">
                        <p className="mb-3 text-xs font-semibold text-[#475569]">
                          Non-overlapping savings for this line
                        </p>
                        <dl className="space-y-2 text-xs">
                          <div className="flex justify-between">
                            <dt className="text-[#64748B]">A. Model downgrade</dt>
                            <dd className="font-mono text-[#0F172A] tabular-nums">
                              {formatUsd(line.levers.downgrade)}
                            </dd>
                          </div>
                          <div className="flex justify-between">
                            <dt className="text-[#64748B]">B. Prompt caching</dt>
                            <dd className="font-mono text-[#0F172A] tabular-nums">
                              {formatUsd(line.levers.caching)}
                            </dd>
                          </div>
                          <div className="flex justify-between">
                            <dt className="text-[#64748B]">C. Batch pricing</dt>
                            <dd className="font-mono text-[#0F172A] tabular-nums">
                              {formatUsd(line.levers.batch)}
                            </dd>
                          </div>
                          <div className="flex justify-between">
                            <dt className="text-[#64748B]">
                              D. Routing split
                              {line.routingSmallModelName ? ` (${line.routingEasySharePct}%)` : ''}
                            </dt>
                            <dd className="font-mono text-[#0F172A] tabular-nums">
                              {formatUsd(line.levers.routing)}
                            </dd>
                          </div>
                          <div className="flex justify-between">
                            <dt className="text-[#64748B]">E. Meterline committed (20%)</dt>
                            <dd className="font-mono text-[#0F172A] tabular-nums">
                              {formatUsd(line.levers.meterlineCommitted)}
                            </dd>
                          </div>
                          <div className="flex justify-between border-t border-[#E2E8F0] pt-2 font-medium text-[#0F172A]">
                            <dt>Total saved</dt>
                            <dd className="font-mono tabular-nums">
                              {formatUsd(line.totalMonthlySavings)}/mo
                            </dd>
                          </div>
                        </dl>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
