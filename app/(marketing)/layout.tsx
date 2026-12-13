import type { Metadata } from 'next';
import { MarketingHeader } from '../../components/marketing/MarketingHeader';
import { MarketingFooter } from '../../components/marketing/MarketingFooter';

export const metadata: Metadata = {
  title: 'ESGGO | 永續報告書協作平台與 GRI、CSRD、ESRS 框架對照',
  description: 'ESGGO 提供永續報告書協作工作台，對應 GRI 2024、CSRD ESRS 框架，整合重大性矩陣、碳盤查、供應鏈盡調與 5T 證據版本紀錄。',
  keywords: ['ESG報告書', 'GRI', 'CSRD', 'ESRS', '永續報告', '碳盤查', '重大性分析', '供應鏈盡職調查', 'ESG揭露'],
};

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <MarketingHeader />
      <main>{children}</main>
      <MarketingFooter />
    </div>
  );
}
