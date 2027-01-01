/**
 * /api/evidence-upload 安全修復 — 公開存取移除＋硬編碼預設憑證 fallback 移除。
 * 未授權拒（401）、env 缺失拒（503，fail-closed）、授權且設定齊全不誤擋（200）。
 * 測試密鑰／MinIO 設定皆為假值，fetch 以 mock 攔截，不連真實儲存。
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { POST } from '../app/api/evidence-upload/route';

const TEST_SECRET = 'evidence-upload-test-secret-not-real';

async function sign(payload: Record<string, unknown>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(TEST_SECRET));
}

function uploadReq(token?: string) {
  const fd = new FormData();
  fd.append('file', new File(['evidence'], 'proof.pdf', { type: 'application/pdf' }));
  return new NextRequest('http://localhost/api/evidence-upload', {
    method: 'POST',
    body: fd,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

const ENV_KEYS = [
  'LOCAL_JWT_SECRET',
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'MINIO_ENDPOINT',
  'MINIO_ACCESS_KEY',
  'MINIO_SECRET_KEY',
  'MINIO_BUCKET',
  'MINIO_REGION',
  'USE_GCP_JWT',
] as const;

describe('evidence-upload auth + fail-closed env', () => {
  const ORIGINAL: Record<string, string | undefined> = {};
  const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));

  beforeAll(() => {
    for (const k of ENV_KEYS) ORIGINAL[k] = process.env[k];
    process.env.LOCAL_JWT_SECRET = TEST_SECRET;
    // 隔離 Supabase 驗證路徑，避免測試打到真實服務
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    // 停用選用 GCP verifier，避免錯誤簽章案例走到憑證抓取（mock fetch）
    delete process.env.USE_GCP_JWT;
    vi.stubGlobal('fetch', fetchMock);
  });

  afterAll(() => {
    for (const k of ENV_KEYS) {
      if (ORIGINAL[k] === undefined) delete process.env[k];
      else process.env[k] = ORIGINAL[k];
    }
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    fetchMock.mockClear();
  });

  function setMinioEnv() {
    process.env.MINIO_ENDPOINT = '127.0.0.1:19001';
    process.env.MINIO_ACCESS_KEY = 'test-access-key';
    process.env.MINIO_SECRET_KEY = 'test-secret-key';
    process.env.MINIO_BUCKET = 'evidence-vault-test';
    delete process.env.MINIO_REGION;
  }

  it('未授權：缺 token → 401，且不連儲存', async () => {
    setMinioEnv();
    const res = await POST(uploadReq());
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('未授權：錯誤簽章 token → 401', async () => {
    setMinioEnv();
    const bad = await new SignJWT({ sub: 'u1' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode('wrong-secret'));
    const res = await POST(uploadReq(bad));
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('env 缺失：授權但 MINIO_SECRET_KEY 未設定 → 503 fail-closed，不以預設憑證連線', async () => {
    setMinioEnv();
    delete process.env.MINIO_SECRET_KEY;
    const token = await sign({ sub: 'u1' });
    const res = await POST(uploadReq(token));
    expect(res.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('env 缺失：MINIO_ENDPOINT／ACCESS_KEY／BUCKET 任一缺失 → 503', async () => {
    const token = await sign({ sub: 'u1' });
    for (const key of ['MINIO_ENDPOINT', 'MINIO_ACCESS_KEY', 'MINIO_BUCKET'] as const) {
      setMinioEnv();
      delete process.env[key];
      const res = await POST(uploadReq(token));
      expect(res.status).toBe(503);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('授權且設定齊全 → 200 不誤擋，簽章使用 env 憑證', async () => {
    setMinioEnv();
    const token = await sign({ sub: 'u1' });
    const res = await POST(uploadReq(token));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { success: boolean };
    expect(body.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toContain('Credential=test-access-key/');
  });
});
