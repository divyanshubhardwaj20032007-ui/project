import { useState } from 'react';
import { AlertCircle, ArrowRight, Check, Loader2, Trash2 } from 'lucide-react';
import { MODEL_CATALOG, getModelsByProvider } from '../../shared/models';
import { INTAKE_EXAMPLES } from '../../shared/presets';
import {
  ExtractedWorkloadDraft,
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
import { parsePlainEnglishIntake } from '../lib/api';

interface IntakeSectionProps {
  onApplyDrafts: (lines: WorkloadLine[]) => void;
  onSkipToManual: () => void;
}

const MAX_INTAKE_CHARS = 2000;

export function IntakeSection({ onApplyDrafts, onSkipToManual }: IntakeSectionProps) {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<ExtractedWorkloadDraft[] | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (trimmed.length < 10) {
      setErrorMessage('Describe at least one workload (minimum 10 characters), or jump straight to the manual editor.');
      return;
    }

    setLoading(true);
    setErrorMessage(null);
    const result = await parsePlainEnglishIntake(trimmed);
    setLoading(false);

    if (!result.ok) {
      setErrorMessage(result.message);
      setDrafts(null);
      if (result.fallback) {
        // Keep the message visible while offering immediate jump to manual editor
        onSkipToManual();
      }
      return;
    }

    setDrafts(result.workloads);
  };

  const updateDraft = (index: number, patch: Partial<ExtractedWorkloadDraft>) => {
    setDrafts((prev) => {
      if (!prev) return prev;
      return prev.map((d, i) => {
        if (i !== index) return d;
        const next = { ...d, ...patch };
        if (patch.provider && patch.provider !== d.provider) {
          const models = getModelsByProvider(patch.provider);
          if (models.length > 0) {
            next.modelId = models[0].id;
          }
        }
        // Once the user edits a field, remove it from the inferred list
        const editedKeys = Object.keys(patch) as Array<keyof WorkloadLine>;
        next.inferredFields = d.inferredFields.filter((f) => !editedKeys.includes(f));
        return next;
      });
    });
  };

  const removeDraft = (index: number) => {
    setDrafts((prev) => {
      if (!prev) return prev;
      const next = prev.filter((_, i) => i !== index);
      return next.length > 0 ? next : null;
    });
  };

  const handleApply = () => {
    if (!drafts || drafts.length === 0) return;
    const cleanLines: WorkloadLine[] = drafts.map(({ inferredFields: _i, confidenceNote: _c, ...line }) => line);
    onApplyDrafts(cleanLines);
    setDrafts(null);
  };

  const isInferred = (draft: ExtractedWorkloadDraft, field: keyof WorkloadLine) =>
    draft.inferredFields.includes(field);

  return (
    <section
      aria-labelledby="intake-heading"
      className="border-b border-[#E2E8F0] bg-[#FFFFFF]"
    >
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
          <div>
            <h2 id="intake-heading" className="text-lg font-semibold text-[#0F172A]">
              Describe your stack in plain English
            </h2>
            <p className="mt-1 text-sm text-[#475569]">
              Optional shortcut: extracts structured workloads for your review before any cost math runs.
            </p>
          </div>
          <span className="text-xs text-[#64748B] whitespace-nowrap shrink-0">
            Validated server-side · No cost math uses an LLM
          </span>
        </div>

        <form onSubmit={handleSubmit} className="mt-5">
          <label htmlFor="plain-english-intake" className="sr-only">
            Describe your LLM workloads in plain English
          </label>
          <textarea
            id="plain-english-intake"
            rows={3}
            maxLength={MAX_INTAKE_CHARS}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="We run a support bot on GPT-4-class models, about 40k chats a month, long system prompt, and a nightly job that tags 200k tickets."
            className="w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:border-[#0F766E] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 transition-colors"
          />

          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64748B]">
              <span>Try an example:</span>
              {INTAKE_EXAMPLES.map((example, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setText(example);
                    setErrorMessage(null);
                  }}
                  className="text-[#0F766E] hover:text-[#115E59] hover:underline underline-offset-2 whitespace-nowrap cursor-pointer"
                >
                  {idx === 0 ? 'Support + tagging' : idx === 1 ? 'Opus code + RAG' : 'Mistral + Llama'}
                </button>
              ))}
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {text.length}/{MAX_INTAKE_CHARS}
              </span>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={onSkipToManual}
                className="text-sm font-medium text-[#475569] hover:text-[#0F172A] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
              >
                Use manual editor
              </button>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-sm font-medium text-white hover:bg-[#115E59] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Extracting...
                  </>
                ) : (
                  <>
                    Extract workloads
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] px-4 py-3 text-sm text-[#92400E]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
            <p>{errorMessage}</p>
          </div>
        )}

        {drafts && drafts.length > 0 && (
          <div className="mt-6 border-t border-[#E2E8F0] pt-6">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#0F172A]">
                  Review extracted workloads before calculating
                </h3>
                <p className="mt-0.5 text-sm text-[#475569]">
                  Fields marked <span className="font-medium text-[#B45309]">Inferred</span> were estimated from your description. Edit any field to remove the flag.
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setDrafts(null)}
                  className="text-sm font-medium text-[#64748B] hover:text-[#0F172A] cursor-pointer whitespace-nowrap"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={handleApply}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E293B] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Apply {drafts.length} {drafts.length === 1 ? 'line' : 'lines'} & calculate
                </button>
              </div>
            </div>

            <div className="mt-4 divide-y divide-[#E2E8F0] border-t border-b border-[#E2E8F0]">
              {drafts.map((draft, idx) => {
                const providerModels = getModelsByProvider(draft.provider);
                const modelOptions = providerModels.length > 0 ? providerModels : MODEL_CATALOG;

                return (
                  <div key={draft.id} className="py-5">
                    <div className="mb-3 flex items-center justify-between gap-4">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="text-xs font-medium text-[#64748B] tabular-nums">
                          Line {idx + 1}
                        </span>
                        <span className="text-xs text-[#64748B]">{draft.confidenceNote}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeDraft(idx)}
                        aria-label={`Remove extracted line ${draft.label}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#64748B] hover:text-[#B91C1C] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Remove
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                      <div>
                        <label className="mb-1 flex items-center justify-between text-xs font-medium text-[#475569]">
                          <span>Workload name</span>
                          {isInferred(draft, 'label') && (
                            <span className="font-normal text-[#B45309]">Inferred</span>
                          )}
                        </label>
                        <input
                          type="text"
                          value={draft.label}
                          onChange={(e) => updateDraft(idx, { label: e.target.value })}
                          className="w-full rounded-md border border-[#CBD5E1] px-3 py-1.5 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1 flex items-center justify-between text-xs font-medium text-[#475569]">
                          <span>Provider</span>
                          {isInferred(draft, 'provider') && (
                            <span className="font-normal text-[#B45309]">Inferred</span>
                          )}
                        </label>
                        <select
                          value={draft.provider}
                          onChange={(e) => updateDraft(idx, { provider: e.target.value as ProviderId })}
                          className="w-full rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                        >
                          {PROVIDER_IDS.map((p) => (
                            <option key={p} value={p}>
                              {PROVIDER_LABELS[p]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 flex items-center justify-between text-xs font-medium text-[#475569]">
                          <span>Model</span>
                          {isInferred(draft, 'modelId') && (
                            <span className="font-normal text-[#B45309]">Inferred</span>
                          )}
                        </label>
                        <select
                          value={draft.modelId}
                          onChange={(e) => updateDraft(idx, { modelId: e.target.value })}
                          className="w-full rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                        >
                          {modelOptions.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 flex items-center justify-between text-xs font-medium text-[#475569]">
                          <span>Task type</span>
                          {isInferred(draft, 'taskType') && (
                            <span className="font-normal text-[#B45309]">Inferred</span>
                          )}
                        </label>
                        <select
                          value={draft.taskType}
                          onChange={(e) => updateDraft(idx, { taskType: e.target.value as TaskType })}
                          className="w-full rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                        >
                          {TASK_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {TASK_LABELS[t]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 flex items-center justify-between text-xs font-medium text-[#475569]">
                          <span>Quality bar</span>
                          {isInferred(draft, 'qualityRequirement') && (
                            <span className="font-normal text-[#B45309]">Inferred</span>
                          )}
                        </label>
                        <select
                          value={draft.qualityRequirement}
                          onChange={(e) =>
                            updateDraft(idx, { qualityRequirement: e.target.value as QualityRequirement })
                          }
                          className="w-full rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                        >
                          {QUALITY_REQUIREMENTS.map((q) => (
                            <option key={q} value={q}>
                              {QUALITY_LABELS[q]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 flex items-center justify-between text-xs font-medium text-[#475569]">
                          <span>Requests / mo</span>
                          {isInferred(draft, 'requestsPerMonth') && (
                            <span className="font-normal text-[#B45309]">Inferred</span>
                          )}
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={draft.requestsPerMonth}
                          onChange={(e) =>
                            updateDraft(idx, { requestsPerMonth: Math.max(1, Number(e.target.value) || 0) })
                          }
                          className="w-full rounded-md border border-[#CBD5E1] px-3 py-1.5 text-sm font-mono tabular-nums text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1 flex items-center justify-between text-xs font-medium text-[#475569]">
                          <span>Avg input tokens</span>
                          {isInferred(draft, 'avgInputTokens') && (
                            <span className="font-normal text-[#B45309]">Inferred</span>
                          )}
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={draft.avgInputTokens}
                          onChange={(e) =>
                            updateDraft(idx, { avgInputTokens: Math.max(1, Number(e.target.value) || 0) })
                          }
                          className="w-full rounded-md border border-[#CBD5E1] px-3 py-1.5 text-sm font-mono tabular-nums text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1 flex items-center justify-between text-xs font-medium text-[#475569]">
                          <span>Avg output tokens</span>
                          {isInferred(draft, 'avgOutputTokens') && (
                            <span className="font-normal text-[#B45309]">Inferred</span>
                          )}
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={draft.avgOutputTokens}
                          onChange={(e) =>
                            updateDraft(idx, { avgOutputTokens: Math.max(1, Number(e.target.value) || 0) })
                          }
                          className="w-full rounded-md border border-[#CBD5E1] px-3 py-1.5 text-sm font-mono tabular-nums text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1 flex items-center justify-between text-xs font-medium text-[#475569]">
                          <span>Repeated prefix %</span>
                          {isInferred(draft, 'repeatedPrefixSharePct') && (
                            <span className="font-normal text-[#B45309]">Inferred</span>
                          )}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={95}
                          value={draft.repeatedPrefixSharePct}
                          onChange={(e) =>
                            updateDraft(idx, {
                              repeatedPrefixSharePct: Math.min(95, Math.max(0, Number(e.target.value) || 0)),
                            })
                          }
                          className="w-full rounded-md border border-[#CBD5E1] px-3 py-1.5 text-sm font-mono tabular-nums text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1 flex items-center justify-between text-xs font-medium text-[#475569]">
                          <span>Batchable % (24h)</span>
                          {isInferred(draft, 'batchableSharePct') && (
                            <span className="font-normal text-[#B45309]">Inferred</span>
                          )}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={draft.batchableSharePct}
                          onChange={(e) =>
                            updateDraft(idx, {
                              batchableSharePct: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                            })
                          }
                          className="w-full rounded-md border border-[#CBD5E1] px-3 py-1.5 text-sm font-mono tabular-nums text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
