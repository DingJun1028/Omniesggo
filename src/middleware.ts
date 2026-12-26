/**
 * Next.js Middleware — Security Headers, CORS, Rate Limiting
 *
 * Applied to all routes by default. Public routes (health, static assets)
 * are explicitly excluded from auth checks.
 *
 * Architecture:
 *   1. Security headers on every response
 *   2. CORS preflight handling
 *   3. Rate limiting via Upstash Redis (in-memory fallback)
 *   4. Optional Firebase token verification for protected API routes
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  isProtectedApiRoute,
  isPublicRoute,
  isVerifiedIdentityFallbackRoute,
  requireAuth,
  stripIdentityHeaders,
  verifyRequestUser,
  withVerifiedIdentity,
} from './lib/route-auth';

// ─── Configuration ──────────────────────────────────────────────────

const ALLOWED_ORIGINS = (process.env.CORS_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const RATE_LIMIT_WINDOW = 60; // seconds
const RATE_LIMIT_MAX = process.env.NODE_ENV === 'production' ? 100 : 1000;

// 路由分類（公開／受保護前綴）正典在 src/lib/route-auth.ts，
// middleware 與 route-layer guard 共用同一清單，避免兩處漂移。
// 本次新增 '/api/admin' 至受保護前綴（過去 admin route 完全未受保護）。

// ─── Security Headers ───────────────────────────────────────────────

function applySecurityHeaders(response: NextResponse): NextResponse {
  const headers = response.headers;

  // Prevent MIME type sniffing
  headers.set('X-Content-Type-Options', 'nosniff');

  // XSS protection (legacy browsers)
  headers.set('X-XSS-Protection', '1; mode=block');

  // Referrer policy
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

  // Permissions policy — allow microphone for speech recognition
  headers.set(
    'Permissions-Policy',
    'microphone=(self), camera=(), geolocation=(), interest-cohort=()'
  );

  // Strict Transport Security (HSTS) — only in production
  if (process.env.NODE_ENV === 'production') {
    headers.set(
      'Strict-Transport-Security',
      'max-age=63072000; includeSubDomains; preload'
    );
  }

  // Content Security Policy — permissive for fonts, workers, translation APIs, and Akkadu iframe relay
  headers.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://static.cloudflareinsights.com https://cdnjs.cloudflare.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com",
      "worker-src 'self' blob:",
      "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://api.mymemory.translated.net https://translate.googleapis.com https://static.cloudflareinsights.com https://cloudflareinsights.com https://*.cloudflareinsights.com https://cdnjs.cloudflare.com https://*.akkadu.ai https://akkadu.ai",
      "frame-src 'self' https://*.akkadu.ai https://akkadu.ai https://www.akkadu.ai",
      "frame-ancestors 'self' https: http:",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ')
  );

  // Remove server identification
  headers.delete('X-Powered-By');
  headers.delete('Server');

  return response;
}

// ─── CORS ───────────────────────────────────────────────────────────

function handleCors(request: NextRequest, response: NextResponse): NextResponse {
  const origin = request.headers.get('Origin') ?? '';

  // In development, allow localhost
  const isDev = process.env.NODE_ENV !== 'production';
  const isLocalhost = origin.includes('localhost') || origin.includes('127.0.0.1');

  if (ALLOWED_ORIGINS.length === 0 && !isDev) {
    // No CORS_ORIGINS configured in production — block cross-origin
    response.headers.set('Access-Control-Allow-Origin', request.headers.get('origin') ?? '');
    response.headers.set('Access-Control-Allow-Credentials', 'false');
  } else if (isDev && isLocalhost) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Credentials', 'true');
  } else if (ALLOWED_ORIGINS.includes(origin)) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Credentials', 'true');
  }

  response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
  response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Request-Id');
  response.headers.set('Access-Control-Max-Age', '86400');

  return response;
}

// ─── Rate Limiting (in-memory, single-instance) ─────────────────────

const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(identifier: string): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  const resetAt = now + RATE_LIMIT_WINDOW * 1000;

  const record = rateLimitStore.get(identifier);

  if (!record || now > record.resetAt) {
    rateLimitStore.set(identifier, { count: 1, resetAt });
    return { allowed: true, remaining: RATE_LIMIT_MAX - 1, resetAt };
  }

  record.count += 1;
  const allowed = record.count <= RATE_LIMIT_MAX;
  return { allowed, remaining: Math.max(0, RATE_LIMIT_MAX - record.count), resetAt: record.resetAt };
}

// Cleanup old entries every 5 minutes (best-effort)
let lastCleanup = Date.now();
function cleanupRateLimitStore() {
  const now = Date.now();
  if (now - lastCleanup < 300_000) return;
  lastCleanup = now;
  for (const [key, record] of rateLimitStore) {
    if (now > record.resetAt) rateLimitStore.delete(key);
  }
}

// Token 驗證已下沉至 src/lib/route-auth.ts（requireAuth），
// middleware 與 route handler 共用；claims 異常永不 throw、fail-closed。

// ─── Middleware Entry ────────────────────────────────────────────────

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ── CORS preflight ──
  if (request.method === 'OPTIONS') {
    const response = new NextResponse(null, { status: 204 });
    return handleCors(request, applySecurityHeaders(response));
  }

  // ── Public routes — skip auth, still apply headers ──
  // 公開路徑亦移除 client 自帶身分 header，防偽造 X-User-Id/X-Auth-Role。
  if (isPublicRoute(pathname)) {
    const response = NextResponse.next({
      request: { headers: stripIdentityHeaders(request.headers) },
    });
    return handleCors(request, applySecurityHeaders(response));
  }

  // ── Rate limiting ──
  cleanupRateLimitStore();
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  const clientId = `${ip}:${pathname}`;
  const { allowed, remaining, resetAt } = checkRateLimit(clientId);

  if (!allowed) {
    return applySecurityHeaders(
      NextResponse.json(
        { error: 'Too many requests', retryAfter: Math.ceil((resetAt - Date.now()) / 1000) },
        { status: 429 }
      )
    );
  }

  // ── Protected API routes — verify token（與 route layer 共用 requireAuth）──
  if (isProtectedApiRoute(pathname)) {
    const auth = await requireAuth(request);
    if ('response' in auth) {
      // auth 失敗回應亦套 CORS，否則瀏覽器無法把 401 暴露給呼叫端
      //（preflight 有 CORS、實際請求 401 無 CORS 的不一致）。
      return handleCors(request, applySecurityHeaders(auth.response));
    }

    // 已驗證身分寫入 request headers 供下游 handler 讀取
    // （舊實作寫在 response headers，handler 讀不到；且未清除偽造值）。
    const response = NextResponse.next({
      request: { headers: withVerifiedIdentity(request, auth.user) },
    });
    response.headers.set('X-RateLimit-Remaining', String(remaining));
    return handleCors(request, applySecurityHeaders(response));
  }

  // ── 身分 fallback 路由（memory POST/DELETE、cron POST）──
  // handler 未設服務金鑰時以 x-user-id 為身分依據；清除偽造 header 後
  // 須驗證 Bearer token 並只轉發已驗證身分，否則 fallback 失效。
  // 驗證失敗不直接拒絕：x-memory-key／x-cron-secret／cron Bearer
  // secret 等服務金鑰路徑原樣交 handler 判定（Authorization 保留）。
  if (isVerifiedIdentityFallbackRoute(pathname, request.method)) {
    const user = await verifyRequestUser(request);
    const response = NextResponse.next({
      request: {
        headers: user
          ? withVerifiedIdentity(request, user)
          : stripIdentityHeaders(request.headers),
      },
    });
    response.headers.set('X-RateLimit-Remaining', String(remaining));
    return handleCors(request, applySecurityHeaders(response));
  }

  // ── All other routes — pass through（移除偽造身分 header）──
  const response = NextResponse.next({
    request: { headers: stripIdentityHeaders(request.headers) },
  });
  response.headers.set('X-RateLimit-Remaining', String(remaining));
  return handleCors(request, applySecurityHeaders(response));
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico
     * - public files
     */
    '/((?!_next/static|_next/image|favicon.ico|assets/).*)',
  ],
};
