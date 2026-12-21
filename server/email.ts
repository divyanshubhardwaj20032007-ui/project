import type { PrivateReportRecord } from '../shared/types';
import type { PriceWatchRecord } from './storage';

export interface EmailDispatchResult {
  dispatched: boolean;
  provider: 'resend' | 'postmark' | 'ses' | 'noop';
  note: string;
}

export interface EmailAdapter {
  sendReportSaved(record: PrivateReportRecord, publicUrl: string): Promise<EmailDispatchResult>;
  sendPriceWatchConfirmed(record: PriceWatchRecord): Promise<EmailDispatchResult>;
}

function formatUsd(n: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(n);
}

/**
 * Resend API adapter (server-side only via RESEND_API_KEY).
 */
class ResendEmailAdapter implements EmailAdapter {
  private readonly apiKey: string;
  private readonly from: string;

  constructor(apiKey: string, from: string) {
    this.apiKey = apiKey;
    this.from = from;
  }

  async sendReportSaved(record: PrivateReportRecord, publicUrl: string): Promise<EmailDispatchResult> {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.from,
        to: [record.email],
        subject: `Your Meterline LLM cost report — ${formatUsd(record.report.totalMonthlySavings)}/mo potential savings`,
        text: `Your Meterline report is ready.\n\nCurrent monthly spend: ${formatUsd(record.report.currentMonthlySpend)}\nOptimized monthly spend: ${formatUsd(record.report.optimizedMonthlySpend)}\nEstimated annual savings: ${formatUsd(record.report.annualSavings)}\n\nPublic shareable link (email & company stripped): ${publicUrl}`,
      }),
    });
    if (!res.ok) {
      throw new Error(`Resend HTTP ${res.status}`);
    }
    return { dispatched: true, provider: 'resend', note: 'Report email sent via Resend.' };
  }

  async sendPriceWatchConfirmed(record: PriceWatchRecord): Promise<EmailDispatchResult> {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.from,
        to: [record.email],
        subject: 'Meterline price-drop watch enabled for your stack',
        text: `You are subscribed to price-drop alerts for ${record.workloads.length} workload line(s). We will email you when provider list prices drop meaningfully for your stack.`,
      }),
    });
    if (!res.ok) {
      throw new Error(`Resend HTTP ${res.status}`);
    }
    return { dispatched: true, provider: 'resend', note: 'Confirmation sent via Resend.' };
  }
}

/**
 * Postmark API adapter (server-side only via POSTMARK_SERVER_TOKEN).
 */
class PostmarkEmailAdapter implements EmailAdapter {
  private readonly serverToken: string;
  private readonly from: string;

  constructor(serverToken: string, from: string) {
    this.serverToken = serverToken;
    this.from = from;
  }

  async sendReportSaved(record: PrivateReportRecord, publicUrl: string): Promise<EmailDispatchResult> {
    const res = await fetch('https://api.postmarkapp.com/email', {
      method: 'POST',
      headers: {
        'X-Postmark-Server-Token': this.serverToken,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        From: this.from,
        To: record.email,
        Subject: `Your Meterline LLM cost report — ${formatUsd(record.report.totalMonthlySavings)}/mo potential savings`,
        TextBody: `Current: ${formatUsd(record.report.currentMonthlySpend)}/mo\nOptimized: ${formatUsd(record.report.optimizedMonthlySpend)}/mo\nAnnual savings: ${formatUsd(record.report.annualSavings)}\n\nPublic link: ${publicUrl}`,
      }),
    });
    if (!res.ok) {
      throw new Error(`Postmark HTTP ${res.status}`);
    }
    return { dispatched: true, provider: 'postmark', note: 'Report email sent via Postmark.' };
  }

  async sendPriceWatchConfirmed(record: PriceWatchRecord): Promise<EmailDispatchResult> {
    const res = await fetch('https://api.postmarkapp.com/email', {
      method: 'POST',
      headers: {
        'X-Postmark-Server-Token': this.serverToken,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        From: this.from,
        To: record.email,
        Subject: 'Meterline price-drop watch enabled',
        TextBody: `We saved your price-drop watch for ${record.workloads.length} workload line(s).`,
      }),
    });
    if (!res.ok) {
      throw new Error(`Postmark HTTP ${res.status}`);
    }
    return { dispatched: true, provider: 'postmark', note: 'Confirmation sent via Postmark.' };
  }
}

/**
 * Safe default no-op hook when no transactional email provider key is set.
 * Keeps report saving and public link generation functional without leaking PII to logs.
 */
class NoopEmailAdapter implements EmailAdapter {
  async sendReportSaved(): Promise<EmailDispatchResult> {
    return {
      dispatched: false,
      provider: 'noop',
      note: 'Report saved. Configure RESEND_API_KEY or POSTMARK_SERVER_TOKEN to send automatic emails.',
    };
  }

  async sendPriceWatchConfirmed(): Promise<EmailDispatchResult> {
    return {
      dispatched: false,
      provider: 'noop',
      note: 'Price-drop alert registered. Connect an email provider key to enable outbound delivery.',
    };
  }
}

export function getEmailAdapter(): EmailAdapter {
  const provider = (process.env.EMAIL_PROVIDER ?? 'noop').toLowerCase();
  const from = process.env.EMAIL_FROM || 'reports@meterline.example';

  if (provider === 'resend' && process.env.RESEND_API_KEY) {
    return new ResendEmailAdapter(process.env.RESEND_API_KEY, from);
  }
  if (provider === 'postmark' && process.env.POSTMARK_SERVER_TOKEN) {
    return new PostmarkEmailAdapter(process.env.POSTMARK_SERVER_TOKEN, from);
  }
  return new NoopEmailAdapter();
}
