import { Copy, Plus, Trash2 } from 'lucide-react';
import { getModelOrDefault, getModelsByProvider } from '../../shared/models';
import { SAMPLE_PRESETS, WorkloadPreset } from '../../shared/presets';
import {
  MODEL_TIER_LABELS,
  PROVIDER_IDS,
  PROVIDER_LABELS,
  ProviderId,
  QUALITY_LABELS,
  QUALITY_REQUIREMENTS,
  QualityRequirement,
  TASK_LABELS,
  TASK_TYPES,
  TaskType,
  WorkloadLine,
} from '../../shared/types';
import { formatUsd } from '../lib/format';
import { computeBaseListCost } from '../../shared/costEngine';

interface WorkloadEditorProps {
  workloads: WorkloadLine[];
  activePresetId: string | null;
  onChange: (next: WorkloadLine[]) => void;
  onLoadPreset: (preset: WorkloadPreset) => void;
  onCalculateClick: () => void;
}

function makeLineId(): string {
  return `line-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function WorkloadEditor({
  workloads,
  activePresetId,
  onChange,
  onLoadPreset,
  onCalculateClick,
}: WorkloadEditorProps) {
  const updateLine = (id: string, patch: Partial<WorkloadLine>) => {
    onChange(
      workloads.map((line) => {
        if (line.id !== id) return line;
        const next = { ...line, ...patch };
        if (patch.provider && patch.provider !== line.provider) {
          const models = getModelsByProvider(patch.provider);
          if (models.length > 0) {
            next.modelId = models[0].id;
          }
        }
        return next;
      }),
    );
  };

  const addLine = () => {
    if (workloads.length >= 20) return;
    onChange([
      ...workloads,
      {
        id: makeLineId(),
        label: `Workload ${workloads.length + 1}`,
        provider: 'openai',
        modelId: 'gpt-4o',
        requestsPerMonth: 25_000,
        avgInputTokens: 1_800,
        avgOutputTokens: 250,
        taskType: 'chat',
        qualityRequirement: 'good_enough',
        repeatedPrefixSharePct: 35,
        batchableSharePct: 0,
      },
    ]);
  };

  const duplicateLine = (line: WorkloadLine) => {
    if (workloads.length >= 20) return;
    onChange([
      ...workloads,
      {
        ...line,
        id: makeLineId(),
        label: `${line.label} (copy)`.slice(0, 80),
      },
    ]);
  };

  const removeLine = (id: string) => {
    if (workloads.length <= 1) return;
    onChange(workloads.filter((l) => l.id !== id));
  };

  return (
    <section
      id="calculator"
      aria-labelledby="editor-heading"
      className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8"
    >
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 id="editor-heading" className="text-2xl font-semibold tracking-tight text-[#0F172A]">
            Workload configuration
          </h2>
          <p className="mt-1 text-sm text-[#475569]">
            Add every production endpoint or batch job. Your state saves automatically in this browser and URL.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs text-[#64748B]">Presets:</span>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F1F5F9] p-1">
            {SAMPLE_PRESETS.map((preset) => {
              const active = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onLoadPreset(preset)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {preset.title}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-6 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF]">
        <div className="divide-y divide-[#E2E8F0]">
          {workloads.map((line, index) => {
            const models = getModelsByProvider(line.provider);
            const selectedModel = getModelOrDefault(line.modelId);
            const lineBaseCost = computeBaseListCost(
              selectedModel,
              line.requestsPerMonth * line.avgInputTokens,
              line.requestsPerMonth * line.avgOutputTokens,
            );

            return (
              <div key={line.id} className="p-5 sm:p-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-xs font-medium text-[#64748B] tabular-nums">
                      {String(index + 1).padStart(2, '0')}.
                    </span>
                    <input
                      type="text"
                      aria-label={`Workload ${index + 1} name`}
                      value={line.label}
                      onChange={(e) => updateLine(line.id, { label: e.target.value })}
                      className="min-w-[200px] border-b border-transparent bg-transparent text-base font-semibold text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                    />
                    <span className="text-xs text-[#64748B]">
                      {selectedModel.providerLabel} · {MODEL_TIER_LABELS[selectedModel.tier]} · Baseline{' '}
                      <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                        {formatUsd(lineBaseCost)}/mo
                      </span>
                    </span>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => duplicateLine(line)}
                      disabled={workloads.length >= 20}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={() => removeLine(line.id)}
                      disabled={workloads.length <= 1}
                      aria-label={`Remove ${line.label}`}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] hover:text-[#B91C1C] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Remove
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  <div>
                    <label
                      htmlFor={`provider-${line.id}`}
                      className="mb-1 block text-xs font-medium text-[#475569]"
                    >
                      Provider
                    </label>
                    <select
                      id={`provider-${line.id}`}
                      value={line.provider}
                      onChange={(e) => updateLine(line.id, { provider: e.target.value as ProviderId })}
                      className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15"
                    >
                      {PROVIDER_IDS.map((p) => (
                        <option key={p} value={p}>
                          {PROVIDER_LABELS[p]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor={`model-${line.id}`}
                      className="mb-1 block text-xs font-medium text-[#475569]"
                    >
                      Current model
                    </label>
                    <select
                      id={`model-${line.id}`}
                      value={line.modelId}
                      onChange={(e) => updateLine(line.id, { modelId: e.target.value })}
                      className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15"
                    >
                      {models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} (${m.inputPer1M}/${m.outputPer1M})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor={`task-${line.id}`}
                      className="mb-1 block text-xs font-medium text-[#475569]"
                    >
                      Task type
                    </label>
                    <select
                      id={`task-${line.id}`}
                      value={line.taskType}
                      onChange={(e) => updateLine(line.id, { taskType: e.target.value as TaskType })}
                      className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15"
                    >
                      {TASK_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {TASK_LABELS[t]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor={`quality-${line.id}`}
                      className="mb-1 block text-xs font-medium text-[#475569]"
                    >
                      Quality requirement
                    </label>
                    <select
                      id={`quality-${line.id}`}
                      value={line.qualityRequirement}
                      onChange={(e) =>
                        updateLine(line.id, { qualityRequirement: e.target.value as QualityRequirement })
                      }
                      className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15"
                    >
                      {QUALITY_REQUIREMENTS.map((q) => (
                        <option key={q} value={q}>
                          {QUALITY_LABELS[q]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor={`reqs-${line.id}`}
                      className="mb-1 block text-xs font-medium text-[#475569]"
                    >
                      Requests / month
                    </label>
                    <input
                      id={`reqs-${line.id}`}
                      type="number"
                      min={1}
                      max={500_000_000}
                      value={line.requestsPerMonth}
                      onChange={(e) =>
                        updateLine(line.id, {
                          requestsPerMonth: Math.max(1, Math.min(500_000_000, Number(e.target.value) || 1)),
                        })
                      }
                      className="w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm font-mono tabular-nums text-[#0F172A] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`in-tok-${line.id}`}
                      className="mb-1 block text-xs font-medium text-[#475569]"
                    >
                      Avg input tokens
                    </label>
                    <input
                      id={`in-tok-${line.id}`}
                      type="number"
                      min={1}
                      max={2_000_000}
                      value={line.avgInputTokens}
                      onChange={(e) =>
                        updateLine(line.id, {
                          avgInputTokens: Math.max(1, Math.min(2_000_000, Number(e.target.value) || 1)),
                        })
                      }
                      className="w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm font-mono tabular-nums text-[#0F172A] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`out-tok-${line.id}`}
                      className="mb-1 block text-xs font-medium text-[#475569]"
                    >
                      Avg output tokens
                    </label>
                    <input
                      id={`out-tok-${line.id}`}
                      type="number"
                      min={1}
                      max={200_000}
                      value={line.avgOutputTokens}
                      onChange={(e) =>
                        updateLine(line.id, {
                          avgOutputTokens: Math.max(1, Math.min(200_000, Number(e.target.value) || 1)),
                        })
                      }
                      className="w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm font-mono tabular-nums text-[#0F172A] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15"
                    />
                  </div>

                  <div className="sm:col-span-2 lg:col-span-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <label htmlFor={`cache-${line.id}`} className="font-medium text-[#475569]">
                          Repeated prefix share (caching)
                        </label>
                        <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                          {line.repeatedPrefixSharePct}%
                        </span>
                      </div>
                      <input
                        id={`cache-${line.id}`}
                        type="range"
                        min={0}
                        max={95}
                        step={5}
                        value={line.repeatedPrefixSharePct}
                        onChange={(e) =>
                          updateLine(line.id, { repeatedPrefixSharePct: Number(e.target.value) })
                        }
                        className="w-full accent-[#0F766E] cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <label htmlFor={`batch-${line.id}`} className="font-medium text-[#475569]">
                          Batchable share (up to 24h)
                        </label>
                        <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                          {line.batchableSharePct}%
                        </span>
                      </div>
                      <input
                        id={`batch-${line.id}`}
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={line.batchableSharePct}
                        onChange={(e) =>
                          updateLine(line.id, { batchableSharePct: Number(e.target.value) })
                        }
                        className="w-full accent-[#0F766E] cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 rounded-b-xl">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={addLine}
              disabled={workloads.length >= 20}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] px-3.5 py-2 text-sm font-medium text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add workload line
            </button>
            <span className="text-xs text-[#64748B] tabular-nums">
              {workloads.length} of 20 lines
            </span>
          </div>

          <button
            type="button"
            onClick={onCalculateClick}
            className="rounded-lg bg-[#0F172A] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E293B] transition-colors cursor-pointer whitespace-nowrap"
          >
            Jump to savings breakdown
          </button>
        </div>
      </div>
    </section>
  );
}
