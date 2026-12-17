import type { SplitType } from '../../server/src/lib/splits';

export interface User { id: string; name: string; email: string; upiId: string | null }
export interface Member extends User { role: 'ADMIN' | 'MEMBER' }
export interface Group { id: string; name: string; createdById: string; members: Member[] }
export interface Expense {
  id: string; groupId: string; description: string; date: string; amount: number;
  paidById: string; splitType: SplitType;
  splits: { userId: string; owedAmount: number; value: number | null }[];
}
export interface ExpensePage { items: Expense[]; total: number; page: number; pageSize: number }
export interface Summary {
  totalYouOwe: number; totalOwedToYou: number;
  perGroup: { groupId: string; name: string; net: number }[];
}
export interface Balance { userId: string; name: string; net: number }
export interface Debt { from: string; to: string; amount: number; upiLink: string | null }
export interface Payment {
  id: string; fromUserId: string; toUserId: string; note: string | null; amount: number; createdAt: string;
}

const base = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';
type Session = { user: User; accessToken: string };
let token: string | undefined;
let refreshing: Promise<User> | undefined;
export const expired = new EventTarget();

async function request(path: string, method: string, body?: unknown, authed = true): Promise<Response> {
  const usedToken = token;
  const send = () => fetch(base + path, {
    method, credentials: 'include',
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(authed && token && { Authorization: 'Bearer ' + token }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => { throw new Error('Unable to reach SplitEasy. Check that the API is running.'); });

  let response = await send();
  if (authed && response.status === 401) {
    try {
      if (token === usedToken) await restore();
      response = await send();
      if (response.status === 401) throw new Error('Please sign in again.');
    } catch (error) {
      clearSession();
      throw error;
    }
  }
  if (!response.ok) {
    const info = await response.json().catch(() => null);
    throw new Error(info?.error?.message || 'Request failed. Please try again.');
  }
  return response;
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await request(path, method, body);
  return res.status === 204 ? undefined as T : res.json();
}

export async function authenticate(action: 'login' | 'register' | 'refresh', body?: unknown) {
  const response = await request('/auth/' + action, 'POST', body, false);
  const session: Session = await response.json();
  token = session.accessToken;
  return session.user;
}

export function restore() {
  // All requests that encounter the same expired access token share one rotation.
  refreshing ??= authenticate('refresh').finally(() => { refreshing = undefined; });
  return refreshing;
}

export function clearSession() {
  token = undefined;
  expired.dispatchEvent(new Event('expired'));
}

export async function exportGroup(id: string) {
  const response = await request('/groups/' + id + '/export.csv', 'GET');
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = 'spliteasy-' + id + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
