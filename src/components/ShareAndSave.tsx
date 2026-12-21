import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Loader2 } from 'lucide-react';
import { OptimizationReport, SPEND_BANDS, WorkloadLine } from '../../shared/types';
import { SaveReportResponse, saveReport } from '../lib/api';

interface ShareAndSaveProps {
  workloads: WorkloadLine[];
  report: OptimizationReport;
  wantsCallDefault: boolean;
  onOpenPublicReport: (id: string) => void;
}

export function ShareAndSave({
  workloads,
  report,
  wantsCallDefault,
  onOpenPublicReport,
}: ShareAndSaveProps) {
  const [email, setEmail] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [role, setRole] = useState('');
  const [spendBand, setSpendBand] = useState('');
  const [wantsCall, setWantsCall] = useState(wantsCallDefault);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SaveReportResponse | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (wantsCallDefault) setWantsCall(true);
  }, [wantsCallDefault]);

  const ogPreviewUrl = saved
    ? `/api/og?id=${encodeURIComponent(saved.id)}`
    : `/api/og?current=${Math.round(report.currentMonthlySpend)}&optimized=${Math.round(
        report.optimizedMonthlySpend,
      )}&savings=${Math.round(report.totalMonthlySavings)}&lines=${workloads.length}`;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await saveReport({
        email: email.trim(),
        companyName: companyName.trim(),
        role: role.trim(),
        spendBand: (spendBand as (typeof SPEND_BANDS)[number] | '') || '',
        wantsCall,
        workloads,
      });
      setSaved(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save report.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    if (!saved) return;
    const shareUrl = `${window.location.origin}${saved.publicPath}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section
      id="save-report"
      aria-labelledby="save-heading"
      className="mx-auto max-w-6xl px-4 pb-12 sm:px-6 lg:px-8"
    >
      <div className="grid grid-cols-1 gap-8 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-6 lg:grid-cols-12 lg:p-8">
        <div className="lg:col-span-6">
          <h3 id="save-heading" className="text-xl font-semibold text-[#0F172A]">
            Save report &amp; generate shareable link
          </h3>
          <p className="mt-1.5 text-sm text-[#475569]">
            Creates a permanent public URL (<span className="font-mono text-xs">/r/[id]</span>) showing models, volumes, and savings — your email and company name are stripped automatically from the public page.
          </p>

          {!saved ? (
            <form onSubmit={handleSave} className="mt-6 space-y-4">
              <div>
                <label htmlFor="report-email" className="mb-1 block text-xs font-medium text-[#475569]">
                  Work email *
                </label>
                <input
                  id="report-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/15"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="report-company" className="mb-1 block text-xs font-medium text-[#475569]">
                    Company name (optional)
                  </label>
                  <input
                    id="report-company"
                    type="text"
                    maxLength={100}
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Acme Inc."
                    className="w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="report-role" className="mb-1 block text-xs font-medium text-[#475569]">
                    Role (optional)
                  </label>
                  <input
                    id="report-role"
                    type="text"
                    maxLength={80}
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    placeholder="VP Engineering, Founder"
                    className="w-full rounded-md border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="report-band" className="mb-1 block text-xs font-medium text-[#475569]">
                  Monthly LLM spend band (optional)
                </label>
                <select
                  id="report-band"
                  value={spendBand}
                  onChange={(e) => setSpendBand(e.target.value)}
                  className="w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
                >
                  <option value="">Select spend band</option>
                  {SPEND_BANDS.map((band) => (
                    <option key={band} value={band}>
                      {band}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-start gap-2.5 text-sm text-[#334155] cursor-pointer">
                <input
                  type="checkbox"
                  checked={wantsCall}
                  onChange={(e) => setWantsCall(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E]"
                />
                <span>
                  Request a 15-minute Meterline engineering review on caching, routing, and committed capacity discounts.
                </span>
              </label>

              {error && <p className="text-sm text-[#B91C1C]">{error}</p>}

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#115E59] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Saving report...
                  </>
                ) : (
                  'Save & create public link'
                )}
              </button>
            </form>
          ) : (
            <div className="mt-6 space-y-4">
              <div className="rounded-lg border border-[#15803D]/25 bg-[#F0FDF4] p-4 text-sm text-[#14532D]">
                <p className="font-semibold">Report saved</p>
                <p className="mt-1 text-xs text-[#166534]">{saved.emailNote}</p>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-[#475569]">
                  Public shareable link (email &amp; company stripped)
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    readOnly
                    value={`${window.location.origin}${saved.publicPath}`}
                    className="flex-1 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 font-mono text-xs text-[#0F172A]"
                  />
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] whitespace-nowrap cursor-pointer"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy link'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenPublicReport(saved.id)}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F766E] hover:text-[#115E59] hover:underline underline-offset-4 cursor-pointer"
                >
                  Open public report page
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setSaved(null)}
                  className="text-sm text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                >
                  Save updated snapshot
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Live OG Card preview */}
        <div className="flex flex-col justify-between lg:col-span-6 lg:border-l lg:border-[#E2E8F0] lg:pl-8">
          <div>
            <p className="text-xs font-medium text-[#475569]">
              Social preview card (Open Graph &amp; X / Twitter)
            </p>
            <div className="mt-3 overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
              <img
                src={ogPreviewUrl}
                alt="Meterline social share card showing current spend, optimized spend, and monthly savings"
                referrerPolicy="no-referrer"
                className="aspect-[1200/630] w-full object-cover"
              />
            </div>
            <p className="mt-3 text-xs text-[#64748B]">
              Generated dynamically at{' '}
              <span className="font-mono text-[#475569]">/api/og</span>. Shared links inject report-specific title, description, and preview image tags server-side for Slack, LinkedIn, and X.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
