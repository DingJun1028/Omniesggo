/**
 * Middleware auth — 公開路徑不誤擋、受保護路徑未授權拒絕、
 * claims 異常不 throw、偽造身分 header 不轉發、已驗證身分正確轉發。
 * （舊測試呼叫不存在的 mod.GET 且斷言恆真，未實際驗證 middleware。）
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';
import { middleware } from './middleware';

const TEST_SECRET = 'middleware-test-secret-not-a-real-key';

async function sign(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(TEST_SECRET));
}

function req(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost${path}`, { headers });
}

describe('middleware auth', () => {
  const ORIGINAL = process.env.LOCAL_JWT_SECRET;
  beforeAll(() => {
    process.env.LOCAL_JWT_SECRET = TEST_SECRET;
  });
  afterAll(() => {
    if (ORIGINAL === undefined) delete process.env.LOCAL_JWT_SECRET;
    else process.env.LOCAL_JWT_SECRET = ORIGINAL;
  });

  it('公開路徑 /api/health 無 token 不誤擋', async () => {
    const res = await middleware(req('/api/health'));
    expect(res.status).not.toBe(401);
  });

  it('公開路徑不轉發偽造 X-User-Id', async () => {
    const res = await middleware(req('/api/health', { 'x-user-id': 'spoofed' }));
    expect(res.headers.get('x-middleware-request-x-user-id')).toBeNull();
  });

  it('受保護路徑缺 token → 401', async () => {
    const res = await middleware(req('/api/zkp'));
    expect(res.status).toBe(401);
  });

  it('admin 路徑缺 token → 401（本次新增受保護前綴）', async () => {
    const res = await middleware(req('/api/admin/surveys'));
    expect(res.status).toBe(401);
  });

  it('claims 異常不 throw：無 role claim 的有效 token 放行', async () => {
    const token = await sign({ sub: 'u1' });
    const res = await middleware(req('/api/zkp', { Authorization: `Bearer ${token}` }));
    expect(res.status).not.toBe(401);
    expect(res.headers.get('x-middleware-request-x-user-id')).toBe('u1');
    expect(res.headers.get('x-middleware-request-x-auth-role')).toBeNull();
  });

  it('已驗證 role 轉發至 request header，偽造值被覆蓋', async () => {
    const token = await sign({ sub: 'u2', role: 'admin' });
    const res = await middleware(
      req('/api/zkp', { Authorization: `Bearer ${token}`, 'x-auth-role': 'student' })
    );
    expect(res.headers.get('x-middleware-request-x-auth-role')).toBe('admin');
  });

  it('segment 邊界：/api/evidenceXYZ 不被誤判受保護', async () => {
    const res = await middleware(req('/api/evidenceXYZ'));
    expect(res.status).not.toBe(401);
  });
});
