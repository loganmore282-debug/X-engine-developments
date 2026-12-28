// Everything the website asks the server goes through here, with the sign-in token attached.
export const API: string = ((import.meta.env.VITE_API_BASE as string | undefined) || '').replace(/\/+$/, '');
const KEY = 'tb_token';
let token: string | null = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
export const hasToken = () => !!token;
export const getToken = () => token;
export function setToken(v: string | null) { token = v; try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* private mode */ } }

// `retryAfter` is the Retry-After header in seconds (rate limits); `data` is the parsed JSON body of the failed answer (for example `triesLeft`).
export class ApiError extends Error { constructor(public status: number, message: string, public retryAfter = 0, public data: any = null) { super(message); } }

// `keepSession`: a 401 on this call means "wrong password or code", not "your session ended" (password change, two-factor), so it must not sign the user out.
export async function api<T = any>(path: string, body?: unknown, auth = true, keepSession = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try { res = await fetch(API + path, { method: body !== undefined ? 'POST' : 'GET', headers, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError(0, 'No connection. Check your internet and try again.'); }
  let data: any = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok || (data && data.status === 'error')) {
    if (res.status === 401 && auth && token && !keepSession) window.dispatchEvent(new CustomEvent('tb:expired', { detail: (data && data.message) || '' }));
    throw new ApiError(res.status, (data && data.message) || (res.status === 429 ? 'Too many tries in a short time. Please wait a few minutes, then try again.' : res.status >= 500 ? 'Our service is having trouble right now. Please try again in a minute.' : 'Something went wrong. Please try again.'), Number(res.headers.get('Retry-After')) || 0, data);
  }
  return data as T;
}
