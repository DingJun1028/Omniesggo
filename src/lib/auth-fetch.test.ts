/**
 * authFetch — 以既有 Supabase 登入 session token 呼叫受保護 API；
 * 無 session 時不帶 Authorization（由 API 回 401），不硬編碼 token。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const getSession = vi.fn();
vi.mock('./supabase-client', () => ({
  supabase: { auth: { getSession: () => getSession() } },
}));

import { authFetch } from './auth-fetch';

describe('authFetch', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('有 session：帶 Authorization Bearer token', async () => {
    getSession.mockResolvedValue({
      data: { session: { access_token: 'session-token' } },
    });
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    await authFetch('/api/admin/surveys');
    const headers = fetchMock.mock.calls[0][1]?.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer session-token');
    vi.unstubAllGlobals();
  });

  it('無 session：不帶 Authorization、不 throw', async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    await authFetch('/api/admin/resources', { method: 'DELETE' });
    const headers = fetchMock.mock.calls[0][1]?.headers as Headers;
    expect(headers.get('Authorization')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('getSession throw（Supabase 未設定）：不帶 token 照常呼叫', async () => {
    getSession.mockRejectedValue(new Error('supabaseUrl is required'));
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(authFetch('/api/admin/resources')).resolves.toBeInstanceOf(
      Response
    );
    vi.unstubAllGlobals();
  });
});
