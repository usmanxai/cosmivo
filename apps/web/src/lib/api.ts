import type { ApiErrorEnvelope } from '@cosmivo/types';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || 'http://127.0.0.1:8000/v1';

export const WS_BASE_URL =
  process.env.NEXT_PUBLIC_WS_BASE_URL || 'ws://127.0.0.1:8000/v1';

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  if (
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    return `${window.location.origin}/api/v1`;
  }
  return 'http://127.0.0.1:8000/v1';
}

export function getWsBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_WS_BASE_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  if (
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/api/v1`;
  }
  return 'ws://127.0.0.1:8000/v1';
}

export class ApiClientError extends Error {
  status: number;
  code: string;
  requestId: string;
  fieldErrors?: Array<{ field: string; message: string }>;

  constructor(status: number, envelope: ApiErrorEnvelope) {
    super(envelope.message || 'API request failed');
    this.status = status;
    this.code = envelope.code;
    this.requestId = envelope.request_id;
    this.fieldErrors = envelope.field_errors;
  }
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  token?: string | null;
  workspaceId?: string | null;
  body?: unknown;
}

export async function apiFetch<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const { token, workspaceId, body, headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders);
  if (!headers.has('Content-Type') && body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (workspaceId) {
    headers.set('X-Workspace-Id', workspaceId);
  }

  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    ...rest,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    let envelope: ApiErrorEnvelope = {
      code: 'HTTP_ERROR',
      message: `Request failed with status ${res.status}`,
      request_id: res.headers.get('X-Request-Id') ?? '-',
    };
    try {
      const rawText = await res.text();
      if (rawText) {
        try {
          const parsed = JSON.parse(rawText) as Partial<ApiErrorEnvelope> & { detail?: unknown };
          const detailMsg = typeof parsed.detail === 'string' ? parsed.detail : undefined;
          envelope = {
            code: parsed.code ?? envelope.code,
            message: parsed.message ?? detailMsg ?? envelope.message,
            request_id: parsed.request_id ?? envelope.request_id,
            field_errors: parsed.field_errors,
          };
        } catch {
          const trimmed = rawText.trim();
          if (trimmed && !trimmed.startsWith('<')) {
            envelope.message = `${envelope.message}: ${trimmed.slice(0, 180)}`;
          }
        }
      }
    } catch {
      // Fallback to generic envelope
    }
    throw new ApiClientError(res.status, envelope);
  }

  return (await res.json()) as T;
}

export function formatPaiseToInr(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}
