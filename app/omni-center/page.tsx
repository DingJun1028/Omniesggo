'use client';

import dynamic from 'next/dynamic';

// OmniCenter 內含 Firebase/Supabase 相容層與瀏覽器專屬 API，
// 在 Cloudflare Worker SSR 時會因 .bind 例外而 500；改為僅在瀏覽器載入。
const OmniCenterClient = dynamic(() => import('./omni-center-client'), { ssr: false });

export default function OmniCenterPage() {
  return <OmniCenterClient />;
}
