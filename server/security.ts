import type { Request } from 'express';

interface Bucket {
  timestamps: number[];
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private lastCleanup = Date.now();

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(key: string): { allowed: boolean; remaining: number; retryAfterSec: number } {
    const now = Date.now();
    this.maybeCleanup(now);

    const cutoff = now - this.windowMs;
    const existing = this.buckets.get(key);
    const timestamps = existing ? existing.timestamps.filter((t) => t > cutoff) : [];

    if (timestamps.length >= this.maxRequests) {
      const oldest = timestamps[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.buckets.set(key, { timestamps });
      return { allowed: false, remaining: 0, retryAfterSec };
    }

    timestamps.push(now);
    this.buckets.set(key, { timestamps });
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - timestamps.length),
      retryAfterSec: 0,
    };
  }

  private maybeCleanup(now: number): void {
    if (now - this.lastCleanup < this.windowMs) return;
    this.lastCleanup = now;
    const cutoff = now - this.windowMs;
    for (const [k, v] of this.buckets.entries()) {
      const kept = v.timestamps.filter((t) => t > cutoff);
      if (kept.length === 0) {
        this.buckets.delete(k);
      } else {
        this.buckets.set(k, { timestamps: kept });
      }
    }
  }
}

export function getClientIp(req: Request): string {
  // Rely on Express's req.ip (configured with app.set('trust proxy', 1))
  return req.ip || req.socket.remoteAddress || 'unknown';
}

/**
 * Conservative in-memory daily LLM spend cap ledger.
 * Reserves an estimated worst-case cost per call before invoking the upstream API
 * so concurrent requests cannot race past the daily ceiling.
 */
export class DailySpendLedger {
  private dayKey = this.currentDayKey();
  private reservedUsd = 0;

  private currentDayKey(): string {
    return new Date().toISOString().slice(0, 10);
  }

  getDailyCapUsd(): number {
    const raw = process.env.DAILY_LLM_SPEND_CAP_USD;
    const parsed = raw ? Number.parseFloat(raw) : Number.NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    return 2.0; // safe conservative default: $2.00/day
  }

  private rollIfNeeded(): void {
    const today = this.currentDayKey();
    if (today !== this.dayKey) {
      this.dayKey = today;
      this.reservedUsd = 0;
    }
  }

  tryReserve(estimatedCostUsd: number): { allowed: boolean; spentUsd: number; capUsd: number } {
    this.rollIfNeeded();
    const capUsd = this.getDailyCapUsd();
    if (this.reservedUsd + estimatedCostUsd > capUsd) {
      return { allowed: false, spentUsd: this.reservedUsd, capUsd };
    }
    this.reservedUsd += estimatedCostUsd;
    return { allowed: true, spentUsd: this.reservedUsd, capUsd };
  }

  release(estimatedCostUsd: number): void {
    this.rollIfNeeded();
    this.reservedUsd = Math.max(0, this.reservedUsd - estimatedCostUsd);
  }

  getStatus(): { day: string; spentUsd: number; capUsd: number } {
    this.rollIfNeeded();
    return { day: this.dayKey, spentUsd: this.reservedUsd, capUsd: this.getDailyCapUsd() };
  }
}

export function escapeHtmlAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}
