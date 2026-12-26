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
  const ORIGINAL_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const ORIGINAL_SUPABASE_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  beforeAll(() => {
    process.env.LOCAL_JWT_SECRET = TEST_SECRET;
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

  it('admin auth 失敗 401 亦套 CORS headers', async () => {
    const res = await middleware(
      req('/api/admin/surveys', { Origin: 'http://localhost:3000' })
    );
    expect(res.status).toBe(401);
    expect(res.headers.get('access-control-allow-origin')).toBe(
      'http://localhost:3000'
    );
    expect(res.headers.get('access-control-allow-methods')).toContain('DELETE');
  });

  it('memory fallback：有效 token 轉發已驗證身分、偽造值被覆蓋', async () => {
    const token = await sign({ sub: 'u-memory' });
    const res = await middleware(
      new NextRequest('http://localhost/api/memory', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'x-user-id': 'spoofed',
        },
      })
    );
    expect(res.status).not.toBe(401);
    expect(res.headers.get('x-middleware-request-x-user-id')).toBe('u-memory');
  });

  it('memory fallback：僅偽造 x-user-id 不轉發（handler 回 401）', async () => {
    const res = await middleware(
      new NextRequest('http://localhost/api/memory', {
        method: 'DELETE',
        headers: { 'x-user-id': 'spoofed' },
      })
    );
    expect(res.headers.get('x-middleware-request-x-user-id')).toBeNull();
  });

  it('cron fallback：有效 token 轉發已驗證身分', async () => {
    const token = await sign({ sub: 'u-cron' });
    const res = await middleware(
      new NextRequest('http://localhost/api/cron', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
    );
    expect(res.headers.get('x-middleware-request-x-user-id')).toBe('u-cron');
  });

  it('cron 服務金鑰路徑保留：Bearer secret 不被當身分、Authorization 不清除', async () => {
    const res = await middleware(
      new NextRequest('http://localhost/api/cron', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer <redacted>',
          'x-user-id': 'spoofed',
        },
      })
    );
    expect(res.headers.get('x-middleware-request-x-user-id')).toBeNull();
    expect(res.headers.get('x-middleware-request-authorization')).toBe(
      'Bearer <redacted>'
    );
  });

  it('非 ASCII sub 不 throw：身分 header percent-encode 轉發', async () => {
    const token = await sign({ sub: '用戶一' });
    const res = await middleware(
      req('/api/zkp', { Authorization: `Bearer ${token}` })
    );
    expect(res.status).not.toBe(401);
    expect(res.headers.get('x-middleware-request-x-user-id')).toBe(
      encodeURIComponent('用戶一')
    );
  });
});
