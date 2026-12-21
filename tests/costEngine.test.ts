import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeWorkloadLine, classifyEfficiency, optimizeWorkloads } from '../shared/costEngine';
import { MODEL_CATALOG } from '../shared/models';
import { SAMPLE_PRESETS } from '../shared/presets';
import { PROVIDER_IDS, WorkloadLine } from '../shared/types';

test('model catalog covers at least 6 providers with flagship, mid, and small options', () => {
  const providers = new Set(MODEL_CATALOG.map((m) => m.provider));
  for (const required of PROVIDER_IDS) {
    assert.ok(providers.has(required), `Missing provider: ${required}`);
  }
  assert.ok(MODEL_CATALOG.some((m) => m.tier === 'flagship'));
  assert.ok(MODEL_CATALOG.some((m) => m.tier === 'mid'));
  assert.ok(MODEL_CATALOG.some((m) => m.tier === 'small'));
});

test('non-overlapping waterfall invariant holds exactly for every preset', () => {
  for (const preset of SAMPLE_PRESETS) {
    const report = optimizeWorkloads(preset.lines);
    for (const line of report.lines) {
      const sumLevers =
        line.levers.downgrade +
        line.levers.caching +
        line.levers.batch +
        line.levers.routing +
        line.levers.meterlineCommitted;
      const diff = line.baselineMonthlyCost - line.optimizedMonthlyCost;
      assert.ok(
        Math.abs(sumLevers - diff) < 1e-6,
        `Line ${line.label} lever sum (${sumLevers}) != total delta (${diff})`,
      );
      assert.ok(line.levers.downgrade >= 0);
      assert.ok(line.levers.caching >= 0);
      assert.ok(line.levers.batch >= 0);
      assert.ok(line.levers.routing >= 0);
      assert.ok(line.levers.meterlineCommitted >= 0);
      assert.ok(line.topOptions.length === 3);
    }

    const totalSum =
      report.levers.downgrade +
      report.levers.caching +
      report.levers.batch +
      report.levers.routing +
      report.levers.meterlineCommitted;
    const totalDiff = report.currentMonthlySpend - report.optimizedMonthlySpend;
    assert.ok(Math.abs(totalSum - totalDiff) < 1e-6);
    assert.ok(Math.abs(report.annualSavings - totalDiff * 12) < 1e-6);
  }
});

test('caching and batch are strictly zero when active model does not support them', () => {
  const deepseekCodeLine: WorkloadLine = {
    id: 't-ds-code',
    label: 'DeepSeek code gen',
    provider: 'deepseek',
    modelId: 'deepseek-r1',
    requestsPerMonth: 10_000,
    avgInputTokens: 2000,
    avgOutputTokens: 200,
    taskType: 'code',
    qualityRequirement: 'frontier',
    repeatedPrefixSharePct: 80,
    batchableSharePct: 100,
  };
  const dsRes = analyzeWorkloadLine(deepseekCodeLine);
  assert.equal(dsRes.recommendedModelId, 'deepseek-r1');
  assert.ok(dsRes.levers.caching > 0, 'DeepSeek-R1 supports prefix caching');
  assert.equal(dsRes.levers.batch, 0, 'DeepSeek-R1 does not support batch pricing');
  assert.equal(dsRes.levers.routing, 0, 'Frontier requirement must disable routing split');

  const llamaChatLine: WorkloadLine = {
    id: 't-llama-no-cache',
    label: 'Llama chat',
    provider: 'llama_hosted',
    modelId: 'llama-3.3-70b-together',
    requestsPerMonth: 10_000,
    avgInputTokens: 2000,
    avgOutputTokens: 200,
    taskType: 'chat',
    qualityRequirement: 'frontier',
    repeatedPrefixSharePct: 80,
    batchableSharePct: 100,
  };
  const llamaRes = analyzeWorkloadLine(llamaChatLine);
  assert.equal(llamaRes.recommendedModelId, 'llama-3.3-70b-together');
  assert.equal(llamaRes.levers.caching, 0, 'Llama Together does not support prompt caching');
  assert.equal(llamaRes.levers.batch, 0, 'Llama Together does not support batch pricing');
  assert.equal(llamaRes.levers.routing, 0, 'Frontier requirement must disable routing split');
});

test('already efficient stack triggers honest already_efficient threshold under $50/mo', () => {
  const leanPreset = SAMPLE_PRESETS.find((p) => p.id === 'already-efficient');
  assert.ok(leanPreset);
  const report = optimizeWorkloads(leanPreset.lines);
  assert.ok(report.totalMonthlySavings < 50);
  assert.equal(report.efficiencyStatus, 'already_efficient');
});

test('high-volume preset triggers high_savings threshold above $1,000/mo', () => {
  const entPreset = SAMPLE_PRESETS.find((p) => p.id === 'enterprise-scale');
  assert.ok(entPreset);
  const report = optimizeWorkloads(entPreset.lines);
  assert.ok(report.totalMonthlySavings > 1000);
  assert.equal(report.efficiencyStatus, 'high_savings');
  assert.equal(classifyEfficiency(1500), 'high_savings');
  assert.equal(classifyEfficiency(300), 'moderate_savings');
  assert.equal(classifyEfficiency(12), 'already_efficient');
});
import { z } from 'zod';

const LlmExtractionSchema = z.object({
  workloads: z.array(
    z.object({
      label: z.string().min(1),
      provider: z.string().min(1),
      modelId: z.string().min(1),
      requestsPerMonth: z.number().nonnegative(),
      avgInputTokens: z.number().nonnegative(),
      avgOutputTokens: z.number().nonnegative(),
    }),
  ),
});

test('LLM schema validation accepts valid structured workload extraction output', () => {
  const validPayload = {
    workloads: [
      {
        label: 'Support Chatbot',
        provider: 'openai',
        modelId: 'gpt-4o',
        requestsPerMonth: 50000,
        avgInputTokens: 1200,
        avgOutputTokens: 300,
      },
    ],
  };
  const parsed = LlmExtractionSchema.safeParse(validPayload);
  assert.equal(parsed.success, true);
});

test('LLM schema validation rejects malformed output with negative tokens or missing fields', () => {
  const invalidPayload = {
    workloads: [
      {
        label: '',
        provider: 'openai',
        requestsPerMonth: -100,
        avgInputTokens: 'invalid-number',
      },
    ],
  };
  const parsed = LlmExtractionSchema.safeParse(invalidPayload);
  assert.equal(parsed.success, false);
});

test('cost-engine never double-counts savings when all optimization levers are maxed out', () => {
  const extremeLine: WorkloadLine = {
    id: 't-extreme-non-double-count',
    label: 'Maxed Levers Workload',
    provider: 'openai',
    modelId: 'gpt-4o',
    requestsPerMonth: 100_000,
    avgInputTokens: 4000,
    avgOutputTokens: 1000,
    taskType: 'classification',
    qualityRequirement: 'standard',
    repeatedPrefixSharePct: 100,
    batchableSharePct: 100,
  };
  const res = analyzeWorkloadLine(extremeLine);
  const sumLevers =
    res.levers.downgrade +
    res.levers.caching +
    res.levers.batch +
    res.levers.routing +
    res.levers.meterlineCommitted;
  const totalDelta = res.baselineMonthlyCost - res.optimizedMonthlyCost;
  assert.ok(Math.abs(sumLevers - totalDelta) < 1e-6, 'Levers must sum to exact delta without double-counting');
  assert.ok(res.optimizedMonthlyCost >= 0, 'Optimized cost cannot go below zero');
});

test('zero-request workload produces zero spend and zero savings', () => {
  const zeroLine: WorkloadLine = {
    id: 't-zero',
    label: 'Idle Service',
    provider: 'anthropic',
    modelId: 'claude-3-5-sonnet',
    requestsPerMonth: 0,
    avgInputTokens: 1000,
    avgOutputTokens: 200,
    taskType: 'chat',
    qualityRequirement: 'standard',
    repeatedPrefixSharePct: 50,
    batchableSharePct: 50,
  };
  const res = analyzeWorkloadLine(zeroLine);
  assert.equal(res.baselineMonthlyCost, 0);
  assert.equal(res.optimizedMonthlyCost, 0);
});
