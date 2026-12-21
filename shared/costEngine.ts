import { CATALOG_SNAPSHOT_DATE, MODEL_CATALOG, getModelOrDefault } from './models';
import {
  EfficiencyStatus,
  LeverBreakdown,
  LineCostResult,
  ModelOptionEstimate,
  ModelSpec,
  OptimizationReport,
  QUALITY_SHORT_LABELS,
  QualityRequirement,
  TASK_LABELS,
  TaskType,
  WorkloadLine,
} from './types';

/**
 * Explicit, non-overlapping optimization order:
 *   a) Model downgrade       — cheapest eligible model meeting (taskType, qualityRequirement)
 *   b) Prompt caching        — repeated prefix share of INPUT tokens on the active model ONLY
 *   c) Batch pricing         — batchable share % of the POST-CACHING residual spend
 *   d) Routing split         — easy-traffic % moved from active model to cheapest capable small model
 *                              (measured strictly on post-caching, post-batch effective unit cost;
 *                              disabled when qualityRequirement === "frontier")
 *   e) Meterline committed   — flat 20% discount off the remaining spend after Steps A–D
 *
 * Invariant guaranteed by construction for every line and for the total report:
 *   baseline - optimized === downgrade + caching + batch + routing + meterlineCommitted
 */

export const METERLINE_COMMITTED_DISCOUNT = 0.2;

export const CACHE_HIT_EFFICIENCY_STANDARD = 0.95;
export const CACHE_HIT_EFFICIENCY_LOW_VOLUME = 0.5;
export const CACHE_VOLUME_THRESHOLD = 100;

export const EASY_ROUTE_SHARE_BY_TASK: Record<TaskType, number> = {
  classification: 0.65,
  summarisation: 0.4,
  rag: 0.4,
  chat: 0.35,
  code: 0.25,
  agentic: 0.2,
};

export const LEVER_METHODOLOGY = [
  {
    key: 'downgrade' as const,
    step: 'A',
    title: 'Model downgrade',
    summary:
      'Switch from your current model to the lowest-cost model that satisfies your task and quality requirement. Never upgrades a line that is already cheaper.',
  },
  {
    key: 'caching' as const,
    step: 'B',
    title: 'Prompt caching',
    summary:
      'Applied only to the repeated prefix share of input tokens on the model selected in Step A, and only when that model supports prefix caching (95% assumed hit rate above 100 req/mo).',
  },
  {
    key: 'batch' as const,
    step: 'C',
    title: 'Batch pricing',
    summary:
      'Applied only to the batchable share of the remaining spend after Step B, preventing double-counting of already-discounted cached input tokens.',
  },
  {
    key: 'routing' as const,
    step: 'D',
    title: 'Routing split',
    summary:
      'For non-frontier workloads on flagship or mid-tier models, routes the easy traffic share to the cheapest capable small model using post-caching, post-batch residual cost.',
  },
  {
    key: 'meterlineCommitted' as const,
    step: 'E',
    title: 'Meterline committed capacity',
    summary:
      'Flat 20% off remaining spend after Steps A–D, labeled separately so self-serve provider savings and committed capacity discounts stay distinct.',
  },
];

export function computeBaseListCost(
  model: ModelSpec,
  inputTokens: number,
  outputTokens: number,
): number {
  return (inputTokens / 1_000_000) * model.inputPer1M + (outputTokens / 1_000_000) * model.outputPer1M;
}

export function computeCachingSavings(
  model: ModelSpec,
  inputTokens: number,
  requestsPerMonth: number,
  repeatedPrefixSharePct: number,
): number {
  if (!model.supportsCaching || repeatedPrefixSharePct <= 0 || model.cacheReadDiscount <= 0) {
    return 0;
  }
  const hitFactor =
    requestsPerMonth >= CACHE_VOLUME_THRESHOLD
      ? CACHE_HIT_EFFICIENCY_STANDARD
      : CACHE_HIT_EFFICIENCY_LOW_VOLUME;
  const cachedInputTokens = inputTokens * (repeatedPrefixSharePct / 100) * hitFactor;
  return (cachedInputTokens / 1_000_000) * model.inputPer1M * model.cacheReadDiscount;
}

export function computeEffectiveAfterCachingAndBatch(
  model: ModelSpec,
  inputTokens: number,
  outputTokens: number,
  requestsPerMonth: number,
  repeatedPrefixSharePct: number,
  batchableSharePct: number,
): { base: number; afterCaching: number; afterBatch: number; cachingSavings: number; batchSavings: number } {
  const base = computeBaseListCost(model, inputTokens, outputTokens);
  const cachingSavings = Math.min(
    base,
    computeCachingSavings(model, inputTokens, requestsPerMonth, repeatedPrefixSharePct),
  );
  const afterCaching = Math.max(0, base - cachingSavings);
  const batchSavings =
    model.supportsBatch && batchableSharePct > 0
      ? afterCaching * (batchableSharePct / 100) * model.batchDiscount
      : 0;
  const afterBatch = Math.max(0, afterCaching - batchSavings);
  return { base, afterCaching, afterBatch, cachingSavings, batchSavings };
}

export function modelMeetsQuality(
  model: ModelSpec,
  taskType: TaskType,
  quality: QualityRequirement,
): boolean {
  return model.capableTasks[taskType]?.includes(quality) ?? false;
}

function findCheapestEligibleModel(
  line: WorkloadLine,
  inputTokens: number,
  outputTokens: number,
): ModelSpec {
  const current = getModelOrDefault(line.modelId);
  const candidates = MODEL_CATALOG.filter((m) =>
    modelMeetsQuality(m, line.taskType, line.qualityRequirement),
  );
  if (candidates.length === 0) {
    return current;
  }

  // Evaluate strictly on base list cost so Step A isolates model downgrade
  // without leaking caching/batch assumptions into downgrade math.
  let best = current;
  let bestCost = computeBaseListCost(current, inputTokens, outputTokens);

  for (const candidate of candidates) {
    const candidateCost = computeBaseListCost(candidate, inputTokens, outputTokens);
    if (candidateCost < bestCost - 1e-9) {
      best = candidate;
      bestCost = candidateCost;
    }
  }
  return best;
}

function findCheapestSmallModelForTask(
  line: WorkloadLine,
  inputTokens: number,
  outputTokens: number,
): ModelSpec | null {
  // Routing uses small models capable of handling easy subsets of the task
  const smallCandidates = MODEL_CATALOG.filter(
    (m) => m.tier === 'small' && (m.capableTasks[line.taskType]?.length ?? 0) > 0,
  );
  if (smallCandidates.length === 0) {
    return null;
  }

  let best: ModelSpec | null = null;
  let bestCost = Number.POSITIVE_INFINITY;
  for (const candidate of smallCandidates) {
    const est = computeEffectiveAfterCachingAndBatch(
      candidate,
      inputTokens,
      outputTokens,
      line.requestsPerMonth,
      line.repeatedPrefixSharePct,
      line.batchableSharePct,
    ).afterBatch;
    if (est < bestCost) {
      best = candidate;
      bestCost = est;
    }
  }
  return best;
}

function buildTopOptions(
  line: WorkloadLine,
  current: ModelSpec,
  inputTokens: number,
  outputTokens: number,
): ModelOptionEstimate[] {
  const currentBase = computeBaseListCost(current, inputTokens, outputTokens);

  const scored: ModelOptionEstimate[] = MODEL_CATALOG.map((model) => {
    const meetsQuality = modelMeetsQuality(model, line.taskType, line.qualityRequirement);
    const est = computeEffectiveAfterCachingAndBatch(
      model,
      inputTokens,
      outputTokens,
      line.requestsPerMonth,
      line.repeatedPrefixSharePct,
      line.batchableSharePct,
    ).afterBatch;

    return {
      modelId: model.id,
      modelName: model.name,
      provider: model.provider,
      providerLabel: model.providerLabel,
      tier: model.tier,
      estimatedMonthlyCost: roundCurrency(est),
      deltaVsCurrent: roundCurrency(est - currentBase),
      meetsQuality,
      supportsCaching: model.supportsCaching,
      supportsBatch: model.supportsBatch,
      tradeoffNote: model.tradeoffNote,
    };
  });

  // Prioritize models that meet quality, sorted cheapest-first
  const eligible = scored
    .filter((o) => o.meetsQuality)
    .sort((a, b) => a.estimatedMonthlyCost - b.estimatedMonthlyCost);

  if (eligible.length >= 3) {
    return eligible.slice(0, 3);
  }

  // Fallback fill with closest non-eligible cheapest options (marked meetsQuality: false)
  const rest = scored
    .filter((o) => !o.meetsQuality)
    .sort((a, b) => a.estimatedMonthlyCost - b.estimatedMonthlyCost);
  return [...eligible, ...rest].slice(0, 3);
}

function buildRecommendationCopy(params: {
  line: WorkloadLine;
  current: ModelSpec;
  target: ModelSpec;
  smallModel: ModelSpec | null;
  easySharePct: number;
  levers: LeverBreakdown;
  selfServeSavings: number;
}): { recommendedChange: string; reason: string } {
  const { line, current, target, smallModel, easySharePct, levers, selfServeSavings } = params;
  const actions: string[] = [];

  if (target.id !== current.id) {
    actions.push(`Switch to ${target.name}`);
  } else {
    actions.push(`Keep ${current.name}`);
  }
  if (levers.caching >= 1) {
    actions.push('enable prompt caching');
  }
  if (levers.batch >= 1) {
    actions.push(`batch ${Math.round(line.batchableSharePct)}%`);
  }
  if (levers.routing >= 1 && smallModel && easySharePct > 0) {
    actions.push(`route ${easySharePct}% easy traffic to ${smallModel.name}`);
  }

  const recommendedChange =
    actions.length === 1 && target.id === current.id
      ? `Keep ${current.name}`
      : actions[0] + (actions.length > 1 ? ` + ${actions.slice(1).join(', ')}` : '');

  const qualityLabel = QUALITY_SHORT_LABELS[line.qualityRequirement].toLowerCase();
  const taskLabel = TASK_LABELS[line.taskType].toLowerCase();

  let reason: string;
  if (selfServeSavings < 1) {
    reason = `${current.name} is already the lowest-cost fit for ${qualityLabel} ${taskLabel} under your current caching and batch settings.`;
  } else if (target.id !== current.id && levers.downgrade >= levers.caching && levers.downgrade >= levers.batch && levers.downgrade >= levers.routing) {
    reason = `${target.name} meets ${qualityLabel} requirements for ${taskLabel} at lower per-token list pricing than ${current.name}.`;
  } else if (levers.caching >= levers.batch && levers.caching >= levers.routing && levers.caching > 0) {
    reason = `Your ${Math.round(line.repeatedPrefixSharePct)}% repeated prefix makes prompt caching on ${target.name} the largest non-overlapping lever.`;
  } else if (levers.batch >= levers.routing && levers.batch > 0) {
    reason = `Moving ${Math.round(line.batchableSharePct)}% async volume to 24h batch cuts post-caching spend by ${Math.round(target.batchDiscount * 100)}%.`;
  } else if (smallModel && levers.routing > 0) {
    reason = `Routing the ${easySharePct}% straightforward slice of ${taskLabel} traffic to ${smallModel.name} preserves quality on harder prompts.`;
  } else {
    reason = `Combining model selection with available provider discounts reduces list spend without lowering your ${qualityLabel} bar.`;
  }

  return { recommendedChange, reason };
}

export function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

export function analyzeWorkloadLine(line: WorkloadLine): LineCostResult {
  const current = getModelOrDefault(line.modelId);
  const inputTokens = line.requestsPerMonth * line.avgInputTokens;
  const outputTokens = line.requestsPerMonth * line.avgOutputTokens;

  // Baseline list cost
  const baseline = computeBaseListCost(current, inputTokens, outputTokens);

  // Step A: Model downgrade
  const target = findCheapestEligibleModel(line, inputTokens, outputTokens);
  const targetBase = computeBaseListCost(target, inputTokens, outputTokens);
  const downgradeSavings = Math.max(0, baseline - targetBase);
  const costAfterDowngrade = Math.max(0, baseline - downgradeSavings);

  // Step B & Step C: Caching then Batch (non-overlapping on target model)
  const targetAdjusted = computeEffectiveAfterCachingAndBatch(
    target,
    inputTokens,
    outputTokens,
    line.requestsPerMonth,
    line.repeatedPrefixSharePct,
    line.batchableSharePct,
  );
  const cachingSavings = targetAdjusted.cachingSavings;
  const costAfterCaching = targetAdjusted.afterCaching;
  const batchSavings = targetAdjusted.batchSavings;
  const costAfterBatch = targetAdjusted.afterBatch;

  // Step D: Routing split (only non-frontier workloads currently on flagship/mid models)
  let routingSavings = 0;
  let routingSmallModel: ModelSpec | null = null;
  let routingEasySharePct = 0;
  if (line.qualityRequirement !== 'frontier' && target.tier !== 'small') {
    const candidateSmall = findCheapestSmallModelForTask(line, inputTokens, outputTokens);
    if (candidateSmall && candidateSmall.id !== target.id) {
      const smallAdjusted = computeEffectiveAfterCachingAndBatch(
        candidateSmall,
        inputTokens,
        outputTokens,
        line.requestsPerMonth,
        line.repeatedPrefixSharePct,
        line.batchableSharePct,
      );
      if (smallAdjusted.afterBatch < costAfterBatch - 1e-6) {
        const easyShare = EASY_ROUTE_SHARE_BY_TASK[line.taskType];
        routingSavings = (costAfterBatch - smallAdjusted.afterBatch) * easyShare;
        routingSmallModel = candidateSmall;
        routingEasySharePct = Math.round(easyShare * 100);
      }
    }
  }
  const costAfterRouting = Math.max(0, costAfterBatch - routingSavings);

  // Step E: Meterline committed capacity (flat 20% off remaining spend)
  const meterlineSavings = costAfterRouting * METERLINE_COMMITTED_DISCOUNT;
  const optimized = Math.max(0, costAfterRouting - meterlineSavings);

  const levers: LeverBreakdown = {
    downgrade: downgradeSavings,
    caching: cachingSavings,
    batch: batchSavings,
    routing: routingSavings,
    meterlineCommitted: meterlineSavings,
  };

  const selfServeSavings = baseline - costAfterRouting;
  const totalSavings = baseline - optimized;
  const savingsPct = baseline > 0 ? (totalSavings / baseline) * 100 : 0;

  const { recommendedChange, reason } = buildRecommendationCopy({
    line,
    current,
    target,
    smallModel: routingSmallModel,
    easySharePct: routingEasySharePct,
    levers,
    selfServeSavings,
  });

  const topOptions = buildTopOptions(line, current, inputTokens, outputTokens);

  return {
    lineId: line.id,
    label: line.label,
    taskType: line.taskType,
    qualityRequirement: line.qualityRequirement,
    requestsPerMonth: line.requestsPerMonth,
    avgInputTokens: line.avgInputTokens,
    avgOutputTokens: line.avgOutputTokens,
    repeatedPrefixSharePct: line.repeatedPrefixSharePct,
    batchableSharePct: line.batchableSharePct,
    currentModelId: current.id,
    currentModelName: current.name,
    currentProviderLabel: current.providerLabel,
    recommendedModelId: target.id,
    recommendedModelName: target.name,
    recommendedProviderLabel: target.providerLabel,
    routingSmallModelName: routingSmallModel?.name ?? null,
    routingEasySharePct,
    baselineMonthlyCost: baseline,
    costAfterDowngrade,
    costAfterCaching,
    costAfterBatch,
    costAfterRouting,
    optimizedMonthlyCost: optimized,
    selfServeMonthlyCost: costAfterRouting,
    levers,
    totalMonthlySavings: totalSavings,
    selfServeMonthlySavings: selfServeSavings,
    savingsPct,
    recommendedChange,
    reason,
    topOptions,
  };
}

export function classifyEfficiency(totalMonthlySavings: number): EfficiencyStatus {
  if (totalMonthlySavings > 1000) return 'high_savings';
  if (totalMonthlySavings < 50) return 'already_efficient';
  return 'moderate_savings';
}

export function optimizeWorkloads(workloads: WorkloadLine[]): OptimizationReport {
  const lines = workloads.map(analyzeWorkloadLine);

  const currentMonthlySpend = lines.reduce((sum, l) => sum + l.baselineMonthlyCost, 0);
  const selfServeMonthlySpend = lines.reduce((sum, l) => sum + l.selfServeMonthlyCost, 0);
  const optimizedMonthlySpend = lines.reduce((sum, l) => sum + l.optimizedMonthlyCost, 0);

  const levers: LeverBreakdown = lines.reduce(
    (acc, l) => ({
      downgrade: acc.downgrade + l.levers.downgrade,
      caching: acc.caching + l.levers.caching,
      batch: acc.batch + l.levers.batch,
      routing: acc.routing + l.levers.routing,
      meterlineCommitted: acc.meterlineCommitted + l.levers.meterlineCommitted,
    }),
    { downgrade: 0, caching: 0, batch: 0, routing: 0, meterlineCommitted: 0 },
  );

  const selfServeMonthlySavings = currentMonthlySpend - selfServeMonthlySpend;
  const totalMonthlySavings = currentMonthlySpend - optimizedMonthlySpend;
  const totalSavingsPct = currentMonthlySpend > 0 ? (totalMonthlySavings / currentMonthlySpend) * 100 : 0;

  const providerSet = new Set<string>();
  for (const w of workloads) {
    providerSet.add(getModelOrDefault(w.modelId).providerLabel);
  }

  return {
    catalogSnapshotDate: CATALOG_SNAPSHOT_DATE,
    currency: 'USD',
    currentMonthlySpend,
    selfServeMonthlySpend,
    optimizedMonthlySpend,
    selfServeMonthlySavings,
    totalMonthlySavings,
    annualSavings: totalMonthlySavings * 12,
    selfServeAnnualSavings: selfServeMonthlySavings * 12,
    totalSavingsPct,
    levers,
    efficiencyStatus: classifyEfficiency(totalMonthlySavings),
    lines,
    providerMix: Array.from(providerSet),
  };
}
