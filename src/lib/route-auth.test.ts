/**
 * Route-layer auth guard — 未授權拒絕、claims 異常不 throw、公開路徑不誤擋。
 * 以本地 HS256 測試密鑰簽發 token（非真實密鑰，僅測試用）。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { SignJWT } from 'jose';
import {
  encodeIdentityHeaderValue,
  getRoleFromClaims,
  isProtectedApiRoute,
  isPublicRoute,
  isVerifiedIdentityFallbackRoute,
  matchesRoutePrefix,
  requireAuth,
  stripIdentityHeaders,
  verifyAuthToken,
  verifyRequestUser,
  withVerifiedIdentity,
} from './route-auth';

const TEST_SECRET = 'route-auth-test-secret-not-a-real-key';

async function sign(payload: Record<string, unknown>, secret = TEST_SECRET) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(secret));
}

function req(headers: Record<string, string> = {}) {
  return new Request('http://localhost/api/admin/surveys', { headers });
}

describe('route-auth', () => {
  const ORIGINAL = process.env.LOCAL_JWT_SECRET;
  const ORIGINAL_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const ORIGINAL_SUPABASE_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  beforeAll(() => {
    process.env.LOCAL_JWT_SECRET = TEST_SECRET;
    // 隔離既有登入驗證路徑，避免測試打到真實 Supabase（個別案例自行設定）
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  });
  afterAll(() => {
    if (ORIGINAL === undefined) delete process.env.LOCAL_JWT_SECRET;
    else process.env.LOCAL_JWT_SECRET = ORIGINAL;
    if (ORIGINAL_SUPABASE_URL === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = ORIGINAL_SUPABASE_URL;
    if (ORIGINAL_SUPABASE_ANON === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = ORIGINAL_SUPABASE_ANON;
  });

  it('未授權：缺 token → 401', async () => {
    const auth = await requireAuth(req());
    expect('response' in auth && auth.response.status).toBe(401);
  });

  it('未授權：錯誤簽章 token → 401', async () => {
    const token = await sign({ sub: 'u1' }, 'wrong-secret');
    const auth = await requireAuth(req({ Authorization: `Bearer ${token}` }));
    expect('response' in auth && auth.response.status).toBe(401);
  });

  it('未授權：token 無 sub → 401（fail-closed）', async () => {
    const token = await sign({ role: 'admin' });
    const auth = await requireAuth(req({ Authorization: `Bearer ${token}` }));
    expect('response' in auth && auth.response.status).toBe(401);
  });

  it('claims 異常不 throw：role 型別錯誤 → 放行且 role=null', async () => {
    const token = await sign({ sub: 'u1', role: 12345 });
    const auth = await requireAuth(req({ Authorization: `Bearer ${token}` }));
    expect('user' in auth && auth.user.uid).toBe('u1');
    expect('user' in auth && auth.user.role).toBeNull();
  });

  it('claims 異常不 throw：getRoleFromClaims 對任意形狀回 null', () => {
    for (const bad of [null, undefined, 'admin', 42, [], { role: {} }, { role: 'root' }]) {
      expect(getRoleFromClaims(bad)).toBeNull();
    }
    expect(getRoleFromClaims({ role: 'admin' })).toBe('admin');
  });

  it('損壞 token 不 throw → null / 401', async () => {
    await expect(verifyAuthToken('not-a-jwt')).resolves.toBeNull();
    const auth = await requireAuth(req({ Authorization: 'Bearer not-a-jwt' }));
    expect('response' in auth && auth.response.status).toBe(401);
  });

  it('role 限制：不符 → 403，符合 → 放行', async () => {
    const student = await sign({ sub: 'u1', role: 'student' });
    const denied = await requireAuth(req({ Authorization: `Bearer ${student}` }), {
      roles: ['admin'],
    });
    expect('response' in denied && denied.response.status).toBe(403);

    const admin = await sign({ sub: 'u2', role: 'admin' });
    const ok = await requireAuth(req({ Authorization: `Bearer ${admin}` }), {
      roles: ['admin'],
    });
    expect('user' in ok && ok.user.role).toBe('admin');
  });

  it('公開路徑不誤擋、受保護前綴 segment-aware', () => {
    expect(isPublicRoute('/api/health')).toBe(true);
    expect(isPublicRoute('/api/health/metrics')).toBe(true);
    expect(isPublicRoute('/api/evidence-upload')).toBe(false);
    expect(isProtectedApiRoute('/api/evidence-upload')).toBe(true);
    // 舊 startsWith 會把 /api/healthXYZ 誤判公開、/api/evidenceXYZ 誤判受保護
    expect(isPublicRoute('/api/healthXYZ')).toBe(false);
    expect(isProtectedApiRoute('/api/evidenceXYZ')).toBe(false);
    expect(isProtectedApiRoute('/api/evidence/parse')).toBe(true);
    expect(isProtectedApiRoute('/api/admin/surveys')).toBe(true);
    expect(matchesRoutePrefix('/api/zkp', '/api/zkp')).toBe(true);
  });

  it('stripIdentityHeaders 移除偽造身分 header', () => {
    const cleaned = stripIdentityHeaders(
      new Headers({ 'x-user-id': 'spoofed', 'x-auth-role': 'admin', 'x-keep': '1' })
    );
    expect(cleaned.get('x-user-id')).toBeNull();
    expect(cleaned.get('x-auth-role')).toBeNull();
    expect(cleaned.get('x-keep')).toBe('1');
  });

  it('非 ASCII 身分 header 安全編碼不 throw', () => {
    const headers = withVerifiedIdentity(req({ 'x-user-id': 'spoofed' }), {
      uid: '用戶一',
      email: '用戶@example.com',
      role: 'admin',
      claims: {},
    });
    expect(headers.get('x-user-id')).toBe(encodeURIComponent('用戶一'));
    expect(decodeURIComponent(headers.get('x-user-id') ?? '')).toBe('用戶一');
    expect(headers.get('x-user-email')).toBe(
      encodeURIComponent('用戶@example.com')
    );
    // 純 ASCII 原樣保留、換行被編碼不 throw
    expect(encodeIdentityHeaderValue('u1')).toBe('u1');
    expect(encodeIdentityHeaderValue('a\nb')).toBe('a%0Ab');
  });

  it('非 ASCII sub 的有效 token 放行且身分可轉發', async () => {
    const token = await sign({ sub: '用戶一' });
    const user = await verifyRequestUser(
      req({ Authorization: `Bearer ${token}` })
    );
    expect(user?.uid).toBe('用戶一');
    expect(() =>
      withVerifiedIdentity(req(), user as NonNullable<typeof user>)
    ).not.toThrow();
  });

  it('身分 fallback 路由分類：memory POST/DELETE、cron POST', () => {
    expect(isVerifiedIdentityFallbackRoute('/api/memory', 'POST')).toBe(true);
    expect(isVerifiedIdentityFallbackRoute('/api/memory', 'DELETE')).toBe(true);
    expect(isVerifiedIdentityFallbackRoute('/api/memory', 'GET')).toBe(false);
    expect(isVerifiedIdentityFallbackRoute('/api/cron', 'POST')).toBe(true);
    expect(isVerifiedIdentityFallbackRoute('/api/cron', 'GET')).toBe(false);
    expect(isVerifiedIdentityFallbackRoute('/api/memoryXYZ', 'POST')).toBe(false);
    expect(isVerifiedIdentityFallbackRoute('/api/admin/surveys', 'POST')).toBe(false);
  });

  it('既有登入：Supabase access token 經 Auth API 驗證放行', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
    const fetchMock = vi.fn(async () =>
      Response.json({
        id: 'sb-user-1',
        email: 'admin@example.com',
        app_metadata: { role: 'admin' },
        user_metadata: { role: 'student' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const user = await verifyAuthToken('aaa.bbb.ccc');
      expect(user?.uid).toBe('sb-user-1');
      expect(user?.role).toBe('admin');
      expect(fetchMock).toHaveBeenCalledWith(
        'https://example.supabase.co/auth/v1/user',
        expect.objectContaining({
          headers: {
            apikey: 'test-anon-key',
            Authorization: 'Bearer aaa.bbb.ccc',
          },
        })
      );
    } finally {
      vi.unstubAllGlobals();
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    }
  });

  it('既有登入：Supabase 拒絕 token → null（fail-closed）', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('unauthorized', { status: 401 }))
    );
    try {
      await expect(verifyAuthToken('ddd.eee.fff')).resolves.toBeNull();
    } finally {
      vi.unstubAllGlobals();
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    }
  });
});
