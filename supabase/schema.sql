-- TabiLedger Optional Free Cloud Sync Schema (Supabase Postgres + Storage)
-- Run this SQL inside Supabase SQL Editor (https://supabase.com/dashboard)

create extension if not exists "pgcrypto";

-- 1. Wallets
create table if not exists public.wallets (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  type text not null,
  currency text not null,
  initial_balance numeric not null default 0,
  color text not null,
  icon text not null,
  archived boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 2. Trips
create table if not exists public.trips (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  destination text not null,
  prefix_code text not null,
  start_date text not null,
  end_date text not null,
  base_currency text not null default 'THB',
  target_currency text not null default 'JPY',
  total_budget_target numeric not null default 0,
  default_fx_rate numeric not null default 0.23,
  status text not null default 'active',
  funding_sources jsonb not null default '[]'::jsonb,
  side_trips jsonb not null default '[]'::jsonb,
  notes text not null default '',
  updated_at timestamptz not null default now()
);

-- 3. Trip Budgets (Dorm, Fixed, Category Envelopes)
create table if not exists public.trip_budgets (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id text not null references public.trips(id) on delete cascade,
  category_id text not null,
  budget_amount_target numeric not null default 0,
  is_recurring boolean not null default false,
  due_day integer,
  monthly_amount_target numeric,
  updated_at timestamptz not null default now()
);

-- 4. Categories
create table if not exists public.categories (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name_th text not null,
  name_en text not null,
  type text not null,
  icon text not null,
  color text not null,
  scope text not null default 'both',
  cost_group text not null default 'living',
  default_reimbursable boolean not null default false,
  is_fixed_cost boolean not null default false,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now()
);

-- 5. Transactions (supports backdated pre-trip & side-trip tags)
create table if not exists public.transactions (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  transaction_date text not null,
  receipt_date text not null,
  amount numeric not null,
  currency text not null,
  fx_rate numeric not null,
  thb_amount numeric not null,
  wallet_id text not null,
  to_wallet_id text,
  trip_id text,
  category_id text,
  merchant text not null default '',
  note text not null default '',
  expense_phase text,
  tags text[] not null default '{}',
  reimbursement_status text not null default 'personal',
  voucher_code text,
  recurring_rule_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. Receipts Metadata (binary images stored in 'receipts' private bucket)
create table if not exists public.receipts (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  transaction_id text not null references public.transactions(id) on delete cascade,
  file_name text not null,
  mime_type text not null,
  size_bytes integer not null default 0,
  captured_at timestamptz not null default now(),
  remote_path text,
  ocr_metadata jsonb,
  updated_at timestamptz not null default now()
);

-- Enable Row-Level Security
alter table public.wallets enable row level security;
alter table public.trips enable row level security;
alter table public.trip_budgets enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.receipts enable row level security;

create policy "Users manage own wallets" on public.wallets for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own trips" on public.trips for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own trip_budgets" on public.trip_budgets for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own categories" on public.categories for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own transactions" on public.transactions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own receipts" on public.receipts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Private Storage Bucket for Receipt Images
insert into storage.buckets (id, name, public)
values ('receipts', 'receipts', false)
on conflict (id) do nothing;

create policy "Users access own receipt files"
on storage.objects for all
using (bucket_id = 'receipts' and auth.uid()::text = (storage.foldername(name))[1])
with check (bucket_id = 'receipts' and auth.uid()::text = (storage.foldername(name))[1]);
