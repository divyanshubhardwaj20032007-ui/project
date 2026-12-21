import { workloadArraySchema, WorkloadLine } from '../../shared/types';

const STORAGE_KEY = 'meterline_workloads_v1';
const URL_PARAM = 's';
const MAX_URL_STATE_LEN = 3800;

function utf8ToBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUtf8(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function loadWorkloadsFromStorage(): WorkloadLine[] | null {
  try {
    // 1. Prefer URL query param when present so shared calculator links restore cleanly
    const params = new URLSearchParams(window.location.search);
    const encoded = params.get(URL_PARAM);
    if (encoded && encoded.length <= MAX_URL_STATE_LEN) {
      const json = JSON.parse(base64UrlToUtf8(encoded));
      const parsed = workloadArraySchema.safeParse(json);
      if (parsed.success) {
        return parsed.data;
      }
    }

    // 2. Fallback to localStorage
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const json = JSON.parse(raw);
    const parsed = workloadArraySchema.safeParse(json);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function persistWorkloads(workloads: WorkloadLine[], syncUrl: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(workloads));
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }

  if (!syncUrl || window.location.pathname.startsWith('/r/')) return;
  try {
    const encoded = utf8ToBase64Url(JSON.stringify(workloads));
    const url = new URL(window.location.href);
    if (encoded.length <= MAX_URL_STATE_LEN) {
      url.searchParams.set(URL_PARAM, encoded);
    } else {
      url.searchParams.delete(URL_PARAM);
    }
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch {
    // Ignore history API restrictions
  }
}
