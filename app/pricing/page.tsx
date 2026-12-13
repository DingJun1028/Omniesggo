'use client';

import Link from 'next/link';
import { Check, ArrowRight } from 'lucide-react';
import { Button } from '@esggo/ui';
import { motion } from 'framer-motion';

const PLANS = [
  {
    name: 'Free 驗證器',
    price: 'NT$ 0',
    period: '',
    description: '先用 30 天驗證器試用，確認資料與證據流程。',
    features: [
      '1 份示範報告',
      '30 天使用期',
      '單一框架',
      '單一帳號',
      '基本證據上傳',
    ],
    cta: '開始試用',
    href: '/verifier',
    highlight: false,
  },
  {
    name: 'Team',
    price: '洽詢',
    period: '',
    description: '適合需要多人協作與多框架揭露的永續團隊。',
    features: [
      '多人協作與權限',
      '多框架工作區',
      '證據與版本紀錄',
      '匯入與範本支援',
      '依席次與用量報價',
    ],
    cta: '洽詢 Team',
    href: '/contact?plan=team',
    highlight: true,
  },
  {
    name: 'Enterprise',
    price: '客製',
    period: '',
    description: '適合集團、多事業體與需要系統整合的組織。',
    features: [
      '20 席起',
      'API 與 SSO',
      '自訂工作流程與權限',
      '專屬客戶經理',
      '導入培訓與顧問',
      'SLA 與優先支援',
    ],
    cta: '聯絡業務',
    href: '/contact?plan=enterprise',
    highlight: false,
  },
];

export default function PricingPage() {
  return (
    <div className="pt-16 lg:pt-20">
      <section className="py-16 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 text-center">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
          >
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-[var(--text-1)] mb-6">
              方案與報價
            </h1>
            <p className="text-lg sm:text-xl text-[var(--text-2)] max-w-2xl mx-auto">
              Free 可直接開始。Team 與 Enterprise 依席次、框架與導入範圍報價；價格核定後會在此公開。
            </p>
          </motion.div>
        </div>
      </section>

      <section className="pb-16 sm:pb-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8">
            {PLANS.map((plan, index) => (
              <motion.div
                key={plan.name}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: index * 0.1 }}
                className={`relative rounded-2xl border ${
                  plan.highlight
                    ? 'border-[var(--accent-cool)] shadow-lg shadow-[var(--accent-cool-soft)]'
                    : 'border-[var(--border)]'
                } bg-[var(--surface-1)] overflow-hidden`}
              >
                <div className="p-6 lg:p-8">
                  <h3 className="text-2xl font-bold text-[var(--text-1)] mb-2">{plan.name}</h3>
                  <p className="text-[var(--text-2)] mb-6 min-h-[3rem]">{plan.description}</p>
                  <div className="mb-6">
                    <span className="text-4xl lg:text-5xl font-bold text-[var(--text-1)]">{plan.price}</span>
                    <span className="text-[var(--text-2)] ml-2">{plan.period}</span>
                  </div>
                  <Link href={plan.href} className="block mb-8">
                    <Button
                      variant={plan.highlight ? 'primary' : 'secondary'}
                      size="lg"
                      className="w-full group"
                    >
                      {plan.cta}
                      <ArrowRight className="w-5 h-5 ml-2 group-hover:translate-x-1 transition-transform" />
                    </Button>
                  </Link>
                  <ul className="space-y-3">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex items-start gap-3">
                        <Check className="w-5 h-5 text-[var(--accent-cool)] flex-shrink-0 mt-0.5" />
                        <span className="text-[var(--text-2)]">{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </motion.div>
            ))}
          </div>
          <p className="mt-10 text-center text-sm text-[var(--text-2)]">
            需要確認適用範圍或導入方式？
            <Link href="/contact" className="ml-1 font-semibold text-[var(--accent-cool)] hover:underline">
              與我們聯絡
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}
