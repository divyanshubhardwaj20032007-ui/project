import { escapeXml } from './security';

export interface OgCardData {
  currentMonthly?: number;
  optimizedMonthly?: number;
  monthlySavings?: number;
  annualSavings?: number;
  savingsPct?: number;
  linesCount?: number;
  providersLabel?: string;
}

function fmtUsd(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(value)));
}

export function renderOgSvg(data: OgCardData): string {
  const hasNumbers =
    typeof data.monthlySavings === 'number' &&
    typeof data.currentMonthly === 'number' &&
    Number.isFinite(data.monthlySavings) &&
    Number.isFinite(data.currentMonthly);

  const savingsHeadline = hasNumbers
    ? `${fmtUsd(data.monthlySavings!)}/mo saved`
    : 'Cut LLM API spend honestly';

  const subline = hasNumbers
    ? `${fmtUsd(data.currentMonthly!)}/mo → ${fmtUsd(data.optimizedMonthly ?? 0)}/mo  ·  ${Math.round(data.savingsPct ?? 0)}% lower  ·  ${fmtUsd(data.annualSavings ?? (data.monthlySavings! * 12))}/yr`
    : 'Deterministic savings across OpenAI, Anthropic, Gemini, Mistral, DeepSeek, and Llama';

  const footerMeta = hasNumbers
    ? `${data.linesCount ?? 1} workload${(data.linesCount ?? 1) === 1 ? '' : 's'} · ${data.providersLabel || 'Multi-provider stack'} · Email & company stripped`
    : 'Model downgrade · Prompt caching · Batch pricing · Routing split · Committed capacity';

  const barRatio =
    hasNumbers && data.currentMonthly! > 0
      ? Math.max(0.06, Math.min(1, (data.optimizedMonthly ?? 0) / data.currentMonthly!))
      : 0.44;
  const barTotalWidth = 1040;
  const optimizedWidth = Math.round(barTotalWidth * barRatio);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#F8FAFC"/>
  <rect x="48" y="48" width="1104" height="534" rx="12" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="2"/>

  <!-- Subtle top accent rule -->
  <rect x="48" y="48" width="1104" height="6" rx="3" fill="#0F766E"/>

  <!-- Wordmark -->
  <text x="96" y="132" font-family="Plus Jakarta Sans, system-ui, -apple-system, sans-serif" font-size="30" font-weight="700" fill="#0F172A" letter-spacing="-0.5">Meterline</text>
  <text x="242" y="132" font-family="DM Sans, system-ui, -apple-system, sans-serif" font-size="22" font-weight="400" fill="#64748B">LLM Cost Optimizer</text>

  <!-- Primary headline -->
  <text x="96" y="278" font-family="Plus Jakarta Sans, system-ui, -apple-system, sans-serif" font-size="76" font-weight="700" fill="#0F172A" letter-spacing="-2">${escapeXml(savingsHeadline)}</text>

  <!-- Subline -->
  <text x="96" y="338" font-family="JetBrains Mono, ui-monospace, monospace" font-size="24" font-weight="500" fill="#0F766E">${escapeXml(subline)}</text>

  <!-- Spend comparison bar -->
  <text x="96" y="410" font-family="DM Sans, system-ui, -apple-system, sans-serif" font-size="16" font-weight="500" fill="#475569">Baseline monthly spend vs. optimized monthly spend (non-overlapping waterfall)</text>
  <rect x="96" y="428" width="${barTotalWidth}" height="28" rx="6" fill="#E2E8F0"/>
  <rect x="96" y="428" width="${optimizedWidth}" height="28" rx="6" fill="#0F766E"/>

  <!-- Divider & footer -->
  <line x1="96" y1="504" x2="1104" y2="504" stroke="#E2E8F0" stroke-width="1"/>
  <text x="96" y="544" font-family="DM Sans, system-ui, -apple-system, sans-serif" font-size="20" font-weight="400" fill="#475569">${escapeXml(footerMeta)}</text>
  <text x="1104" y="544" text-anchor="end" font-family="JetBrains Mono, ui-monospace, monospace" font-size="18" font-weight="500" fill="#64748B">meterline</text>
</svg>`;
}
