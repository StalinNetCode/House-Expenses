-- House Expenses – Neon schema (applied to Neon project "house-expenses", London aws-eu-west-2)
-- Login: Neon Auth (Managed Better Auth), email verification by 6-digit code required.
-- Data API (PostgREST) with Neon Auth JWTs; every table is limited by RLS to verified household members.

create table public.household_members (email text primary key, display_name text, created_at timestamptz not null default now());

create or replace function public.is_member() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.household_members m
    join neon_auth."user" u on lower(u.email) = lower(m.email)
    where u.id::text = auth.user_id() and u."emailVerified" and coalesce(u.banned, false) = false)
$$;
revoke all on function public.is_member() from public;
grant execute on function public.is_member() to authenticated;

create table public.categories (name text primary key, sort int not null default 0);
create table public.people (name text primary key, sort int not null default 0);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  sheet_name text not null check (sheet_name ~ '^[A-Z][a-z]{2}_[0-9]{4}$'),  -- Excel sheet, e.g. Oct_2026
  expense_date date not null,
  category text not null,
  amount numeric(12,2) not null,
  amount_formula text,                 -- e.g. 32.9+23.41, written back to Excel as a formula
  purchased_by text,
  remarks text,
  receipt_path text,                   -- key in public.files under receipts/
  ocr_text text,
  sort_order int not null default 0,   -- row position in the sheet (row 4 onwards)
  created_by text default auth.user_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index expenses_sheet_idx on public.expenses (sheet_name, sort_order);
create index expenses_date_idx on public.expenses (expense_date);

-- Receipts and the Excel template (base64), e.g. receipts/2026/Oct_2026/<uuid>.jpg, templates/workbook.xlsx
create table public.files (
  path text primary key check (path ~ '^(receipts|templates)/'),
  content_type text not null,
  size_bytes int,
  data_b64 text not null,
  created_by text default auth.user_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;
create trigger expenses_touch before update on public.expenses for each row execute function public.touch_updated_at();
create trigger files_touch before update on public.files for each row execute function public.touch_updated_at();

alter table public.household_members enable row level security;
alter table public.categories enable row level security;
alter table public.people enable row level security;
alter table public.expenses enable row level security;
alter table public.files enable row level security;

create policy members_all on public.household_members for all to authenticated using ((select public.is_member())) with check ((select public.is_member()));
create policy members_all on public.categories for all to authenticated using ((select public.is_member())) with check ((select public.is_member()));
create policy members_all on public.people for all to authenticated using ((select public.is_member())) with check ((select public.is_member()));
create policy members_all on public.expenses for all to authenticated using ((select public.is_member())) with check ((select public.is_member()));
create policy members_all on public.files for all to authenticated using ((select public.is_member())) with check ((select public.is_member()));

grant select, insert, update, delete on all tables in schema public to authenticated;

-- Remembered item → category choices from receipts (so the same item is sorted automatically next time)
create table public.item_categories (item_key text primary key, category text not null, updated_at timestamptz not null default now());
alter table public.item_categories enable row level security;
create policy members_all on public.item_categories for all to authenticated using ((select public.is_member())) with check ((select public.is_member()));
grant select, insert, update, delete on public.item_categories to authenticated;
