-- ============================================================
-- supabase/schema.sql — Learning Center Supabase schema
-- 於 Supabase Dashboard → SQL Editor 執行。
-- RLS: owner / staff(admin, TA) 模型 (2026-12-18 收緊，
--      取代起步策略 lc_rw FOR ALL USING(true)；既有專案請改跑
--      migrations/202612180001_lc_rls_tighten.sql，勿重跑本檔建表段)。
-- Realtime: 已加入 publication，前端 postgres_changes 訂閱
--      (RLS 同步過濾事件)。
-- ============================================================

-- 1) submissions ------------------------------------------------
create table if not exists public.lc_submissions (
  id         text primary key,
  user_id    uuid not null,
  type       text not null default 'submission',
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists lc_submissions_user_idx on public.lc_submissions (user_id, created_at desc);

-- 2) profiles ---------------------------------------------------
create table if not exists public.lc_profiles (
  uid          uuid primary key,
  display_name text not null default '',
  email        text not null default '',
  role         text not null default 'student',
  org          text not null default '',
  status       text not null default 'active',
  updated_at   timestamptz not null default now()
);

-- 3) TAs --------------------------------------------------------
create table if not exists public.lc_tas (
  uid                uuid primary key,
  is_ta              boolean not null default false,
  bio                text not null default '',
  slots              jsonb not null default '[]'::jsonb,
  assigned_students  jsonb not null default '[]'::jsonb,
  updated_at         timestamptz not null default now()
);

-- 4) pairings ---------------------------------------------------
create table if not exists public.lc_pairings (
  id         text primary key,
  mentor_uid uuid not null,
  mentee_uid uuid not null,
  status     text not null default 'pending',
  note       text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists lc_pairings_mentor_idx on public.lc_pairings (mentor_uid);
create index if not exists lc_pairings_mentee_idx on public.lc_pairings (mentee_uid);

-- 5) knowledge (RAG) -------------------------------------------
create table if not exists public.lc_knowledge (
  id      text primary key,
  roles   text[] not null default '{}',
  content jsonb not null default '{}'::jsonb
);

-- RLS (收緊版，與 migrations/202612180001_lc_rls_tighten.sql 同步) --
-- ── 輔助函式 (security definer 避免 lc_profiles 政策遞迴) ─────
create or replace function public.lc_current_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.lc_profiles where uid = auth.uid()
$$;

create or replace function public.lc_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.lc_current_role() = 'admin', false)
$$;

create or replace function public.lc_is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.lc_current_role() in ('admin', 'TA'), false)
$$;

revoke all on function public.lc_current_role() from public;
revoke all on function public.lc_is_admin() from public;
revoke all on function public.lc_is_staff() from public;
grant execute on function public.lc_current_role() to authenticated, service_role;
grant execute on function public.lc_is_admin() to authenticated, service_role;
grant execute on function public.lc_is_staff() to authenticated, service_role;

-- ── 防自我升權: 非 admin 不得自改 lc_profiles.role / status ───
-- service_role 與 SQL Editor (auth.uid() 為 null) 不受限，供 bootstrap admin。
create or replace function public.lc_profiles_guard_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.lc_is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.role := 'student';
    new.status := 'active';
  elsif tg_op = 'UPDATE' then
    new.role := old.role;
    new.status := old.status;
  end if;
  return new;
end;
$$;

drop trigger if exists lc_profiles_guard_role on public.lc_profiles;
create trigger lc_profiles_guard_role
  before insert or update on public.lc_profiles
  for each row execute function public.lc_profiles_guard_role();

-- ── 移除全開政策 ──────────────────────────────────────────────
drop policy if exists lc_rw on public.lc_submissions;
drop policy if exists lc_rw on public.lc_profiles;
drop policy if exists lc_rw on public.lc_tas;
drop policy if exists lc_rw on public.lc_pairings;
drop policy if exists lc_ro on public.lc_knowledge;
drop policy if exists lc_rw on public.lc_knowledge;

alter table public.lc_submissions enable row level security;
alter table public.lc_profiles    enable row level security;
alter table public.lc_tas         enable row level security;
alter table public.lc_pairings    enable row level security;
alter table public.lc_knowledge   enable row level security;

-- anon (未登入) 不得寫入任何 lc 表；authenticated 由 RLS 把關
revoke insert, update, delete on public.lc_submissions from anon;
revoke insert, update, delete on public.lc_profiles    from anon;
revoke insert, update, delete on public.lc_tas         from anon;
revoke insert, update, delete on public.lc_pairings    from anon;
revoke insert, update, delete on public.lc_knowledge   from anon;
revoke select on public.lc_submissions from anon;
revoke select on public.lc_profiles    from anon;
revoke select on public.lc_tas         from anon;
revoke select on public.lc_pairings    from anon;
grant select on public.lc_knowledge to anon, authenticated;
grant select, insert, update, delete
  on public.lc_submissions, public.lc_profiles, public.lc_tas,
     public.lc_pairings, public.lc_knowledge
  to authenticated;

-- ── 1) lc_submissions: 本人 + staff ───────────────────────────
drop policy if exists lc_submissions_select on public.lc_submissions;
create policy lc_submissions_select on public.lc_submissions
  for select to authenticated
  using (user_id = auth.uid() or public.lc_is_staff());

drop policy if exists lc_submissions_insert on public.lc_submissions;
create policy lc_submissions_insert on public.lc_submissions
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists lc_submissions_update on public.lc_submissions;
create policy lc_submissions_update on public.lc_submissions
  for update to authenticated
  using (user_id = auth.uid() or public.lc_is_staff())
  with check (user_id = auth.uid() or public.lc_is_staff());

drop policy if exists lc_submissions_delete on public.lc_submissions;
create policy lc_submissions_delete on public.lc_submissions
  for delete to authenticated
  using (user_id = auth.uid() or public.lc_is_staff());

-- ── 2) lc_profiles: 本人 + admin (含 email，不開放 TA 全讀) ──
drop policy if exists lc_profiles_select on public.lc_profiles;
create policy lc_profiles_select on public.lc_profiles
  for select to authenticated
  using (uid = auth.uid() or public.lc_is_admin());

drop policy if exists lc_profiles_insert on public.lc_profiles;
create policy lc_profiles_insert on public.lc_profiles
  for insert to authenticated
  with check (uid = auth.uid() or public.lc_is_admin());

drop policy if exists lc_profiles_update on public.lc_profiles;
create policy lc_profiles_update on public.lc_profiles
  for update to authenticated
  using (uid = auth.uid() or public.lc_is_admin())
  with check (uid = auth.uid() or public.lc_is_admin());

drop policy if exists lc_profiles_delete on public.lc_profiles;
create policy lc_profiles_delete on public.lc_profiles
  for delete to authenticated
  using (uid = auth.uid() or public.lc_is_admin());

-- ── 3) lc_tas: 已啟用 TA 名錄可讀 (預約發現)，寫入限本人/admin ─
drop policy if exists lc_tas_select on public.lc_tas;
create policy lc_tas_select on public.lc_tas
  for select to authenticated
  using (is_ta or uid = auth.uid() or public.lc_is_staff());

drop policy if exists lc_tas_insert on public.lc_tas;
create policy lc_tas_insert on public.lc_tas
  for insert to authenticated
  with check (uid = auth.uid() or public.lc_is_admin());

drop policy if exists lc_tas_update on public.lc_tas;
create policy lc_tas_update on public.lc_tas
  for update to authenticated
  using (uid = auth.uid() or public.lc_is_admin())
  with check (uid = auth.uid() or public.lc_is_admin());

drop policy if exists lc_tas_delete on public.lc_tas;
create policy lc_tas_delete on public.lc_tas
  for delete to authenticated
  using (uid = auth.uid() or public.lc_is_admin());

-- ── 4) lc_pairings: 當事人 (mentor/mentee) + staff ────────────
drop policy if exists lc_pairings_select on public.lc_pairings;
create policy lc_pairings_select on public.lc_pairings
  for select to authenticated
  using (mentor_uid = auth.uid() or mentee_uid = auth.uid() or public.lc_is_staff());

drop policy if exists lc_pairings_insert on public.lc_pairings;
create policy lc_pairings_insert on public.lc_pairings
  for insert to authenticated
  with check (mentor_uid = auth.uid() or mentee_uid = auth.uid() or public.lc_is_staff());

drop policy if exists lc_pairings_update on public.lc_pairings;
create policy lc_pairings_update on public.lc_pairings
  for update to authenticated
  using (mentor_uid = auth.uid() or mentee_uid = auth.uid() or public.lc_is_staff())
  with check (mentor_uid = auth.uid() or mentee_uid = auth.uid() or public.lc_is_staff());

drop policy if exists lc_pairings_delete on public.lc_pairings;
create policy lc_pairings_delete on public.lc_pairings
  for delete to authenticated
  using (mentor_uid = auth.uid() or mentee_uid = auth.uid() or public.lc_is_staff());

-- ── 5) lc_knowledge: 依 roles 唯讀，寫入限 staff ──────────────
-- roles 為空 = 公開；anon 僅 student/公開列；無 profile 的登入者視為 student。
drop policy if exists lc_knowledge_select_anon on public.lc_knowledge;
create policy lc_knowledge_select_anon on public.lc_knowledge
  for select to anon
  using (cardinality(roles) = 0 or 'student' = any (roles));

drop policy if exists lc_knowledge_select on public.lc_knowledge;
create policy lc_knowledge_select on public.lc_knowledge
  for select to authenticated
  using (
    public.lc_is_admin()
    or cardinality(roles) = 0
    or coalesce(public.lc_current_role(), 'student') = any (roles)
  );

drop policy if exists lc_knowledge_insert on public.lc_knowledge;
create policy lc_knowledge_insert on public.lc_knowledge
  for insert to authenticated
  with check (public.lc_is_staff());

drop policy if exists lc_knowledge_update on public.lc_knowledge;
create policy lc_knowledge_update on public.lc_knowledge
  for update to authenticated
  using (public.lc_is_staff())
  with check (public.lc_is_staff());

drop policy if exists lc_knowledge_delete on public.lc_knowledge;
create policy lc_knowledge_delete on public.lc_knowledge
  for delete to authenticated
  using (public.lc_is_staff());


-- Realtime -----------------------------------------------------
alter publication supabase_realtime add table public.lc_submissions;
alter publication supabase_realtime add table public.lc_profiles;
alter publication supabase_realtime add table public.lc_tas;
alter publication supabase_realtime add table public.lc_pairings;
alter publication supabase_realtime add table public.lc_knowledge;
