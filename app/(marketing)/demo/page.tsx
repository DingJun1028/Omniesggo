'use client';

import { useState } from 'react';
import { Calendar, CheckCircle2, Send } from 'lucide-react';
import { Button } from '@esggo/ui';
import { Card, CardContent, CardHeader, CardTitle } from '../../_components/card-primitives';

const EMPTY_FORM = {
  name: '',
  email: '',
  company: '',
  phone: '',
  preferredTime: '',
  message: '',
};

const HIGHLIGHTS = [
  'GRI、CSRD、ESRS 框架與欄位對照',
  '證據整理、版本紀錄與查驗流程',
  '既有資料匯入與跨部門協作方式',
  '依您的現況討論下一步與導入範圍',
];

export default function DemoPage() {
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError('');

    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          intent: 'demo',
          plan: 'other',
          source: `${window.location.pathname}${window.location.search}`,
        }),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;

      if (!response.ok) {
        throw new Error(data?.error || '目前無法送出預約，請直接來信 hello@esggo.co');
      }

      setSubmitted(true);
      setFormData(EMPTY_FORM);
    } catch (err) {
      setError(err instanceof Error ? err.message : '目前無法送出預約，請直接來信 hello@esggo.co');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  if (submitted) {
    return (
      <div className="pt-16 lg:pt-20 min-h-screen flex items-center justify-center">
        <Card className="max-w-md mx-4">
          <CardContent className="p-8 text-center">
            <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/30 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-8 h-8 text-emerald-500" />
            </div>
            <h2 className="text-2xl font-bold text-[var(--text-1)] mb-2">已收到預約</h2>
            <p className="text-[var(--text-2)] mb-6">
              我們會依您留下的聯絡方式確認時段與導覽內容。若急需，也可直接來信 hello@esggo.co。
            </p>
            <Button onClick={() => setSubmitted(false)} variant="primary">
              返回表單
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="pt-16 lg:pt-20">
      <section className="py-16 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-16 items-start">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-1)] px-4 py-2 text-sm font-medium text-[var(--accent-cool)] mb-6">
                <Calendar className="w-4 h-4" />
                30 分鐘線上導覽
              </div>
              <h1 className="text-4xl sm:text-5xl font-bold text-[var(--text-1)] mb-6">
                預約產品導覽
              </h1>
              <p className="text-lg sm:text-xl text-[var(--text-2)] mb-8 leading-relaxed">
                我們會用您的情境走一遍工作流程，從框架對照、資料整理到證據版本紀錄，直接看實際畫面與限制。
              </p>

              <div className="space-y-4 mb-8">
                {HIGHLIGHTS.map((item) => (
                  <div key={item} className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-[var(--accent-cool)] flex-shrink-0 mt-0.5" />
                    <span className="text-[var(--text-2)]">{item}</span>
                  </div>
                ))}
              </div>

              <p className="text-sm text-[var(--text-2)]">
                導覽採預約制，送出後我們會依您留下的聯絡方式確認時段。
              </p>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>選擇您偏好的時段</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <div>
                      <label htmlFor="name" className="block text-sm font-medium text-[var(--text-1)] mb-2">
                        姓名 *
                      </label>
                      <input
                        type="text"
                        id="name"
                        name="name"
                        required
                        maxLength={100}
                        value={formData.name}
                        onChange={handleChange}
                        className="w-full px-4 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] text-[var(--text-1)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-cool)] focus:border-transparent transition-all"
                      />
                    </div>
                    <div>
                      <label htmlFor="email" className="block text-sm font-medium text-[var(--text-1)] mb-2">
                        電子郵件 *
                      </label>
                      <input
                        type="email"
                        id="email"
                        name="email"
                        required
                        maxLength={254}
                        value={formData.email}
                        onChange={handleChange}
                        className="w-full px-4 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] text-[var(--text-1)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-cool)] focus:border-transparent transition-all"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <div>
                      <label htmlFor="company" className="block text-sm font-medium text-[var(--text-1)] mb-2">
                        公司名稱 *
                      </label>
                      <input
                        type="text"
                        id="company"
                        name="company"
                        required
                        maxLength={160}
                        value={formData.company}
                        onChange={handleChange}
                        className="w-full px-4 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] text-[var(--text-1)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-cool)] focus:border-transparent transition-all"
                      />
                    </div>
                    <div>
                      <label htmlFor="phone" className="block text-sm font-medium text-[var(--text-1)] mb-2">
                        聯絡電話
                      </label>
                      <input
                        type="tel"
                        id="phone"
                        name="phone"
                        maxLength={50}
                        value={formData.phone}
                        onChange={handleChange}
                        className="w-full px-4 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] text-[var(--text-1)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-cool)] focus:border-transparent transition-all"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="preferredTime" className="block text-sm font-medium text-[var(--text-1)] mb-2">
                      偏好時段
                    </label>
                    <input
                      type="datetime-local"
                      id="preferredTime"
                      name="preferredTime"
                      value={formData.preferredTime}
                      onChange={handleChange}
                      className="w-full px-4 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] text-[var(--text-1)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-cool)] focus:border-transparent transition-all"
                    />
                  </div>

                  <div>
                    <label htmlFor="message" className="block text-sm font-medium text-[var(--text-1)] mb-2">
                      想優先看的主題 *
                    </label>
                    <textarea
                      id="message"
                      name="message"
                      required
                      rows={5}
                      maxLength={5000}
                      value={formData.message}
                      onChange={handleChange}
                      className="w-full px-4 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-1)] text-[var(--text-1)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-cool)] focus:border-transparent transition-all resize-none"
                      placeholder="例如：GRI 對照、供應鏈資料、證據版本紀錄..."
                    />
                  </div>

                  {error && (
                    <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                      {error}{' '}
                      <a href="mailto:hello@esggo.co" className="font-semibold underline">
                        寫信給我們
                      </a>
                    </div>
                  )}

                  <Button
                    variant="primary"
                    size="lg"
                    disabled={isSubmitting}
                    className="w-full sm:w-auto group"
                  >
                    {isSubmitting ? '送出中...' : '送出預約'}
                    {!isSubmitting && <Send className="w-5 h-5 ml-2 group-hover:translate-x-1 transition-transform" />}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>
    </div>
  );
}