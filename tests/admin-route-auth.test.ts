/**
 * Admin route-layer auth — 即使繞過 middleware 直接呼叫 handler，
 * 未授權仍被拒（縱深防禦第二道）；有效 token 正常放行。
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { SignJWT } from 'jose';
import { GET as surveysGET, DELETE as surveysDELETE } from '../app/api/admin/surveys/route';
import { GET as resourcesGET } from '../app/api/admin/resources/route';

const TEST_SECRET = 'admin-route-auth-test-secret-not-a-real-key';

async function sign(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(TEST_SECRET));
}

describe('admin route-layer auth', () => {
  const ORIGINAL = process.env.LOCAL_JWT_SECRET;
  beforeAll(() => {
    process.env.LOCAL_JWT_SECRET = TEST_SECRET;
  });
  afterAll(() => {
    if (ORIGINAL === undefined) delete process.env.LOCAL_JWT_SECRET;
    else process.env.LOCAL_JWT_SECRET = ORIGINAL;
  });

  it('surveys GET 缺 token → 401', async () => {
    const res = await surveysGET(new Request('http://localhost/api/admin/surveys'));
    expect(res.status).toBe(401);
  });

  it('surveys DELETE 缺 token → 401', async () => {
    const res = await surveysDELETE(
      new Request('http://localhost/api/admin/surveys?id=1', { method: 'DELETE' })
    );
    expect(res.status).toBe(401);
  });

  it('resources GET 缺 token → 401', async () => {
    const res = await resourcesGET(new Request('http://localhost/api/admin/resources'));
    expect(res.status).toBe(401);
  });

  it('surveys GET 有效 token（無 role claim）→ 200 不 throw', async () => {
    const token = await sign({ sub: 'u1' });
    const res = await surveysGET(
      new Request('http://localhost/api/admin/surveys', {
        headers: { Authorization: `Bearer ${token}` },
      })
    );
    expect(res.status).toBe(200);
  });
});
