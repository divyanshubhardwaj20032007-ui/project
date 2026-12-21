import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PrivateReportRecord, PublicReportRecord, WorkloadLine } from '../shared/types';

export interface PriceWatchRecord {
  id: string;
  email: string;
  workloads: WorkloadLine[];
  createdAt: string;
}

/**
 * Repository abstraction enabling clean swap between local file storage,
 * PostgreSQL (`pg`), Supabase, or Neon serverless without changing API routes.
 */
export interface ReportRepository {
  readonly driverName: string;
  saveReport(record: PrivateReportRecord): Promise<void>;
  getPublicReport(id: string): Promise<PublicReportRecord | null>;
  savePriceWatch(record: PriceWatchRecord): Promise<void>;
}

/**
 * Strictly strips all personal and company identifiers before any public response.
 */
export function toPublicReport(record: PrivateReportRecord): PublicReportRecord {
  return {
    id: record.id,
    createdAt: record.createdAt,
    workloads: record.workloads,
    report: record.report,
  };
}

export function generateReportId(): string {
  return `ml_${crypto.randomBytes(6).toString('base64url')}`;
}

interface LocalDbSchema {
  reports: Record<string, PrivateReportRecord>;
  priceWatches: PriceWatchRecord[];
}

/**
 * Default zero-config durable repository backed by a local JSON file under `.data/`.
 * Suitable for single-instance previews and local development.
 */
export class LocalFileRepository implements ReportRepository {
  readonly driverName = 'file';
  private readonly filePath: string;
  private cache: LocalDbSchema | null = null;

  constructor(dataDir?: string) {
    const resolvedDir = path.resolve(dataDir ?? path.join(process.cwd(), '.data'));
    this.filePath = path.resolve(resolvedDir, 'meterline-store.json');
    if (!this.filePath.startsWith(resolvedDir + path.sep)) {
      throw new Error('Invalid storage file path');
    }
    fs.mkdirSync(resolvedDir, { recursive: true });
  }

  private load(): LocalDbSchema {
    if (this.cache) return this.cache;
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LocalDbSchema>;
      this.cache = {
        reports: parsed.reports && typeof parsed.reports === 'object' ? parsed.reports : {},
        priceWatches: Array.isArray(parsed.priceWatches) ? parsed.priceWatches : [],
      };
    } catch {
      this.cache = { reports: {}, priceWatches: [] };
    }
    return this.cache;
  }

  private persist(db: LocalDbSchema): void {
    this.cache = db;
    const tempPath = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tempPath, this.filePath);
  }

  async saveReport(record: PrivateReportRecord): Promise<void> {
    const db = this.load();
    db.reports[record.id] = record;
    this.persist(db);
  }

  async getPublicReport(id: string): Promise<PublicReportRecord | null> {
    if (!/^ml_[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
    const db = this.load();
    const found = db.reports[id];
    return found ? toPublicReport(found) : null;
  }

  async savePriceWatch(record: PriceWatchRecord): Promise<void> {
    const db = this.load();
    db.priceWatches.push(record);
    this.persist(db);
  }
}

/**
 * Production SQL schema reference for Postgres / Supabase / Neon:
 *
 * CREATE TABLE meterline_reports (
 *   id TEXT PRIMARY KEY,
 *   created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 *   email TEXT NOT NULL,
 *   company_name TEXT,
 *   role TEXT,
 *   spend_band TEXT,
 *   wants_call BOOLEAN NOT NULL DEFAULT FALSE,
 *   workloads_json JSONB NOT NULL,
 *   report_json JSONB NOT NULL
 * );
 *
 * CREATE TABLE meterline_price_watches (
 *   id TEXT PRIMARY KEY,
 *   created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 *   email TEXT NOT NULL,
 *   workloads_json JSONB NOT NULL
 * );
 */
export interface SqlExecutor {
  query<T = Record<string, unknown>>(text: string, params: unknown[]): Promise<{ rows: T[] }>;
}

/**
 * Drop-in parameterized SQL adapter compatible with `pg` Pool, `@neondatabase/serverless`,
 * or Supabase Postgres connection strings.
 */
export class PostgresReportRepository implements ReportRepository {
  readonly driverName: string;
  private readonly sql: SqlExecutor;

  constructor(sql: SqlExecutor, driverName: 'postgres' | 'supabase' | 'neon' = 'postgres') {
    this.sql = sql;
    this.driverName = driverName;
  }

  async saveReport(record: PrivateReportRecord): Promise<void> {
    await this.sql.query(
      `INSERT INTO meterline_reports
        (id, created_at, email, company_name, role, spend_band, wants_call, workloads_json, report_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb)`,
      [
        record.id,
        record.createdAt,
        record.email,
        record.companyName ?? null,
        record.role ?? null,
        record.spendBand ?? null,
        record.wantsCall,
        JSON.stringify(record.workloads),
        JSON.stringify(record.report),
      ],
    );
  }

  async getPublicReport(id: string): Promise<PublicReportRecord | null> {
    if (!/^ml_[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
    // Public read intentionally excludes email, company_name, role, spend_band, and wants_call
    const result = await this.sql.query<{
      id: string;
      created_at: string;
      workloads_json: WorkloadLine[];
      report_json: PublicReportRecord['report'];
    }>(
      `SELECT id, created_at, workloads_json, report_json
       FROM meterline_reports
       WHERE id = $1
       LIMIT 1`,
      [id],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      createdAt: String(row.created_at),
      workloads: row.workloads_json,
      report: row.report_json,
    };
  }

  async savePriceWatch(record: PriceWatchRecord): Promise<void> {
    await this.sql.query(
      `INSERT INTO meterline_price_watches (id, created_at, email, workloads_json)
       VALUES ($1, $2, $3, $4::jsonb)`,
      [record.id, record.createdAt, record.email, JSON.stringify(record.workloads)],
    );
  }
}

let singletonRepo: ReportRepository | null = null;

export function getReportRepository(): ReportRepository {
  if (singletonRepo) return singletonRepo;
  const driver = (process.env.REPORT_STORE_DRIVER ?? 'file').toLowerCase();
  // Wire `new PostgresReportRepository(pool, driver)` here once DATABASE_URL and your preferred driver package are installed.
  if (driver !== 'file' && process.env.DATABASE_URL) {
    console.info(
      `[storage] REPORT_STORE_DRIVER=${driver} selected; attach your SQL pool executor in server/storage.ts. Using local file fallback.`,
    );
  }
  singletonRepo = new LocalFileRepository();
  return singletonRepo;
}
