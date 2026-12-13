import type { Metadata } from 'next';
import Link from 'next/link';

export const dynamicParams = false;

const PAGES: Record<string, { title: string; updated: string; body: string[]; bullets?: string[] }> = {
  about: {
    title: '關於我們',
    updated: '2026-12-13',
    body: [
      'ESGGO（Omniesggo）是一套以 AI 驅動的永續報告書平台，協助企業在單一工作台完成 GRI 2024、CSRD ESRS 與 ISO 14064 的盤查、分析與申報。',
      '平台整合重大性矩陣、碳盤查（Scope 1/2/3）、供應鏈盡調與 5T Hash Lock 信任封印，讓每一份報告都可追溯、可查驗、可稽核。',
      '我們以「萬能 Omni」為核心設計語言：Omni-Center 全息中樞、OmniMemory 動態記憶與 OmniTag 萬能標籤，構成可擴展的代理協同架構。想一次看完所有能力，請前往 RWD 全能力平台。',
    ],
    bullets: ['聯絡信箱：hello@esggo.co', '電話：+886-2-7743-1006（台北）'],
  },
  privacy: {
    title: '隱私權政策',
    updated: '2026-12-13',
    body: [
      'ESGGO 僅蒐集提供服務所必需的資料（帳號資訊、您上傳的報告文件與盤查數據），用於帳號驗證、報告生成與稽核追蹤，不出售、不出租予第三方。',
      '您上傳的文件與數據儲存於本平台的受控環境，傳輸全程以 TLS 加密；權限採最小原則，僅專案成員可存取其專案資料。',
      '您可隨時要求查詢、更正或刪除個人資料，並可撤回同意。撤回後，本平台將停止處理並依請求刪除相關資料（法令要求保留者除外）。',
    ],
    bullets: ['資料保存：帳號存續期間', '聯繫窗口：hello@esggo.co'],
  },
  terms: {
    title: '服務條款',
    updated: '2026-12-13',
    body: [
      '使用 ESGGO 即表示您同意本條款。您上傳的內容由您享有權利並自負合法性責任；平台僅在提供服務所必需範圍內處理您的內容。',
      '平台功能（AI 生成、碳排計算、文件解析）依現況提供，不對生成結果的法規適用性作最終保證；正式申報前請經專業查驗機構覆核。',
      '我們可能隨服務演進更新本條款，重大變更將於平台公告。持續使用即視為接受更新後條款。',
    ],
    bullets: ['準據法：中華民國法律', '爭議處理：先行協商，協商不成以台灣台北地方法院為管轄法院'],
  },
  'cookie-policy': {
    title: 'Cookie 政策',
    updated: '2026-12-13',
    body: [
      '本平台使用 Cookie 於登入狀態維持、偏好設定（如深淺色主題）與匿名使用統計，不用於跨站追蹤廣告。',
      '絕大多数功能在瀏覽器停用 Cookie 時仍可使用，僅登入狀態與部分偏好設定需要 Cookie 配合。',
    ],
    bullets: ['必要 Cookie：登入與安全', '偏好 Cookie：主題與語言（僅本機儲存）'],
  },
  faq: {
    title: '常見問題',
    updated: '2026-12-13',
    body: ['以下彙整最常見的導入問題；其他問題歡迎來信 hello@esggo.co，會有專人回覆。'],
    bullets: [
      'Q：支援哪些申報框架？A：GRI 2024、CSRD ESRS、ISO 14064-1，並可匯出查驗用證據包。',
      'Q：資料安全嗎？A：TLS 傳輸、專案級權限控管、5T Hash Lock 封印，詳見隱私權政策。',
      'Q：可以試用嗎？A：點選「開始使用」建立帳號即可進入工作台體驗。',
      'Q：如何聯絡我們？A：hello@esggo.co 或電話 +886-2-7743-1006。',
    ],
  },
  changelog: {
    title: '更新日誌',
    updated: '2026-12-13',
    body: ['本頁記錄平台的重要更新（最新在前）。'],
    bullets: [
      '2026-12-13：修復首頁被靜態佔位頁遮蔽的問題；導覽新增 RWD 全能力平台入口；補齊關於、隱私、條款等資訊頁。',
      '2026-11：資料層全面遷移至 Supabase（Prisma 相容層）；驗證契約改用 TypeBox。',
      '2026-10：五大核心設施（A01–A07）上線，導入 5T Hash Lock 信任封印。',
    ],
  },
  blog: {
    title: '部落格',
    updated: '2026-12-13',
    body: [
      '這裡將分享永續申報實務、碳盤查方法學與平台更新。用一杯咖啡的時間，看懂一條申報路徑。',
    ],
    bullets: ['最新：2026-12-13 平台改版與 RWD 全能力平台上線', '專欄：雙重重大性矩陣實作指南（整理中）'],
  },
  docs: {
    title: '使用指南',
    updated: '2026-12-13',
    body: [
      '從建立專案、盤查碳排到匯出報告，ESGGO 的典型流程依序為：建立組織邊界 → 輸入排放源 → 計算 Scope 1/2/3 → 重大性分析 → 生成報告章節 → 封印查驗。',
      'API 使用者可參閱 API 文件頁面，取得健康檢查與主要端點說明。',
    ],
    bullets: ['API 文件：/docs/api', '常見問題：/faq'],
  },
};

export function generateStaticParams() {
  return Object.keys(PAGES).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const page = PAGES[slug];
  return page ? { title: `${page.title} | ESGGO`, description: page.body[0] } : {};
}

export default async function InfoPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = PAGES[slug];
  if (!page) return null;
  return (
    <article className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
      <h1 className="text-3xl lg:text-4xl font-black text-[var(--text-1)]">{page.title}</h1>
      <p className="mt-2 text-sm text-[var(--text-3)]">最後更新：{page.updated}</p>
      <div className="mt-8 space-y-5 text-[var(--text-2)] leading-relaxed">
        {page.body.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
        {page.bullets && (
          <ul className="list-disc pl-6 space-y-2">
            {page.bullets.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="mt-10 flex flex-wrap gap-3">
        <Link href="/rwd-platform" className="inline-flex items-center min-h-[44px] px-5 rounded-xl bg-teal-600 text-white text-sm font-bold hover:bg-teal-700">
          前往 RWD 全能力平台
        </Link>
        <Link href="/contact" className="inline-flex items-center min-h-[44px] px-5 rounded-xl border border-[var(--border)] text-sm font-bold hover:bg-teal-50">
          聯絡我們
        </Link>
      </div>
    </article>
  );
}
