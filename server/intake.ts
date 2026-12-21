import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { MODEL_CATALOG } from '../shared/models';
import {
  ExtractedWorkloadDraft,
  PROVIDER_IDS,
  QUALITY_REQUIREMENTS,
  TASK_TYPES,
  WorkloadLine,
  intakeRequestSchema,
} from '../shared/types';
import { getGeminiClient } from './gemini';
import { DailySpendLedger, SlidingWindowRateLimiter, getClientIp } from './security';

const INTAKE_MODEL = 'gemini-helium';
const INTAKE_TIMEOUT_MS = 12_000;
const ESTIMATED_INTAKE_COST_USD = 0.015; // conservative per-request worst-case budget reservation

// Rate limit: 12 plain-English parses per IP per 10 minutes
const intakeLimiter = new SlidingWindowRateLimiter(12, 10 * 60 * 1000);
const dailySpendLedger = new DailySpendLedger();

const VALID_MODEL_IDS = new Set(MODEL_CATALOG.map((m) => m.id));
const INFERABLE_FIELDS = [
  'label',
  'provider',
  'modelId',
  'requestsPerMonth',
  'avgInputTokens',
  'avgOutputTokens',
  'taskType',
  'qualityRequirement',
  'repeatedPrefixSharePct',
  'batchableSharePct',
] as const;

const llmDraftLineSchema = z.object({
  label: z.string().trim().min(1).max(80),
  provider: z.enum(PROVIDER_IDS),
  modelId: z.string().trim().min(1).max(80),
  requestsPerMonth: z.number().finite().min(1).max(500_000_000),
  avgInputTokens: z.number().finite().min(1).max(2_000_000),
  avgOutputTokens: z.number().finite().min(1).max(200_000),
  taskType: z.enum(TASK_TYPES),
  qualityRequirement: z.enum(QUALITY_REQUIREMENTS),
  repeatedPrefixSharePct: z.number().finite().min(0).max(95),
  batchableSharePct: z.number().finite().min(0).max(100),
  inferredFields: z.array(z.enum(INFERABLE_FIELDS)).default([]),
  confidenceNote: z.string().trim().max(240).default('Review inferred estimates before calculating.'),
});

const llmIntakeResponseSchema = z.object({
  workloads: z.array(llmDraftLineSchema).min(1).max(12),
});

const MODEL_LIST_FOR_PROMPT = MODEL_CATALOG.map(
  (m) => `${m.id} (${m.provider}, ${m.tier})`,
).join(', ');

const INTAKE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    workloads: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string', description: 'Short plain-English workload name.' },
          provider: {
            type: 'string',
            enum: [...PROVIDER_IDS],
          },
          modelId: {
            type: 'string',
            description: 'Closest matching model ID from the allowed catalog list.',
          },
          requestsPerMonth: { type: 'number' },
          avgInputTokens: { type: 'number' },
          avgOutputTokens: { type: 'number' },
          taskType: {
            type: 'string',
            enum: [...TASK_TYPES],
          },
          qualityRequirement: {
            type: 'string',
            enum: [...QUALITY_REQUIREMENTS],
          },
          repeatedPrefixSharePct: { type: 'number' },
          batchableSharePct: { type: 'number' },
          inferredFields: {
            type: 'array',
            items: { type: 'string', enum: [...INFERABLE_FIELDS] },
            description: 'Every field that was NOT explicitly stated by the user and had to be assumed.',
          },
          confidenceNote: {
            type: 'string',
            description: 'One short sentence explaining what was assumed for this line.',
          },
        },
        required: [
          'label',
          'provider',
          'modelId',
          'requestsPerMonth',
          'avgInputTokens',
          'avgOutputTokens',
          'taskType',
          'qualityRequirement',
          'repeatedPrefixSharePct',
          'batchableSharePct',
          'inferredFields',
          'confidenceNote',
        ],
      },
    },
  },
  required: ['workloads'],
};

const SYSTEM_INSTRUCTION = `You extract structured LLM workload specifications from a user's plain-English description.
Only output valid JSON matching the schema. Do NOT calculate costs or give optimization advice.

Allowed model IDs (must choose exact id and matching provider):
${MODEL_LIST_FOR_PROMPT}

Mapping guidance:
- "GPT-4-class" or "GPT-4" -> openai / gpt-4o
- "Claude Opus" -> anthropic / claude-opus-4
- "Claude Sonnet" / "Claude" -> anthropic / claude-sonnet-4
- "Gemini Pro" -> google / gemini-2.5-pro
- "Mistral Large" -> mistral / mistral-large-2
- "DeepSeek R1" -> deepseek / deepseek-r1
- "DeepSeek" -> deepseek / deepseek-v3
- "Llama 70B" / "Together" -> llama_hosted / llama-3.3-70b-together
- "Groq" -> llama_hosted / llama-3.3-70b-groq

Be honest about assumptions:
- Put EVERY field not explicitly stated in the text into "inferredFields".
- "long system prompt" implies repeatedPrefixSharePct around 55-70 and avgInputTokens around 2200-3500.
- "nightly job", "offline", "overnight", "digest", or "batch" implies batchableSharePct 80-100.
- "tagging", "classification", "extraction" implies taskType "classification" and qualityRequirement "cheapest" unless stated otherwise.
- Typical defaults when unstated: chat (2000 in / 320 out), classification (800 in / 80 out), summarisation (3000 in / 400 out), code (3500 in / 600 out), rag (3200 in / 300 out), agentic (3000 in / 500 out).`;

function normalizeDraftLine(raw: z.infer<typeof llmDraftLineSchema>): ExtractedWorkloadDraft {
  const validModel = VALID_MODEL_IDS.has(raw.modelId)
    ? MODEL_CATALOG.find((m) => m.id === raw.modelId)!
    : MODEL_CATALOG.find((m) => m.provider === raw.provider) ?? MODEL_CATALOG[0];

  const inferredSet = new Set<keyof WorkloadLine>(raw.inferredFields);
  if (validModel.id !== raw.modelId) {
    inferredSet.add('modelId');
    inferredSet.add('provider');
  }

  return {
    id: `draft-${crypto.randomBytes(4).toString('hex')}`,
    label: raw.label,
    provider: validModel.provider,
    modelId: validModel.id,
    requestsPerMonth: Math.round(raw.requestsPerMonth),
    avgInputTokens: Math.round(raw.avgInputTokens),
    avgOutputTokens: Math.round(raw.avgOutputTokens),
    taskType: raw.taskType,
    qualityRequirement: raw.qualityRequirement,
    repeatedPrefixSharePct: Math.round(raw.repeatedPrefixSharePct),
    batchableSharePct: Math.round(raw.batchableSharePct),
    inferredFields: Array.from(inferredSet),
    confidenceNote: raw.confidenceNote,
  };
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('INTAKE_TIMEOUT')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function handleIntakeRequest(req: Request, res: Response): Promise<void> {
  // 1. Validate request body strictly
  const parsed = intakeRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      fallback: false,
      reason: 'validation_error',
      message: parsed.error.issues[0]?.message ?? 'Invalid input description.',
    });
    return;
  }

  // 2. Per-IP sliding-window rate limiting
  const ip = getClientIp(req);
  const rate = intakeLimiter.check(ip);
  res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    res.status(429).json({
      ok: false,
      fallback: true,
      reason: 'rate_limited',
      message: `Too many parsing requests from your IP. Please try again in ${rate.retryAfterSec}s or enter your workloads directly below.`,
    });
    return;
  }

  // 3. Ensure server-side Gemini client is configured
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      ok: false,
      fallback: true,
      reason: 'llm_unavailable',
      message:
        'Plain-English parsing is temporarily unavailable because no API key is configured on the server. Use the manual workload editor below to run the exact cost calculator.',
    });
    return;
  }

  // 4. Enforce hard daily spend cap before invoking the LLM
  const budget = dailySpendLedger.tryReserve(ESTIMATED_INTAKE_COST_USD);
  if (!budget.allowed) {
    res.status(429).json({
      ok: false,
      fallback: true,
      reason: 'daily_cap_reached',
      message: `Today's free plain-English parsing cap ($${budget.capUsd.toFixed(2)}/day) has been reached. You can still use the full calculator manually below with zero limits.`,
    });
    return;
  }

  // 5. Call Gemini Interactions API with timeout & strict schema validation
  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: INTAKE_MODEL,
        input: parsed.data.text,
        system_instruction: SYSTEM_INSTRUCTION,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: INTAKE_JSON_SCHEMA,
        },
      }),
      INTAKE_TIMEOUT_MS,
    );

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({
        ok: false,
        fallback: true,
        reason: 'invalid_json',
        message:
          'The parser returned an empty response. Please enter your workload lines manually below.',
      });
      return;
    }

    let jsonValue: unknown;
    try {
      jsonValue = JSON.parse(rawText);
    } catch {
      res.status(502).json({
        ok: false,
        fallback: true,
        reason: 'invalid_json',
        message:
          'The parser returned malformed JSON that failed validation. Please review and enter your workloads in the manual editor below.',
      });
      return;
    }

    const validated = llmIntakeResponseSchema.safeParse(jsonValue);
    if (!validated.success) {
      res.status(502).json({
        ok: false,
        fallback: true,
        reason: 'schema_mismatch',
        message:
          'The extracted workload fields did not pass validation checks. Switched to the manual editor so no inaccurate numbers enter your estimate.',
      });
      return;
    }

    const drafts = validated.data.workloads.map(normalizeDraftLine);
    res.json({
      ok: true,
      workloads: drafts,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    if (message === 'INTAKE_TIMEOUT') {
      res.status(504).json({
        ok: false,
        fallback: true,
        reason: 'timeout',
        message:
          'Plain-English parsing timed out after 12 seconds. Please use the manual workload editor below.',
      });
      return;
    }

    // Release budget reservation when call failed before completing cleanly
    dailySpendLedger.release(ESTIMATED_INTAKE_COST_USD);
    console.error('[intake] Gemini intake error:', message);
    res.status(502).json({
      ok: false,
      fallback: true,
      reason: 'upstream_error',
      message:
        'Could not parse your description right now. Please enter or adjust your workloads directly in the manual editor below.',
    });
  }
}
