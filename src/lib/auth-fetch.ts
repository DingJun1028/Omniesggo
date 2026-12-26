/**
 * 已驗證 API 呼叫 helper（前端）。
 *
 * 受保護 API（middleware＋route-layer guard）要求 Authorization Bearer
 * token；以既有 Supabase 登入 session 的 access token 帶入呼叫，
 * 不硬編碼任何 token。無 session／Supabase 未設定時不帶 header，
 * 由 API 回 401 呈現錯誤（不 throw、不偽造身分）。
 */
import { supabase } from './supabase-client';

export async function authFetch(
  url: string,
  init?: RequestInit
): Promise<Response> {
  const headers = new Headers(init?.headers);
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      headers.set('Authorization', `Bearer ${session.access_token}`);
    }
  } catch {
    // Supabase 未設定／session 讀取失敗：不帶 token，由 API 回 401 呈現
  }
  return fetch(url, { ...init, headers });
}
