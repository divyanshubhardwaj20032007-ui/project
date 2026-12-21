import { z } from 'zod';

export const PROVIDER_IDS = [
  'openai',
  'anthropic',
  'google',
  'mistral',
  'deepseek',
  'llama_hosted',
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

export const TASK_TYPES = [
  'chat',
  'classification',
  'summarisation',
  'code',
  'rag',
  'agentic',
] as const;

export type TaskType = (typeof TASK_TYPES)[number];

export const QUALITY_REQUIREMENTS = [
  'frontier',
  'good_enough',
  'cheapest',
] as const;

export type QualityRequirement = (typeof QUALITY_REQUIREMENTS)[number];

export type ModelTier = 'flagship' | 'mid' | 'small';

export const TASK_LABELS: Record<TaskType, string> = {
  chat: 'Chat & Support',
  classification: 'Classification / Extraction',
  summarisation: 'Summarisation',
  code: 'Code Generation',
  rag: 'RAG / Q&A',
  agentic: 'Agentic / Multi-step',
};

export const QUALITY_LABELS: Record<QualityRequirement, string> = {
  frontier: 'Must stay frontier',
  good_enough: 'Good enough is fine',
  cheapest: 'Cheapest that works',
};

export const QUALITY_SHORT_LABELS: Record<QualityRequirement, string> = {
  frontier: 'Frontier',
  good_enough: 'Good enough',
  cheapest: 'Cheapest',
};

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google Gemini',
  mistral: 'Mistral',
  deepseek: 'DeepSeek',
  llama_hosted: 'Llama (Groq / Together)',
};

export const MODEL_TIER_LABELS: Record<ModelTier, string> = {
  flagship: 'Flagship',
  mid: 'Mid-tier',
  small: 'Small',
};

export interface ModelSpec {
  id: string;
  provider: ProviderId;
  providerLabel: string;
  hostLabel?: string;
  name: string;
  tier: ModelTier;
  inputPer1M: number;
  outputPer1M: number;
  contextWindowK: number;
  supportsCaching: boolean;
  cacheReadDiscount: number; // 0..1 fraction saved on cached input tokens
  cacheNote: string;
  supportsBatch: boolean;
  batchDiscount: number; // 0..1 fraction saved on batchable requests
  batchNote: string;
  capableTasks: Record<TaskType, QualityRequirement[]>; // which quality tiers this model satisfies
  tradeoffNote: string;
}

export const workloadLineSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().trim().min(1).max(80),
  provider: z.enum(PROVIDER_IDS),
  modelId: z.string().min(1).max(80),
  requestsPerMonth: z.number().finite().min(1).max(500_000_000),
  avgInputTokens: z.number().finite().min(1).max(2_000_000),
  avgOutputTokens: z.number().finite().min(1).max(200_000),
  taskType: z.enum(TASK_TYPES),
  qualityRequirement: z.enum(QUALITY_REQUIREMENTS),
  repeatedPrefixSharePct: z.number().finite().min(0).max(95),
  batchableSharePct: z.number().finite().min(0).max(100),
});

export type WorkloadLine = z.infer<typeof workloadLineSchema>;

export const workloadArraySchema = z.array(workloadLineSchema).min(1).max(20);

export interface ExtractedWorkloadDraft extends WorkloadLine {
  inferredFields: Array<keyof WorkloadLine>;
  confidenceNote: string;
}

export interface LeverBreakdown {
  downgrade: number;
  caching: number;
  batch: number;
  routing: number;
  meterlineCommitted: number;
}

export interface ModelOptionEstimate {
  modelId: string;
  modelName: string;
  provider: ProviderId;
  providerLabel: string;
  tier: ModelTier;
  estimatedMonthlyCost: number;
  deltaVsCurrent: number;
  meetsQuality: boolean;
  supportsCaching: boolean;
  supportsBatch: boolean;
  tradeoffNote: string;
}

export interface LineCostResult {
  lineId: string;
  label: string;
  taskType: TaskType;
  qualityRequirement: QualityRequirement;
  requestsPerMonth: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  repeatedPrefixSharePct: number;
  batchableSharePct: number;
  currentModelId: string;
  currentModelName: string;
  currentProviderLabel: string;
  recommendedModelId: string;
  recommendedModelName: string;
  recommendedProviderLabel: string;
  routingSmallModelName: string | null;
  routingEasySharePct: number;
  baselineMonthlyCost: number;
  costAfterDowngrade: number;
  costAfterCaching: number;
  costAfterBatch: number;
  costAfterRouting: number;
  optimizedMonthlyCost: number;
  selfServeMonthlyCost: number;
  levers: LeverBreakdown;
  totalMonthlySavings: number;
  selfServeMonthlySavings: number;
  savingsPct: number;
  recommendedChange: string;
  reason: string;
  topOptions: ModelOptionEstimate[];
}

export type EfficiencyStatus = 'high_savings' | 'moderate_savings' | 'already_efficient';

export interface OptimizationReport {
  catalogSnapshotDate: string;
  currency: 'USD';
  currentMonthlySpend: number;
  selfServeMonthlySpend: number;
  optimizedMonthlySpend: number;
  selfServeMonthlySavings: number;
  totalMonthlySavings: number;
  annualSavings: number;
  selfServeAnnualSavings: number;
  totalSavingsPct: number;
  levers: LeverBreakdown;
  efficiencyStatus: EfficiencyStatus;
  lines: LineCostResult[];
  providerMix: string[];
}

export const intakeRequestSchema = z.object({
  text: z.string().trim().min(10, 'Please enter at least 10 characters describing your workloads.').max(2000, 'Description must be 2,000 characters or fewer.'),
});

export const SPEND_BANDS = [
  'Under $500/mo',
  '$500 – $2,000/mo',
  '$2,000 – $10,000/mo',
  '$10,000 – $50,000/mo',
  '$50,000+/mo',
] as const;

export const saveReportRequestSchema = z.object({
  email: z.string().trim().email('Please enter a valid work email address.').max(160),
  companyName: z.string().trim().max(100).optional().or(z.literal('')),
  role: z.string().trim().max(80).optional().or(z.literal('')),
  spendBand: z.enum(SPEND_BANDS).optional().or(z.literal('')),
  wantsCall: z.boolean().optional(),
  workloads: workloadArraySchema,
});

export type SaveReportRequest = z.infer<typeof saveReportRequestSchema>;

export const priceWatchRequestSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').max(160),
  workloads: workloadArraySchema,
});

export type PriceWatchRequest = z.infer<typeof priceWatchRequestSchema>;

export interface PublicReportRecord {
  id: string;
  createdAt: string;
  workloads: WorkloadLine[];
  report: OptimizationReport;
}

export interface PrivateReportRecord extends PublicReportRecord {
  email: string;
  companyName?: string;
  role?: string;
  spendBand?: string;
  wantsCall: boolean;
}
