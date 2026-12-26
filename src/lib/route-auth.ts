/**
 * Route/data-layer auth guard — 縱深防禦 (defense in depth)
 *
 * 背景：過去 auth 只存在於 middleware，且僅涵蓋少數前綴；route handler
 * 本身不驗證，一旦 middleware matcher／前綴清單漏掉路徑，handler 直接暴露。
 * 本模組把同一套 token 驗證下沉到 route layer，供 middleware 與各 route
 * handler 共用（單一正典，避免兩處邏輯漂移）：
 *
 *   const auth = await requireAuth(request);
 *   if ('response' in auth) return auth.response; // 401 / 403，fail-closed
 *   // auth.user: { uid, email?, role, claims }
 *
 * 保證：
 * - 永不 throw：claims 形狀異常（null／非物件／role 型別錯誤）、token
 *   損壞、驗證器例外，一律降級為 401 或 role=null，不讓請求 500。
 * - fail-closed：無 token、token 無效、token 無 sub（uid 空）皆拒絕；
 *   未設定任何驗證方式（無 LOCAL_JWT_SECRET 且未啟用 GCP）時全拒，
 *   不因設定缺失而放行。
 * - Edge-safe：僅用 jose（動態 import）與 Web API，middleware 與
 *   Node route handler 皆可使用；不讀 .env 檔、不碰密鑰值輸出。
 * - env 於呼叫時讀取（非模組載入時），密鑰輪替後新請求即生效，
 *   測試亦可逐案設定。
 */

import { NextResponse } from 'next/server';

export type UserRole = 'student' | 'TA' | 'admin';

export interface AuthUser {
  uid: string;
  email?: string;
  role: UserRole | null;
  claims: Record<string, unknown>;
}

export type RequireAuthResult =
  | { user: AuthUser }
  | { response: NextResponse };

// ─── Route classification（middleware 與 route layer 共用單一清單）───

// Routes that skip authentication entirely（公開端點行為不變）
export const PUBLIC_ROUTES: readonly string[] = [
  '/api/healthz',
  '/api/health',
  '/api/health/metrics',
  '/api/evidence-upload',
  '/_next',
  '/favicon.ico',
  '/assets',
  '/public',
];

// Routes that require token verification（middleware 層）
// '/api/admin' 為本次新增：過去 admin route 完全未受保護（見 PR 說明），
// 且 admin handler 另以 requireAuth 做 route-layer 第二道防線。
export const PROTECTED_API_PREFIXES: readonly string[] = [
  '/api/delegation',
  '/api/esg-report',
  '/api/sustain-write',
  '/api/evidence',
  '/api/zkp',
  '/api/omni-agent',
  '/api/admin',
];

/**
 * Segment-aware prefix match：'/api/evidence' 只匹配自身與其子路徑，
 * 不再誤傷／誤放 '/api/evidenceXYZ'（舊 startsWith 兩者皆中）。
 */
export function matchesRoutePrefix(pathname: string, prefix: string): boolean {
  const normalized = prefix.length > 1 ? prefix.replace(/\/+$/, '') : prefix;
  return pathname === normalized || pathname.startsWith(`${normalized}/`);
}

export function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.some((p) => matchesRoutePrefix(pathname, p));
}

export function isProtectedApiRoute(pathname: string): boolean {
  return PROTECTED_API_PREFIXES.some((p) => matchesRoutePrefix(pathname, p));
}

/**
 * 身分 fallback 路由：handler 在未設定服務金鑰（MEMORY_API_KEY／
 * CRON_SECRET）時改以 x-user-id 作為身分依據。middleware 清除偽造
 * 身分 header 後，必須為這些路徑驗證 Bearer token 並只轉發已驗證
 * 身分，否則 fallback 路徑失效；服務金鑰路徑（x-memory-key／
 * x-cron-secret／cron Bearer secret）不受影響、原樣放行給 handler。
 */
export function isVerifiedIdentityFallbackRoute(
  pathname: string,
  method: string
): boolean {
  if (matchesRoutePrefix(pathname, '/api/memory')) {
    return method === 'POST' || method === 'DELETE';
  }
  if (matchesRoutePrefix(pathname, '/api/cron')) {
    return method === 'POST';
  }
  return false;
}

// ─── Claims（永不 throw）─────────────────────────────────────────────

/**
 * 從任意形狀的 claims 取 role。claims 為 null／undefined／陣列／
 * 非物件，或 role 非白名單字串時回 null（舊實作 claims 為 undefined
 * 時直接讀 ['role'] 會 throw，使已驗證請求 500）。
 */
export function getRoleFromClaims(claims: unknown): UserRole | null {
  if (!claims || typeof claims !== 'object' || Array.isArray(claims)) {
    return null;
  }
  const value = (claims as Record<string, unknown>)['role'];
  if (value === 'student' || value === 'TA' || value === 'admin') {
    return value;
  }
  return null;
}

// ─── Token verification（Edge-safe: jose，本地模式優先）──────────────

const FIREBASE_X509_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedKeys: Array<{ kid: string; pem: string }> | null = null;
let keysFetchedAt = 0;

async function getFirebaseKeys(): Promise<Array<{ kid: string; pem: string }>> {
  const now = Date.now();
  if (cachedKeys && now - keysFetchedAt < 3_600_000) return cachedKeys;
  const res = await fetch(FIREBASE_X509_URL, { cache: 'no-store' });
  if (!res.ok) return cachedKeys ?? [];
  const certs: Record<string, string> = await res.json();
  cachedKeys = Object.entries(certs).map(([kid, pem]) => ({ kid, pem }));
  keysFetchedAt = now;
  return cachedKeys;
}

function toAuthUser(payload: Record<string, unknown>): AuthUser | null {
  const uid = typeof payload.sub === 'string' ? payload.sub : '';
  // 無 sub 的 token 不視為已驗證身分（舊實作 uid='' 仍放行）
  if (!uid) return null;
  return {
    uid,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    role: getRoleFromClaims(payload),
    claims: payload,
  };
}

/**
 * 既有登入機制（Supabase Auth，src/lib/auth.ts）簽發的 access token
 * 驗證：以 Supabase Auth API 確認 token 對應的 user（不需在本機保存
 * 簽章密鑰，anon key 為公開值）。未設定 Supabase 公開 env 時回 null。
 * role 僅採信 app_metadata（使用者不可自行竄改），不採 user_metadata。
 */
async function verifySupabaseToken(token: string): Promise<AuthUser | null> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return null;
  // 僅 JWT 形狀 token 才送 Supabase 驗證：cron Bearer secret 等非 JWT
  // 服務憑證不得被轉送至 Auth API。
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
    return null;
  }
  try {
    const res = await fetch(
      `${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`,
      {
        headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(3000),
      }
    );
    if (!res.ok) return null;
    const data: unknown = await res.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const record = data as Record<string, unknown>;
    const uid = typeof record.id === 'string' ? record.id : '';
    if (!uid) return null;
    const appMetadata =
      record.app_metadata &&
      typeof record.app_metadata === 'object' &&
      !Array.isArray(record.app_metadata)
        ? (record.app_metadata as Record<string, unknown>)
        : {};
    const email = typeof record.email === 'string' ? record.email : undefined;
    return {
      uid,
      email,
      role: getRoleFromClaims(appMetadata),
      claims: { sub: uid, email, role: appMetadata.role },
    };
  } catch {
    return null;
  }
}

/**
 * 驗證 Bearer token。任何失敗（格式、簽章、過期、claims 異常、
 * 驗證器例外、未設定驗證方式）一律回 null，永不 throw。
 * 驗證順序：本地 HS256 → Supabase Auth（既有登入）→ GCP（選用）。
 */
export async function verifyAuthToken(token: string): Promise<AuthUser | null> {
  try {
    if (!token) return null;
    const { jwtVerify, importX509, decodeProtectedHeader } = await import('jose');

    // 1. 本地模式優先: HS256 + LOCAL_JWT_SECRET (完全無 GCP 依賴)
    const localSecret = process.env.LOCAL_JWT_SECRET;
    if (localSecret) {
      try {
        // jose v6 無 importHmacKey（舊 middleware 呼叫不存在的 API，
        // 本地 HS256 驗證恆 throw→401）；HS256 金鑰直接以 Uint8Array 傳入。
        const key = new TextEncoder().encode(localSecret);
        const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'] });
        const localUser = toAuthUser(payload as Record<string, unknown>);
        if (localUser) return localUser;
      } catch {
        // 本地驗證失敗不直接拒絕：token 可能來自既有 Supabase 登入，
        // 續走下方驗證；全部失敗才回 null（fail-closed 不變）。
      }
    }

    // 2. 既有登入機制：Supabase Auth access token（admin 頁面等前端
    //    以 supabase.auth.getSession() 取得後帶 Authorization 呼叫）。
    const supabaseUser = await verifySupabaseToken(token);
    if (supabaseUser) return supabaseUser;

    // 3. 選用 GCP 相容 (需 USE_GCP_JWT=true)
    if (process.env.USE_GCP_JWT !== 'true') return null;
    const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? 'esggo';
    const header = decodeProtectedHeader(token);
    const keys = await getFirebaseKeys();
    const key = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
    if (!key) return null;
    const publicKey = await importX509(key.pem, 'RS256');
    const { payload } = await jwtVerify(token, publicKey, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    });
    return toAuthUser(payload as Record<string, unknown>);
  } catch {
    return null;
  }
}

// ─── Route-layer guard ───────────────────────────────────────────────

/**
 * 從 request 的 Bearer token 取已驗證身分；缺 token／驗證失敗回 null，
 * 永不 throw。供 middleware 身分 fallback 路由轉發已驗證身分使用
 *（該處不直接拒絕請求，服務金鑰路徑仍交 handler 判定）。
 */
export async function verifyRequestUser(
  request: Request
): Promise<AuthUser | null> {
  try {
    const authHeader = request.headers.get('Authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) return null;
    return await verifyAuthToken(token);
  } catch {
    return null;
  }
}

/**
 * Route handler 第一行呼叫。未授權回 401、role 不符回 403，
 * 兩者皆為可直接 return 的 NextResponse；成功回 { user }。
 * 永不 throw（外層 catch 降級 401，fail-closed）。
 */
export async function requireAuth(
  request: Request,
  options?: { roles?: readonly UserRole[] }
): Promise<RequireAuthResult> {
  try {
    const authHeader = request.headers.get('Authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) {
      return {
        response: NextResponse.json(
          { error: 'Missing authorization token' },
          { status: 401 }
        ),
      };
    }
    const user = await verifyAuthToken(token);
    if (!user) {
      return {
        response: NextResponse.json(
          { error: 'Invalid or expired token' },
          { status: 401 }
        ),
      };
    }
    if (options?.roles && (!user.role || !options.roles.includes(user.role))) {
      return {
        response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
      };
    }
    return { user };
  } catch {
    return {
      response: NextResponse.json(
        { error: 'Invalid or expired token' },
        { status: 401 }
      ),
    };
  }
}

// ─── Identity headers（防偽造＋正確轉發）──────────────────────────────

export const IDENTITY_HEADERS = ['x-user-id', 'x-user-email', 'x-auth-role'] as const;

/**
 * 移除 client 自帶的身分 header。過去未保護路徑直接放行，
 * client 可偽造 X-User-Id／X-Auth-Role 冒充身分給下游 handler。
 */
export function stripIdentityHeaders(headers: Headers): Headers {
  const cleaned = new Headers(headers);
  for (const name of IDENTITY_HEADERS) cleaned.delete(name);
  return cleaned;
}

/**
 * 已驗證身分寫入「request」headers 供下游 handler 讀取。
 * 舊實作寫在 NextResponse.next() 的 response headers 上，
 * handler 從 request.headers 讀不到，等同未轉發。
 * 身分值先經 encodeIdentityHeaderValue 安全編碼，非 ASCII 不 throw。
 */
/**
 * Header 安全編碼：HTTP header 值只能含可見 ASCII，非 ASCII（如中文
 * sub）或控制字元（換行）直接 Headers.set 會 throw TypeError。
 * 純可見 ASCII 原樣保留（既有 handler 讀值不變）；其餘以
 * encodeURIComponent percent-encode，下游需要原文時 decodeURIComponent
 * 還原。永不 throw（encodeURIComponent 對 lone surrogate 會 throw，
 * 該情形降級為逐碼點 percent-encode）。
 */
export function encodeIdentityHeaderValue(value: string): string {
  if (/^[\x21-\x7E]+$/.test(value)) return value;
  try {
    return encodeURIComponent(value);
  } catch {
    return Array.from(value)
      .map((ch) =>
        /^[\x21-\x7E]$/.test(ch)
          ? ch
          : Array.from(new TextEncoder().encode(ch))
              .map((b) => `%${b.toString(16).toUpperCase().padStart(2, '0')}`)
              .join('')
      )
      .join('');
  }
}

export function withVerifiedIdentity(request: Request, user: AuthUser): Headers {
  const headers = stripIdentityHeaders(request.headers);
  headers.set('x-user-id', encodeIdentityHeaderValue(user.uid));
  if (user.email) headers.set('x-user-email', encodeIdentityHeaderValue(user.email));
  if (user.role) headers.set('x-auth-role', encodeIdentityHeaderValue(user.role));
  return headers;
}
