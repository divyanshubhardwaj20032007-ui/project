import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, Loader2 } from 'lucide-react';
import { PublicReportRecord } from '../../shared/types';
import { fetchPublicReport } from '../lib/api';
import { formatDateShort } from '../lib/format';
import { ResultsView } from './ResultsView';

interface PublicReportPageProps {
  reportId: string;
  onBackToCalculator: () => void;
}

export function PublicReportPage({ reportId, onBackToCalculator }: PublicReportPageProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [record, setRecord] = useState<PublicReportRecord | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchPublicReport(reportId)
      .then((data) => {
        if (active) setRecord(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Report not found.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reportId]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto flex max-w-6xl items-center justify-center px-4 py-24 text-sm text-[#475569]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#0F766E]" />
        Loading shared report...
      </div>
    );
  }

  if (error || !record) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-24 text-center">
        <h1 className="text-2xl font-semibold text-[#0F172A]">Report unavailable</h1>
        <p className="mt-2 text-sm text-[#475569]">
          {error || 'This public report link could not be found or has expired.'}
        </p>
        <button
          type="button"
          onClick={onBackToCalculator}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#115E59] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Open cost calculator
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="border-b border-[#E2E8F0] bg-[#FFFFFF]">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div>
            <button
              type="button"
              onClick={onBackToCalculator}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E] hover:underline underline-offset-4 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to calculator
            </button>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#0F172A]">
              Meterline LLM Cost Report
            </h1>
            <p className="mt-0.5 text-xs text-[#64748B]">
              ID <span className="font-mono">{record.id}</span> · Generated {formatDateShort(record.createdAt)} · Email and company name stripped for public sharing
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-medium text-[#0F172A] hover:bg-[#F1F5F9] whitespace-nowrap cursor-pointer"
            >
              {copied ? <Check className="h-4 w-4 text-[#15803D]" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Link copied' : 'Copy link'}
            </button>
          </div>
        </div>
      </div>

      <ResultsView report={record.report} workloads={record.workloads} isPublicView />
    </div>
  );
}
