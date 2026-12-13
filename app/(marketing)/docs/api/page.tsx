import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'API 文件 | ESGGO',
  description: 'ESGGO 平台主要 API 端點說明：健康檢查、標籤系統、報告與盤查相關端點。',
};

const ENDPOINTS: Array<{ method: string; path: string; desc: string }> = [
  { method: 'GET', path: '/api/health', desc: '平台健康檢查，部署驗證用。' },
  { method: 'GET', path: '/api/tags/omni', desc: '萬能 OmniTag 標籤查詢（萬能標籤系統）。' },
  { method: 'GET', path: '/api/user/growth', desc: '使用者成長與任務進度。' },
  { method: 'GET', path: '/api/user/leaderboard', desc: '村莊治理排行榜。' },
  { method: 'POST', path: '/api/sustain-write/v5/evidence', desc: '永續報告 v5 證據上傳與封印。' },
  { method: 'GET', path: '/api/omni-matrix/status', desc: 'OmniMatrix 狀態查詢。' },
];

export default function ApiDocsPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
      <h1 className="text-3xl lg:text-4xl font-black text-[var(--text-1)]">API 文件</h1>
      <p className="mt-4 text-[var(--text-2)] leading-relaxed">
        以下為平台主要端點總覽。所有端點均為 HTTPS，授權相關端點需登入後以會話憑證存取；憑證請勿寫入程式碼，統一走環境變數。
      </p>
      <div className="mt-8 space-y-3">
        {ENDPOINTS.map((e) => (
          <div key={e.path} className="rounded-2xl border border-[var(--border)] p-4 flex flex-col sm:flex-row sm:items-center gap-2">
            <span className="inline-flex w-fit px-2 py-0.5 rounded-md bg-teal-100 text-teal-900 text-xs font-mono font-black">{e.method}</span>
            <code className="font-mono text-sm font-bold text-[var(--text-1)]">{e.path}</code>
            <span className="text-sm text-[var(--text-2)]">{e.desc}</span>
          </div>
        ))}
      </div>
      <Link href="/docs" className="mt-8 inline-flex items-center min-h-[44px] px-5 rounded-xl bg-teal-600 text-white text-sm font-bold hover:bg-teal-700">
        回到使用指南
      </Link>
    </article>
  );
}
