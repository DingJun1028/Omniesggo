import { jsonError, jsonResponse, sanitizeString } from '@lib/api-utils';
import { rateLimit } from '@lib/rate-limit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type ContactIntent = 'contact' | 'demo';
type ContactPlan = 'free' | 'team' | 'enterprise' | 'other';

interface ContactLead {
  id: string;
  intent: ContactIntent;
  name: string;
  email: string;
  company: string;
  phone: string;
  plan: ContactPlan;
  message: string;
  source: string;
  preferredTime: string;
  ip: string;
  createdAt: string;
}

function getEnv(name: string): string {
  return process.env[name]?.trim() || '';
}

function getClientIp(request: Request): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip')?.trim() ||
    'anon'
  );
}

function normalizePlan(value: unknown): ContactPlan {
  if (value === 'pro') return 'team';
  if (value === 'free' || value === 'team' || value === 'enterprise' || value === 'other') {
    return value;
  }
  return 'other';
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function storeLead(lead: ContactLead): Promise<boolean> {
  const supabaseUrl = getEnv('NEXT_PUBLIC_SUPABASE_URL');
  const serviceRoleKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('[contact] Supabase Storage is not configured');
    return false;
  }

  const bucket = 'contact-leads';
  const objectPath = `leads/${lead.createdAt.slice(0, 10)}/${lead.id}.json`;
  const headers = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
    'x-upsert': 'false',
  };

  const upload = async (): Promise<Response> =>
    fetch(`${supabaseUrl}/storage/v1/object/${bucket}/${objectPath}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(lead),
    });

  try {
    let response = await upload();

    if (response.status === 404) {
      const bucketResponse = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ id: bucket, name: bucket, public: false }),
      });
      const bucketText = await bucketResponse.text();
      const alreadyExists =
        bucketResponse.ok ||
        bucketResponse.status === 409 ||
        /already exists|duplicate/i.test(bucketText);

      if (!alreadyExists) {
        console.error('[contact] Failed to create storage bucket', bucketResponse.status, bucketText);
        return false;
      }

      response = await upload();
    }

    if (!response.ok) {
      const text = await response.text();
      console.error('[contact] Failed to store lead', response.status, text);
      return false;
    }

    return true;
  } catch (error) {
    console.error('[contact] Storage request failed', error);
    return false;
  }
}

function formatLeadEmail(lead: ContactLead): string {
  const lines = [
    `類型：${lead.intent === 'demo' ? '產品導覽預約' : '聯絡表單'}`,
    `姓名：${lead.name}`,
    `電子郵件：${lead.email}`,
    `公司：${lead.company || '未填'}`,
    `電話：${lead.phone || '未填'}`,
    `方案：${lead.plan}`,
    `偏好時段：${lead.preferredTime || '未填'}`,
    `來源：${lead.source || '未填'}`,
    `IP：${lead.ip}`,
    `時間：${lead.createdAt}`,
    '',
    '訊息：',
    lead.message,
  ];
  return lines.join('\n');
}

async function sendLeadEmail(lead: ContactLead): Promise<boolean> {
  const apiKey = getEnv('RESEND_API_KEY');
  const from = getEnv('CONTACT_FROM_EMAIL') || getEnv('RESEND_FROM_EMAIL') || getEnv('EMAIL_FROM');
  const to = getEnv('CONTACT_TO_EMAIL') || getEnv('EMAIL_TO');

  if (!apiKey || !from || !to) {
    console.warn('[contact] Email notification is not configured');
    return false;
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [to],
        reply_to: lead.email,
        subject: `[ESGGO] ${lead.intent === 'demo' ? '產品導覽預約' : '聯絡表單'} - ${lead.name}`,
        text: formatLeadEmail(lead),
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      console.error('[contact] Failed to send notification email', response.status, text);
      return false;
    }

    return true;
  } catch (error) {
    console.error('[contact] Email request failed', error);
    return false;
  }
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const limiter = await rateLimit(`contact:${ip}`, 5, 600);

  if (!limiter.success) {
    const response = jsonError('RATE_LIMITED', '送出次數過多，請稍後再試', 429);
    response.headers.set('Retry-After', String(Math.max(1, Math.ceil((limiter.reset - Date.now()) / 1000))));
    return response;
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonError('INVALID_PARAMS', '請求格式錯誤');
  }

  const name = sanitizeString(String(body.name ?? ''), 100);
  const email = sanitizeString(String(body.email ?? ''), 254).toLowerCase();
  const company = sanitizeString(String(body.company ?? ''), 160);
  const phone = sanitizeString(String(body.phone ?? ''), 50);
  const message = sanitizeString(String(body.message ?? ''), 5000);
  const source = sanitizeString(String(body.source ?? ''), 120);
  const preferredTime = sanitizeString(String(body.preferredTime ?? ''), 120);
  const intent: ContactIntent = body.intent === 'demo' ? 'demo' : 'contact';
  const plan = normalizePlan(body.plan);

  if (!name) return jsonError('INVALID_PARAMS', '請填寫姓名');
  if (!email || !isValidEmail(email)) return jsonError('INVALID_PARAMS', '請填寫有效的電子郵件');
  if (!message) return jsonError('INVALID_PARAMS', '請填寫訊息內容');

  const lead: ContactLead = {
    id: crypto.randomUUID(),
    intent,
    name,
    email,
    company,
    phone,
    plan,
    message,
    source,
    preferredTime,
    ip,
    createdAt: new Date().toISOString(),
  };

  const [stored, emailed] = await Promise.all([storeLead(lead), sendLeadEmail(lead)]);

  if (!stored && !emailed) {
    return jsonError('INTERNAL_ERROR', '目前無法送出表單，請直接來信 hello@esggo.co', 503);
  }

  return jsonResponse(
    {
      id: lead.id,
      delivered: {
        stored,
        emailed,
      },
    },
    201
  );
}
