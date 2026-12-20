-- =====================================================================
-- Broker Training & Project Familiarisation Tracker — Supabase Schema
-- 100% Compatible with Supabase Free Tier ($0/month)
-- Run once in: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- =====================================================================

-- 1. Users Table (VP Sales + Dedicated RM Logins)
create table if not exists public.tracker_users (
  id text primary key,
  role text not null check (role in ('vp', 'rm')),
  username text not null unique,
  display_name text not null,
  rm_name text not null default '',
  password_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Enforce case-insensitive unique usernames & RM display names
create unique index if not exists idx_tracker_users_username_lower
  on public.tracker_users (lower(username));

create unique index if not exists idx_tracker_users_rm_name_lower
  on public.tracker_users (lower(rm_name))
  where role = 'rm' and rm_name <> '';

-- 2. Brokers Master Matrix & Milestones Table (A-F + Attendance Sessions)
create table if not exists public.tracker_brokers (
  id text primary key,
  rm_name text not null,
  company_name text not null,
  contact_person text not null default '',
  contact_details text not null default '',
  next_follow_up_date text not null default '',
  remarks text not null default '',
  milestones jsonb not null default '{}'::jsonb,
  reassignment_log jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Enforce SOP Rule: One broker company -> one responsible RM globally (case-insensitive)
create unique index if not exists idx_tracker_brokers_company_lower
  on public.tracker_brokers (lower(company_name));

create index if not exists idx_tracker_brokers_rm_name
  on public.tracker_brokers (rm_name);

-- 3. Daily RM Reports Table (Upserted by RM + Date, includes Total Channel Partners)
create table if not exists public.tracker_daily_reports (
  id text primary key,
  report_date text not null,
  rm_name text not null,
  total_channel_partners integer not null default 0,
  new_contacted integer not null default 0,
  counts jsonb not null default '{"A":0,"B":0,"C":0,"D":0,"E":0,"F":0}'::jsonb,
  total_attendees integer not null default 0,
  fully_trained_count integer not null default 0,
  pending_count integer not null default 0,
  follow_ups jsonb not null default '[]'::jsonb,
  remarks text not null default '',
  signature text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (rm_name, report_date)
);

create index if not exists idx_tracker_daily_date
  on public.tracker_daily_reports (report_date desc);

-- 4. Lock Down Public Access with Row Level Security (RLS)
-- Only the Vercel server API using SUPABASE_SERVICE_ROLE_KEY can access these tables.
alter table public.tracker_users enable row level security;
alter table public.tracker_brokers enable row level security;
alter table public.tracker_daily_reports enable row level security;

-- Note: Your Vercel API auto-seeds VP Sales + your 13 RMs (UTTAM..JENNY)
-- automatically on the first request if tracker_users is empty!
