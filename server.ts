import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { optimizeWorkloads } from './shared/costEngine';
import { priceWatchRequestSchema, saveReportRequestSchema } from './shared/types';
import { getEmailAdapter } from './server/email';
import { handleIntakeRequest } from './server/intake';
import { renderOgSvg } from './server/og';
import { SlidingWindowRateLimiter, escapeHtmlAttribute, getClientIp } from './server/security';
import { generateReportId, getReportRepository, toPublicReport } from './server/storage';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Separate rate limiters for report mutations and public reads
const writeLimiter = new SlidingWindowRateLimiter(20, 15 * 60 * 1000);
const readLimiter = new SlidingWindowRateLimiter(120, 60 * 1000);

function getBaseUrl(req: express.Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && /^https?:\/\//.test(configured) && !configured.includes('MY_APP_URL')) {
    return configured.replace(/\/+$/, '');
  }
  const proto = req.protocol || 'https';
  const host = req.get('x-forwarded-host') || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function formatUsdShort(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(Math.round(value));
}

function injectReportMeta(html: string, meta: { title: string; description: string; imageUrl: string; url: string }): string {
  const t = escapeHtmlAttribute(meta.title);
  const d = escapeHtmlAttribute(meta.description);
  const img = escapeHtmlAttribute(meta.imageUrl);
  const u = escapeHtmlAttribute(meta.url);

  let out = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${t}</title>`);
  out = out.replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, `<meta name="description" content="${d}" />`);
  out = out.replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:title" content="${t}" />`);
  out = out.replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:description" content="${d}" />`);
  out = out.replace(/<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:image" content="${img}" />\n    <meta property="og:url" content="${u}" />`);
  out = out.replace(/<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i, `<meta name="twitter:title" content="${t}" />`);
  out = out.replace(/<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i, `<meta name="twitter:description" content="${d}" />`);
  out = out.replace(/<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i, `<meta name="twitter:image" content="${img}" />`);
  return out;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '128kb' }));

  const repo = getReportRepository();
  const emailAdapter = getEmailAdapter();

  // Security headers safe for iframe preview
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // 1. Plain-English Intake (ONLY route calling the LLM)
  app.post('/api/intake', (req, res) => {
    void handleIntakeRequest(req, res);
  });

  // 2. Save report with email & generate public shareable ID
  app.post('/api/reports', async (req, res) => {
    const rate = writeLimiter.check(getClientIp(req));
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      res.status(429).json({ ok: false, message: 'Too many report saves. Please wait a moment and try again.' });
      return;
    }

    const parsed = saveReportRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        message: parsed.error.issues[0]?.message ?? 'Please check the form fields and try again.',
      });
      return;
    }

    try {
      // Recompute deterministically on the server — never trust client-supplied savings math
      const serverReport = optimizeWorkloads(parsed.data.workloads);
      const id = generateReportId();
      const record = {
        id,
        createdAt: new Date().toISOString(),
        email: parsed.data.email,
        companyName: parsed.data.companyName || undefined,
        role: parsed.data.role || undefined,
        spendBand: parsed.data.spendBand || undefined,
        wantsCall: Boolean(parsed.data.wantsCall),
        workloads: parsed.data.workloads,
        report: serverReport,
      };

      await repo.saveReport(record);
      const publicUrl = `${getBaseUrl(req)}/r/${id}`;

      let emailNote = 'Report saved.';
      let emailDispatched = false;
      try {
        const dispatch = await emailAdapter.sendReportSaved(record, publicUrl);
        emailNote = dispatch.note;
        emailDispatched = dispatch.dispatched;
      } catch (emailErr) {
        console.error('[email] Report dispatch failed:', emailErr instanceof Error ? emailErr.message : emailErr);
        emailNote = 'Report saved and public link created, though outbound email delivery could not complete.';
      }

      res.status(201).json({
        ok: true,
        id,
        publicPath: `/r/${id}`,
        publicUrl,
        storageDriver: repo.driverName,
        emailDispatched,
        emailNote,
        publicReport: toPublicReport(record),
      });
    } catch (err) {
      console.error('[reports] save error:', err instanceof Error ? err.message : err);
      res.status(500).json({ ok: false, message: 'Could not save your report. Please try again.' });
    }
  });

  // 3. Public report read (strictly strips email, company name, role, spend band)
  app.get('/api/reports/:id', async (req, res) => {
    const rate = readLimiter.check(getClientIp(req));
    if (!rate.allowed) {
      res.status(429).json({ ok: false, message: 'Rate limit exceeded.' });
      return;
    }

    const report = await repo.getPublicReport(req.params.id);
    if (!report) {
      res.status(404).json({ ok: false, message: 'Report not found.' });
      return;
    }
    res.json({ ok: true, data: report });
  });

  // 4. Price-drop notification signup for already-efficient stacks
  app.post('/api/price-watch', async (req, res) => {
    const rate = writeLimiter.check(getClientIp(req));
    if (!rate.allowed) {
      res.status(429).json({ ok: false, message: 'Too many requests. Please try again shortly.' });
      return;
    }

    const parsed = priceWatchRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        message: parsed.error.issues[0]?.message ?? 'Please enter a valid email address.',
      });
      return;
    }

    try {
      const watchRecord = {
        id: generateReportId().replace('ml_', 'pw_'),
        email: parsed.data.email,
        workloads: parsed.data.workloads,
        createdAt: new Date().toISOString(),
      };
      await repo.savePriceWatch(watchRecord);
      let emailNote = 'Saved your price-drop watch.';
      try {
        const dispatch = await emailAdapter.sendPriceWatchConfirmed(watchRecord);
        emailNote = dispatch.note;
      } catch (emailErr) {
        console.error('[email] Price watch dispatch failed:', emailErr instanceof Error ? emailErr.message : emailErr);
      }
      res.status(201).json({ ok: true, message: emailNote });
    } catch (err) {
      console.error('[price-watch] save error:', err instanceof Error ? err.message : err);
      res.status(500).json({ ok: false, message: 'Could not save your alert subscription.' });
    }
  });

  // 5. Dynamic Open Graph social share card
  app.get('/api/og', async (req, res) => {
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');

    const reportId = typeof req.query.id === 'string' ? req.query.id : '';
    if (reportId) {
      const pub = await repo.getPublicReport(reportId);
      if (pub) {
        const svg = renderOgSvg({
          currentMonthly: pub.report.currentMonthlySpend,
          optimizedMonthly: pub.report.optimizedMonthlySpend,
          monthlySavings: pub.report.totalMonthlySavings,
          annualSavings: pub.report.annualSavings,
          savingsPct: pub.report.totalSavingsPct,
          linesCount: pub.workloads.length,
          providersLabel: pub.report.providerMix.slice(0, 3).join(', '),
        });
        res.send(svg);
        return;
      }
    }

    const qNum = (k: string): number | undefined => {
      const raw = req.query[k];
      if (typeof raw !== 'string') return undefined;
      const n = Number(raw);
      return Number.isFinite(n) && n >= 0 && n <= 100_000_000 ? n : undefined;
    };

    const current = qNum('current');
    const optimized = qNum('optimized');
    const savings = qNum('savings');
    const linesCount = qNum('lines');

    const svg = renderOgSvg({
      currentMonthly: current,
      optimizedMonthly: optimized,
      monthlySavings: savings,
      annualSavings: savings !== undefined ? savings * 12 : undefined,
      savingsPct: current && current > 0 && savings !== undefined ? (savings / current) * 100 : undefined,
      linesCount: linesCount ? Math.min(20, Math.max(1, Math.round(linesCount))) : undefined,
    });
    res.send(svg);
  });

  // 6. Vite dev middleware or static dist serving + SSR OG meta injection for /r/:id
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      try {
        const url = req.originalUrl;
        const templatePath = path.resolve(process.cwd(), 'index.html');
        let template = fs.readFileSync(templatePath, 'utf8');
        template = await vite.transformIndexHtml(url, template);

        const match = /^\/r\/(ml_[A-Za-z0-9_-]{6,20})(?:[?#]|$)/.exec(url);
        if (match) {
          const pub = await repo.getPublicReport(match[1]);
          if (pub) {
            const base = getBaseUrl(req);
            template = injectReportMeta(template, {
              title: `${formatUsdShort(pub.report.totalMonthlySavings)}/mo savings — Meterline Report`,
              description: `Baseline ${formatUsdShort(pub.report.currentMonthlySpend)}/mo → Optimized ${formatUsdShort(pub.report.optimizedMonthlySpend)}/mo (${formatUsdShort(pub.report.annualSavings)}/yr saved) across ${pub.workloads.length} workload(s).`,
              imageUrl: `${base}/api/og?id=${encodeURIComponent(pub.id)}`,
              url: `${base}/r/${encodeURIComponent(pub.id)}`,
            });
          }
        }

        res.status(200).setHeader('Content-Type', 'text/html').end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.resolve(distDir, 'index.html');
    const baseHtml = fs.readFileSync(indexHtmlPath, 'utf8');

    app.use(express.static(distDir, { index: false }));

    app.use('*', async (req, res) => {
      let html = baseHtml;
      const match = /^\/r\/(ml_[A-Za-z0-9_-]{6,20})(?:[?#]|$)/.exec(req.originalUrl);
      if (match) {
        const pub = await repo.getPublicReport(match[1]);
        if (pub) {
          const base = getBaseUrl(req);
          html = injectReportMeta(html, {
            title: `${formatUsdShort(pub.report.totalMonthlySavings)}/mo savings — Meterline Report`,
            description: `Baseline ${formatUsdShort(pub.report.currentMonthlySpend)}/mo → Optimized ${formatUsdShort(pub.report.optimizedMonthlySpend)}/mo (${formatUsdShort(pub.report.annualSavings)}/yr saved) across ${pub.workloads.length} workload(s).`,
            imageUrl: `${base}/api/og?id=${encodeURIComponent(pub.id)}`,
            url: `${base}/r/${encodeURIComponent(pub.id)}`,
          });
        }
      }
      res.status(200).setHeader('Content-Type', 'text/html').end(html);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[meterline] Server listening on http://localhost:${PORT} (mode=${IS_PROD ? 'prod' : 'dev'}, store=${repo.driverName})`);
  });
}

void startServer();
