export type Role = 'PLATFORM_ADMIN' | 'SCHOOL_ADMIN' | 'TEACHER' | 'PARENT' | 'STUDENT';

export interface User {
  id: string;
  schoolId: string | null;
  role: Role;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
}

export interface SchoolInfo {
  id: string;
  name: string;
  slug?: string;
  code?: string;
  logoUrl?: string | null;
  primaryColor?: string;
  secondaryColor?: string;
  status?: string;
  settings?: Record<string, any>;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: any;
  constructor(status: number, message: string, code = 'ERROR', details?: any) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

// API base URL. Defaults to '/api' (same origin, or the Vite dev proxy).
// Set VITE_API_URL to point at a separate backend, for example
// VITE_API_URL=https://api.example.com (the '/api' suffix is added if absent).
function resolveApiBase(): string {
  const raw = (import.meta.env.VITE_API_URL as string | undefined)?.trim().replace(/\/+$/, '');
  if (!raw) return '/api';
  if (raw === '/api' || raw.endsWith('/api')) return raw;
  return `${raw}/api`;
}

export const API_BASE_URL = resolveApiBase();

export function apiUrl(path: string): string {
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

const SUPPORT_KEY = 'thryve_support_access';
let supportAccessId: string | null = sessionStorage.getItem(SUPPORT_KEY);
let csrfToken: string | null = null;

export function setCsrfToken(token: string | null) {
  csrfToken = token;
}
export function setSupportAccess(id: string | null) {
  supportAccessId = id;
  if (id) sessionStorage.setItem(SUPPORT_KEY, id);
  else sessionStorage.removeItem(SUPPORT_KEY);
}

export function getSupportAccess(): string | null {
  return supportAccessId;
}

function getCookie(name: string): string | null {
  const match = document.cookie.split('; ').find((row) => row.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split('=').slice(1).join('=')) : null;
}

function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export { qs };

function buildHeaders(body: unknown, extra?: Record<string, string>): HeadersInit {
  const headers: Record<string, string> = { Accept: 'application/json', ...extra };
  if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const csrf = csrfToken || getCookie('thryve_csrf');
  if (csrf) headers['X-CSRF-Token'] = csrf;
  if (supportAccessId) headers['X-Support-Access-Id'] = supportAccessId;
  return headers;
}

async function parseError(response: Response): Promise<ApiError> {
  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    // ignore non-JSON error bodies
  }
  return new ApiError(response.status, payload?.error?.message ?? `Request failed (${response.status})`, payload?.error?.code ?? 'HTTP_ERROR', payload?.error?.details);
}

export async function api<T = any>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const body = options.body === undefined ? undefined : options.body instanceof FormData ? options.body : JSON.stringify(options.body);
  let response: Response;
  try {
    response = await fetch(apiUrl(path), { method, credentials: 'include', headers: buildHeaders(options.body), body });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.', 'NETWORK_ERROR');
  }
  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const headers: Record<string, string> = { Accept: '*/*' };
  if (supportAccessId) headers['X-Support-Access-Id'] = supportAccessId;
  let response: Response;
  try {
    response = await fetch(apiUrl(path), { credentials: 'include', headers });
  } catch {
    throw new ApiError(0, 'Cannot reach the server to download this file.', 'NETWORK_ERROR');
  }
  if (!response.ok) throw await parseError(response);
  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const name = match?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function errText(error: unknown): string {
  if (error instanceof ApiError) {
    if (Array.isArray(error.details)) {
      const first = error.details[0];
      if (first?.message) return `${error.message}: ${first.path ? `${first.path} - ` : ''}${first.message}`;
    }
    return error.message;
  }
  return error instanceof Error ? error.message : 'Something went wrong';
}

export function money(value: number | string | null | undefined, currency = 'NGN'): string {
  const num = Number(value ?? 0);
  return `${currency} ${num.toLocaleString('en-NG', { maximumFractionDigits: 0 })}`;
}

export function fmtDate(value: string | Date | null | undefined, opts?: Intl.DateTimeFormatOptions): string {
  if (!value) return '--';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '--';
  return d.toLocaleDateString('en-GB', opts ?? { day: '2-digit', month: 'short', year: 'numeric' });
}

export function initials(first?: string, last?: string): string {
  return `${first?.[0] ?? ''}${last?.[0] ?? ''}`.toUpperCase() || 'T';
}

export function roleHome(role: Role): string {
  if (role === 'PLATFORM_ADMIN') return '/platform';
  if (role === 'SCHOOL_ADMIN') return '/admin';
  if (role === 'TEACHER') return '/teacher';
  if (role === 'PARENT') return '/parent';
  return '/student';
}
