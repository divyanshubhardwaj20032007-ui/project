import type {
  ExtractedWorkloadDraft,
  PriceWatchRequest,
  PublicReportRecord,
  SaveReportRequest,
} from '../../shared/types';

export interface IntakeApiSuccess {
  ok: true;
  workloads: ExtractedWorkloadDraft[];
}

export interface IntakeApiError {
  ok: false;
  fallback: boolean;
  reason: string;
  message: string;
}

export async function parsePlainEnglishIntake(text: string): Promise<IntakeApiSuccess | IntakeApiError> {
  try {
    const res = await fetch('/api/intake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    const data = (await res.json()) as IntakeApiSuccess | IntakeApiError;
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        fallback: 'fallback' in data ? Boolean(data.fallback) : true,
        reason: 'reason' in data ? data.reason : 'http_error',
        message:
          'message' in data && data.message
            ? data.message
            : 'Could not parse your description. Please use the manual workload editor below.',
      };
    }
    return data;
  } catch {
    return {
      ok: false,
      fallback: true,
      reason: 'network_error',
      message: 'Network error reaching the parser. You can enter your workloads directly in the manual editor below.',
    };
  }
}

export interface SaveReportResponse {
  ok: true;
  id: string;
  publicPath: string;
  publicUrl: string;
  storageDriver: string;
  emailDispatched: boolean;
  emailNote: string;
  publicReport: PublicReportRecord;
}

export async function saveReport(payload: SaveReportRequest): Promise<SaveReportResponse> {
  const res = await fetch('/api/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.message || 'Could not save report.');
  }
  return data as SaveReportResponse;
}

export async function fetchPublicReport(id: string): Promise<PublicReportRecord> {
  const res = await fetch(`/api/reports/${encodeURIComponent(id)}`);
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.message || 'Report not found.');
  }
  return data.data as PublicReportRecord;
}

export async function subscribePriceWatch(payload: PriceWatchRequest): Promise<{ ok: true; message: string }> {
  const res = await fetch('/api/price-watch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.message || 'Could not register price-drop alert.');
  }
  return data as { ok: true; message: string };
}
