/**
 * Route-layer auth guard — 未授權拒絕、claims 異常不 throw、公開路徑不誤擋。
 * 以本地 HS256 測試密鑰簽發 token（非真實密鑰，僅測試用）。
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { SignJWT } from 'jose';
import {
  getRoleFromClaims,
  isProtectedApiRoute,
  isPublicRoute,
  matchesRoutePrefix,
  requireAuth,
  stripIdentityHeaders,
  verifyAuthToken,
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
  beforeAll(() => {
    process.env.LOCAL_JWT_SECRET = TEST_SECRET;
  });
  afterAll(() => {
    if (ORIGINAL === undefined) delete process.env.LOCAL_JWT_SECRET;
    else process.env.LOCAL_JWT_SECRET = ORIGINAL;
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
    expect(isPublicRoute('/api/evidence-upload')).toBe(true);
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
});
