// Everything the website asks the server goes through here, with the sign-in token attached.
//  - GET calls (no body) that meet a 429, a 5xx or a dropped connection are tried again a few times with a growing pause. They are safe to repeat.
//  - Calls with a body (POST) are NEVER repeated by this file: they can move money or change state, so only the person pressing the button may try again.
//  - The token lives only in localStorage under one key, is sent only in the Authorization header, and is never written to the console, a URL or an error.
import { reachable, isQuiet, retryEnd, retryStart, workEnd, workStart } from './progress';
import { createStore } from './store';

export const API: string = ((import.meta.env.VITE_API_BASE as string | undefined) || '').replace(/\/+$/, '');
const KEY = 'tb_token';
let token: string | null = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
const tokenStore = createStore({ has: !!token });
export const hasToken = () => !!token;
export const getToken = () => token;
export const useHasToken = () => tokenStore.use().has;
export function setToken(v: string | null) { token = v; tokenStore.set({ has: !!v }); try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* private mode */ } }
// Another tab signed in or out: follow it.
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === KEY) { token = e.newValue; tokenStore.set({ has: !!token }); } });

// `retryAfter` is the Retry-After header in seconds (rate limits); `data` is the parsed JSON body of the failed answer (for example `triesLeft`).
export class ApiError extends Error { constructor(public status: number, message: string, public retryAfter = 0, public data: any = null) { super(message); } }
export const isTransient = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.status === 429 || e.status >= 500);

export interface ApiOpts { quiet?: boolean; retries?: number }
const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

async function once<T>(path: string, body: unknown, auth: boolean, keepSession: boolean): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try { res = await fetch(API + path, { method: body !== undefined ? 'POST' : 'GET', headers, body: body !== undefined ? JSON.stringify(body) : undefined, referrerPolicy: 'no-referrer' }); }
  catch { reachable(false); throw new ApiError(0, 'No connection. Check your internet and try again.'); }
  reachable(true);
  let data: any = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok || (data && data.status === 'error')) {
    if (res.status === 401 && auth && token && !keepSession) window.dispatchEvent(new CustomEvent('tb:expired', { detail: (data && data.message) || '' }));
    throw new ApiError(res.status, (data && data.message) || (res.status === 429 ? 'Too many tries in a short time. Please wait a few minutes, then try again.' : res.status >= 500 ? 'Our service is having trouble right now. Please try again in a minute.' : 'Something went wrong. Please try again.'), Number(res.headers.get('Retry-After')) || 0, data);
  }
  return data as T;
}

// `keepSession`: a 401 on this call means "wrong password or code", not "your session ended" (password change, two-factor), so it must not sign the user out.
export async function api<T = any>(path: string, body?: unknown, auth = true, keepSession = false, opts: ApiOpts = {}): Promise<T> {
  const quiet = opts.quiet ?? isQuiet();
  const maxRetries = body === undefined ? (opts.retries ?? 3) : 0;   // only a read is ever repeated
  if (!quiet) workStart();
  try {
    for (let attempt = 0; ; attempt++) {
      try { return await once<T>(path, body, auth, keepSession); }
      catch (e) {
        const limit = e instanceof ApiError && e.status === 0 ? Math.min(maxRetries, 2) : maxRetries;
        if (!isTransient(e) || attempt >= limit) throw e;
        const wait = Math.min(6000, Math.max((e as ApiError).retryAfter * 1000, 700 * 2 ** attempt));
        retryStart(); try { await sleep(wait); } finally { retryEnd(); }
      }
    }
  } finally { if (!quiet) workEnd(); }
}
