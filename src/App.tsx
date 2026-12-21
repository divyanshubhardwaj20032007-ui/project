import { useEffect, useMemo, useState } from 'react';
import { optimizeWorkloads } from '../shared/costEngine';
import { SAMPLE_PRESETS, WorkloadPreset } from '../shared/presets';
import { WorkloadLine } from '../shared/types';
import { Header } from './components/Header';
import { IntakeSection } from './components/IntakeSection';
import { MethodologySection } from './components/MethodologySection';
import { PublicReportPage } from './components/PublicReportPage';
import { ResultsView } from './components/ResultsView';
import { ShareAndSave } from './components/ShareAndSave';
import { WorkloadEditor } from './components/WorkloadEditor';
import { formatUsd } from './lib/format';
import { loadWorkloadsFromStorage, persistWorkloads } from './lib/persistence';

function extractReportIdFromPath(pathname: string): string | null {
  const match = /^\/r\/(ml_[A-Za-z0-9_-]{6,20})\/?$/.exec(pathname);
  return match ? match[1] : null;
}

export default function App() {
  const [publicReportId, setPublicReportId] = useState<string | null>(() =>
    extractReportIdFromPath(window.location.pathname),
  );
  const [workloads, setWorkloads] = useState<WorkloadLine[]>(() => {
    const saved = loadWorkloadsFromStorage();
    return saved ?? SAMPLE_PRESETS[0].lines;
  });
  const [activePresetId, setActivePresetId] = useState<string | null>(() => {
    return loadWorkloadsFromStorage() ? null : SAMPLE_PRESETS[0].id;
  });
  const [wantsCallDefault, setWantsCallDefault] = useState(false);

  // Sync browser back/forward navigation between `/` and `/r/:id`
  useEffect(() => {
    const onPopState = () => {
      setPublicReportId(extractReportIdFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Persist workload edits to localStorage and URL query string
  useEffect(() => {
    if (publicReportId) return;
    const timer = window.setTimeout(() => {
      persistWorkloads(workloads, true);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [workloads, publicReportId]);

  const report = useMemo(() => optimizeWorkloads(workloads), [workloads]);

  const navigateHome = () => {
    window.history.pushState(null, '', '/');
    setPublicReportId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openPublicReport = (id: string) => {
    window.history.pushState(null, '', `/r/${id}`);
    setPublicReportId(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLoadPreset = (preset: WorkloadPreset) => {
    setWorkloads(preset.lines.map((l) => ({ ...l })));
    setActivePresetId(preset.id);
    document.getElementById('results')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleWorkloadsChange = (next: WorkloadLine[]) => {
    setWorkloads(next);
    setActivePresetId(null);
  };

  const handleApplyDrafts = (draftLines: WorkloadLine[]) => {
    setWorkloads(draftLines);
    setActivePresetId(null);
    window.setTimeout(() => {
      document.getElementById('results')?.scrollIntoView({ behavior: 'smooth' });
    }, 50);
  };

  const handleRequestCall = () => {
    setWantsCallDefault(true);
    document.getElementById('save-report')?.scrollIntoView({ behavior: 'smooth' });
  };

  const scrollToEditor = () => {
    document.getElementById('calculator')?.scrollIntoView({ behavior: 'smooth' });
  };

  const scrollToResults = () => {
    document.getElementById('results')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      <Header
        isPublicReport={Boolean(publicReportId)}
        onNavigateHome={navigateHome}
        onPrimaryAction={publicReportId ? navigateHome : scrollToResults}
        primaryActionLabel={publicReportId ? 'Run your own' : 'View savings'}
      />

      <main className="flex-1">
        {publicReportId ? (
          <PublicReportPage reportId={publicReportId} onBackToCalculator={navigateHome} />
        ) : (
          <>
            {/* Editorial Hero */}
            <section className="border-b border-[#E2E8F0] bg-[#FFFFFF]">
              <div className="mx-auto grid max-w-6xl grid-cols-1 items-stretch gap-8 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-16">
                <div className="flex flex-col justify-center lg:col-span-7">
                  <p className="text-sm font-medium text-[#0F766E]">
                    Free calculator · No login required
                  </p>
                  <h1 className="mt-3 font-display text-4xl font-bold tracking-tight text-[#0F172A] sm:text-5xl">
                    Find honest LLM cost savings without double-counting
                  </h1>
                  <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#475569]">
                    Analyze multi-workload spend across OpenAI, Anthropic, Google Gemini, Mistral, DeepSeek, and Llama. Every dollar of savings is computed deterministically across downgrade, caching, batch, routing, and committed capacity.
                  </p>
                  <div className="mt-7 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={scrollToEditor}
                      className="rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#115E59] transition-colors cursor-pointer"
                    >
                      Configure workloads
                    </button>
                    <button
                      type="button"
                      onClick={() => handleLoadPreset(SAMPLE_PRESETS[1])}
                      className="text-sm font-medium text-[#0F172A] hover:text-[#0F766E] hover:underline underline-offset-4 cursor-pointer"
                    >
                      Try enterprise preset
                    </button>
                  </div>
                </div>

                {/* Live snapshot anchor */}
                <div className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-6 lg:col-span-5">
                  <div>
                    <p className="text-xs font-medium text-[#64748B]">Live estimate for active stack</p>
                    <p className="mt-2 font-mono text-4xl font-semibold tracking-tight text-[#0F172A] tabular-nums">
                      {formatUsd(report.totalMonthlySavings)}
                      <span className="text-lg font-normal text-[#64748B]">/mo</span>
                    </p>
                    <p className="mt-1 text-sm text-[#475569]">
                      Estimated savings across {workloads.length} workload{workloads.length === 1 ? '' : 's'}
                    </p>
                  </div>

                  <div className="mt-6 space-y-2.5 border-t border-[#E2E8F0] pt-4 text-sm">
                    <div className="flex justify-between">
                      <span className="text-[#475569]">Baseline spend</span>
                      <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                        {formatUsd(report.currentMonthlySpend)}/mo
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#475569]">Optimized spend</span>
                      <span className="font-mono font-medium text-[#0F766E] tabular-nums">
                        {formatUsd(report.optimizedMonthlySpend)}/mo
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#475569]">Annualized impact</span>
                      <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                        {formatUsd(report.annualSavings)}/yr
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Optional Plain-English Intake (ONLY place LLM is used) */}
            <IntakeSection
              onApplyDrafts={handleApplyDrafts}
              onSkipToManual={scrollToEditor}
            />

            {/* Multi-line Workload Editor */}
            <WorkloadEditor
              workloads={workloads}
              activePresetId={activePresetId}
              onChange={handleWorkloadsChange}
              onLoadPreset={handleLoadPreset}
              onCalculateClick={scrollToResults}
            />

            {/* Deterministic Results & Interactive Waterfall Chart */}
            <ResultsView
              report={report}
              workloads={workloads}
              onRequestCall={handleRequestCall}
            />

            {/* Save report with email & Public shareable /r/:id link + OG preview */}
            <ShareAndSave
              workloads={workloads}
              report={report}
              wantsCallDefault={wantsCallDefault}
              onOpenPublicReport={openPublicReport}
            />

            {/* Methodology & 6-provider pricing reference */}
            <MethodologySection />
          </>
        )}
      </main>

      <footer className="border-t border-[#E2E8F0] bg-[#FFFFFF]">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-xs text-[#64748B] sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>Meterline — Deterministic LLM cost analysis across 6 providers.</p>
          <p>Indicative list prices shown for planning. Verify contracted rates with your providers.</p>
        </div>
      </footer>
    </div>
  );
}
