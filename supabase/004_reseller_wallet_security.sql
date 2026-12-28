-- ============================================================================
-- Kajufa E-Commerce — 004_reseller_wallet_security.sql
-- Complete Reseller Wallet, Immutable Profit Ledger, Withdrawal Queue,
-- Payout Vault, Customer PII Isolation, Rate Limiting & Audit Logging
-- Currency / Locale: PKR (Rs.)
-- Compatible with:
--   002_secure_checkout.sql (is_service_role, is_admin, profiles, orders)
--   003_quote.sql (pricing & subtotal conventions)
-- Order Status Workflow:
--   pending_verification -> stock_checked -> ordered_from_supplier
--     -> shipped -> delivered | cancelled | returned
-- ============================================================================

begin;

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
-- 0. ENUMS (Idempotent creation)
-- ----------------------------------------------------------------------------
do $$ begin
  create type public.wallet_tx_type as enum (
    'reseller_profit_pending',
    'reseller_profit_released',
    'reseller_profit_cancelled',
    'withdrawal_locked',
    'withdrawal_paid',
    'withdrawal_refunded',
    'admin_adjustment'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payout_method_type as enum ('easypaisa', 'jazzcash', 'bank');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.withdrawal_status as enum ('pending', 'processing', 'paid', 'rejected');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.reseller_profit_status as enum ('none', 'pending', 'released', 'cancelled');
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- 0b. SECURITY HELPERS (Masking, Fresh Auth Check, Encryption Key Reference)
-- ----------------------------------------------------------------------------
create or replace function public.mask_account_number(p_raw text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_clean text := regexp_replace(coalesce(p_raw, ''), '[^A-Za-z0-9]', '', 'g');
  v_len int := length(v_clean);
begin
  if v_len <= 4 then
    return repeat('•', greatest(v_len, 4));
  end if;
  if v_clean ~ '^03[0-9]{9}$' then
    return substring(v_clean from 1 for 4) || '••••' || right(v_clean, 3);
  end if;
  if v_clean ~ '^PK[0-9]{2}[A-Z]{4}[0-9A-Z]{16}$' then
    return substring(v_clean from 1 for 6) || repeat('•', 12) || right(v_clean, 4);
  end if;
  return left(v_clean, 2) || repeat('•', greatest(2, v_len - 5)) || right(v_clean, 3);
end;
$$;

create or replace function public.mask_phone(p_phone text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
begin
  if length(v_digits) < 7 then
    return '•••••••';
  end if;
  return left(v_digits, 4) || '••••' || right(v_digits, 3);
end;
$$;

create or replace function public.is_valid_pak_payout_account(
  p_method public.payout_method_type,
  p_account text
)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_clean text := upper(regexp_replace(coalesce(p_account, ''), '[\s\-]', '', 'g'));
begin
  if p_method in ('easypaisa', 'jazzcash') then
    return v_clean ~ '^(03[0-9]{9}|\+923[0-9]{9})$';
  end if;
  -- Pakistani IBAN (24 chars starting with PK) or 10-20 digit bank account number
  return v_clean ~ '^PK[0-9]{2}[A-Z]{4}[0-9A-Z]{16}$'
      or v_clean ~ '^[0-9]{10,20}$';
end;
$$;

-- Check JWT freshness (<= 15 minutes) for step-up payout edits
create or replace function public.require_fresh_auth(p_max_age_seconds integer default 900)
returns boolean
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_iat text := current_setting('request.jwt.claim.iat', true);
  v_now bigint := extract(epoch from now())::bigint;
begin
  if public.is_service_role() then
    return true;
  end if;
  if v_iat is null or v_iat !~ '^[0-9]+$' then
    return false;
  end if;
  return (v_now - v_iat::bigint) <= greatest(60, p_max_age_seconds);
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. CORE TABLES
-- ----------------------------------------------------------------------------

-- 1a. Reseller / Customer Wallets (all balances >= 0, zero client writes)
create table if not exists public.wallets (
  user_id               uuid primary key references auth.users(id) on delete restrict,
  available_balance_pkr numeric(14,2) not null default 0 check (available_balance_pkr >= 0),
  pending_balance_pkr   numeric(14,2) not null default 0 check (pending_balance_pkr >= 0),
  locked_withdrawal_pkr numeric(14,2) not null default 0 check (locked_withdrawal_pkr >= 0),
  total_earned_pkr      numeric(14,2) not null default 0 check (total_earned_pkr >= 0),
  total_withdrawn_pkr   numeric(14,2) not null default 0 check (total_withdrawn_pkr >= 0),
  is_frozen             boolean not null default false,
  freeze_reason         text,
  updated_at            timestamptz not null default now()
);

-- 1b. Immutable Append-Only Wallet Ledger
create table if not exists public.wallet_transactions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete restrict,
  order_id        uuid references public.orders(id) on delete set null,
  withdrawal_id   uuid,
  tx_type         public.wallet_tx_type not null,
  amount_pkr      numeric(14,2) not null check (amount_pkr > 0),
  idempotency_key text not null unique,
  note            text not null default '' check (length(note) <= 400),
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now()
);

create index if not exists idx_wallet_tx_user_created
  on public.wallet_transactions (user_id, created_at desc);
create index if not exists idx_wallet_tx_order
  on public.wallet_transactions (order_id) where order_id is not null;

-- 1c. Withdrawal Requests (NEVER stores plaintext payout account numbers)
create table if not exists public.withdrawal_requests (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references auth.users(id) on delete restrict,
  amount_pkr            numeric(14,2) not null check (amount_pkr >= 100 and amount_pkr <= 500000),
  payout_method         public.payout_method_type not null,
  account_title         text not null check (length(trim(account_title)) >= 2 and length(account_title) <= 120),
  account_number_masked text not null check (length(account_number_masked) between 4 and 40),
  status                public.withdrawal_status not null default 'pending',
  transaction_ref       text check (transaction_ref is null or length(transaction_ref) <= 120),
  admin_note            text check (admin_note is null or length(admin_note) <= 500),
  idempotency_key       text not null unique,
  processed_by          uuid references auth.users(id) on delete set null,
  processed_at          timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists idx_withdrawals_user_created
  on public.withdrawal_requests (user_id, created_at desc);
create index if not exists idx_withdrawals_status_created
  on public.withdrawal_requests (status, created_at asc);

-- Backfill FK on wallet_transactions.withdrawal_id safely
do $$ begin
  alter table public.wallet_transactions
    add constraint fk_wallet_tx_withdrawal
    foreign key (withdrawal_id) references public.withdrawal_requests(id) on delete set null;
exception when duplicate_object then null; end $$;

-- 1d. Restricted Payout Account Vault (encrypted bytea; ZERO direct client access)
create table if not exists public.payout_account_vault (
  id                       uuid primary key default gen_random_uuid(),
  withdrawal_id            uuid unique references public.withdrawal_requests(id) on delete cascade,
  user_id                  uuid not null references auth.users(id) on delete cascade,
  payout_method            public.payout_method_type not null,
  account_title            text not null,
  account_number_encrypted bytea not null,
  account_number_hash      text not null,
  is_saved_default         boolean not null default false,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

create index if not exists idx_payout_vault_user
  on public.payout_account_vault (user_id);

-- 1e. Saved Masked Payout Preferences (safe for UI display)
create table if not exists public.saved_payout_methods (
  user_id               uuid primary key references auth.users(id) on delete cascade,
  payout_method         public.payout_method_type not null,
  account_title         text not null check (length(trim(account_title)) >= 2 and length(account_title) <= 120),
  account_number_masked text not null,
  last_verified_at      timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

-- 1f. Customer PII Vault (strict column isolation from public & reseller queries)
create table if not exists public.customer_pii_vault (
  order_id              uuid primary key references public.orders(id) on delete cascade,
  customer_user_id      uuid references auth.users(id) on delete set null,
  recipient_name        text not null,
  phone_encrypted       bytea not null,
  phone_masked          text not null,
  street_address_enc    bytea not null,
  city                  text not null,
  cnic_or_note_enc      bytea,
  retention_expires_at  timestamptz not null default (now() + interval '180 days'),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

-- 1g. Security Audit Logs (immutable append-only)
create table if not exists public.audit_logs (
  id           uuid primary key default gen_random_uuid(),
  actor_id     uuid references auth.users(id) on delete set null,
  action       text not null check (length(action) between 2 and 80),
  target_type  text not null check (length(target_type) between 2 and 60),
  target_id    text,
  ip_address   text,
  user_agent   text,
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);

create index if not exists idx_audit_logs_created on public.audit_logs (created_at desc);
create index if not exists idx_audit_logs_actor on public.audit_logs (actor_id, created_at desc);

-- 1h. Server-side Rate Limiting Table
create table if not exists public.security_rate_limits (
  bucket_key   text primary key,
  window_start timestamptz not null default now(),
  hit_count    integer not null default 1 check (hit_count >= 1)
);

-- ----------------------------------------------------------------------------
-- 2. EXTEND public.orders WITH RESELLER PROFIT COLUMNS
-- ----------------------------------------------------------------------------
alter table public.orders
  add column if not exists reseller_user_id       uuid references auth.users(id) on delete set null,
  add column if not exists reseller_profit_pkr    numeric(14,2) not null default 0 check (reseller_profit_pkr >= 0),
  add column if not exists reseller_profit_status public.reseller_profit_status not null default 'none',
  add column if not exists profit_released_at     timestamptz;

create index if not exists idx_orders_reseller_status
  on public.orders (reseller_user_id, reseller_profit_status)
  where reseller_user_id is not null;

-- ----------------------------------------------------------------------------
-- 3. IMMUTABILITY & GUARD TRIGGERS
-- ----------------------------------------------------------------------------

-- Prevent ANY update/delete on append-only wallet_transactions & audit_logs
create or replace function public.block_ledger_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Immutable ledger: % on % is strictly forbidden.', tg_op, tg_table_name
    using errcode = '42501';
end;
$$;

drop trigger if exists trg_wallet_tx_immutable on public.wallet_transactions;
create trigger trg_wallet_tx_immutable
  before update or delete on public.wallet_transactions
  for each row execute function public.block_ledger_mutation();

drop trigger if exists trg_audit_logs_immutable on public.audit_logs;
create trigger trg_audit_logs_immutable
  before update or delete on public.audit_logs
  for each row execute function public.block_ledger_mutation();

-- Prevent client roles from tampering with reseller profit columns on orders
create or replace function public.guard_order_reseller_columns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.is_service_role() or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.reseller_profit_pkr <> 0
       or new.reseller_profit_status <> 'none'::public.reseller_profit_status
       or new.profit_released_at is not null then
      raise exception 'Forbidden: reseller profit fields are server-managed via RPC.'
        using errcode = '42501';
    end if;
    return new;
  end if;
  if new.reseller_user_id is distinct from old.reseller_user_id
     or new.reseller_profit_pkr is distinct from old.reseller_profit_pkr
     or new.reseller_profit_status is distinct from old.reseller_profit_status
     or new.profit_released_at is distinct from old.profit_released_at then
    raise exception 'Forbidden: reseller profit columns cannot be edited directly.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_order_reseller_cols on public.orders;
create trigger trg_guard_order_reseller_cols
  before insert or update on public.orders
  for each row execute function public.guard_order_reseller_columns();

-- ----------------------------------------------------------------------------
-- 4. INTERNAL RATE-LIMIT & AUDIT LOG HELPERS
-- ----------------------------------------------------------------------------
create or replace function public.enforce_rate_limit(
  p_bucket text,
  p_max_hits integer,
  p_window_seconds integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.security_rate_limits%rowtype;
  v_now timestamptz := now();
begin
  insert into public.security_rate_limits (bucket_key, window_start, hit_count)
  values (p_bucket, v_now, 1)
  on conflict (bucket_key) do nothing;

  select * into v_row
  from public.security_rate_limits
  where bucket_key = p_bucket
  for update;

  if v_now - v_row.window_start > make_interval(secs => p_window_seconds) then
    update public.security_rate_limits
      set window_start = v_now, hit_count = 1
      where bucket_key = p_bucket;
  elsif v_row.hit_count >= p_max_hits then
    raise exception 'Rate limit exceeded. Please wait before trying again.'
      using errcode = 'P0001';
  else
    update public.security_rate_limits
      set hit_count = hit_count + 1
      where bucket_key = p_bucket;
  end if;
end;
$$;

revoke all on function public.enforce_rate_limit(text, integer, integer) from public, anon, authenticated;

create or replace function public.write_audit_log(
  p_action text,
  p_target_type text,
  p_target_id text,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_headers jsonb;
  v_ip text;
  v_ua text;
begin
  begin
    v_headers := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;
  v_ip := left(coalesce(v_headers->>'x-forwarded-for', v_headers->>'x-real-ip', ''), 120);
  v_ua := left(coalesce(v_headers->>'user-agent', ''), 240);

  insert into public.audit_logs (actor_id, action, target_type, target_id, ip_address, user_agent, metadata)
  values (auth.uid(), p_action, p_target_type, p_target_id, nullif(v_ip, ''), nullif(v_ua, ''), coalesce(p_metadata, '{}'::jsonb));
end;
$$;

revoke all on function public.write_audit_log(text, text, text, jsonb) from public, anon, authenticated;

-- Encryption key reader (stored strictly in DB setting / Supabase Vault — never hardcoded!)
create or replace function public.kajufa_pii_key()
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_key text := current_setting('app.kajufa_pii_key', true);
begin
  if v_key is null or length(v_key) < 16 then
    raise exception 'Server encryption key app.kajufa_pii_key is not configured.'
      using errcode = '55000';
  end if;
  return v_key;
end;
$$;

revoke all on function public.kajufa_pii_key() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. STRICT ROW LEVEL SECURITY & REVOKED DIRECT WRITES
-- ----------------------------------------------------------------------------
alter table public.wallets enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.withdrawal_requests enable row level security;
alter table public.payout_account_vault enable row level security;
alter table public.saved_payout_methods enable row level security;
alter table public.customer_pii_vault enable row level security;
alter table public.audit_logs enable row level security;
alter table public.security_rate_limits enable row level security;

-- Revoke ALL direct mutations from client roles
revoke insert, update, delete on public.wallets from anon, authenticated;
revoke insert, update, delete on public.wallet_transactions from anon, authenticated;
revoke insert, update, delete on public.withdrawal_requests from anon, authenticated;
revoke all on public.payout_account_vault from anon, authenticated;
revoke insert, update, delete on public.saved_payout_methods from anon, authenticated;
revoke all on public.customer_pii_vault from anon, authenticated;
revoke insert, update, delete on public.audit_logs from anon, authenticated;
revoke all on public.security_rate_limits from anon, authenticated;

-- Wallets: read own or admin
drop policy if exists "wallets_select_own_or_admin" on public.wallets;
create policy "wallets_select_own_or_admin"
  on public.wallets for select
  using (auth.uid() = user_id or public.is_admin());

-- Wallet transactions: read own or admin
drop policy if exists "wallet_tx_select_own_or_admin" on public.wallet_transactions;
create policy "wallet_tx_select_own_or_admin"
  on public.wallet_transactions for select
  using (auth.uid() = user_id or public.is_admin());

-- Withdrawal requests: read own or admin (masked account only!)
drop policy if exists "withdrawals_select_own_or_admin" on public.withdrawal_requests;
create policy "withdrawals_select_own_or_admin"
  on public.withdrawal_requests for select
  using (auth.uid() = user_id or public.is_admin());

-- Saved masked payout preferences: read own or admin
drop policy if exists "saved_payout_select_own_or_admin" on public.saved_payout_methods;
create policy "saved_payout_select_own_or_admin"
  on public.saved_payout_methods for select
  using (auth.uid() = user_id or public.is_admin());

-- Customer PII vault: owning customer or verified admin only (never resellers/public)
drop policy if exists "customer_pii_select_owner_or_admin" on public.customer_pii_vault;
create policy "customer_pii_select_owner_or_admin"
  on public.customer_pii_vault for select
  using (auth.uid() = customer_user_id or public.is_admin());
grant select on public.customer_pii_vault to authenticated;

-- Audit logs: admin read only
drop policy if exists "audit_logs_admin_read" on public.audit_logs;
create policy "audit_logs_admin_read"
  on public.audit_logs for select
  using (public.is_admin());

-- Safe reseller order status view (ZERO customer phone / full street address / PII)
drop view if exists public.public_reseller_orders_safe;
create view public.public_reseller_orders_safe
with (security_invoker = true) as
select
  o.id,
  o.order_number,
  o.status,
  o.city,
  o.subtotal_pkr,
  o.reseller_profit_pkr,
  o.reseller_profit_status,
  o.profit_released_at,
  o.created_at,
  o.updated_at
from public.orders o
where o.reseller_user_id = auth.uid() or public.is_admin();

grant select on public.public_reseller_orders_safe to authenticated;

-- ----------------------------------------------------------------------------
-- 6. ATOMIC SECURITY DEFINER RPCs (FOR UPDATE ROW LOCKS + IDEMPOTENCY)
-- ----------------------------------------------------------------------------

-- 6a. Record pending reseller profit on an order (server-validated cap <= 100% of base subtotal)
create or replace function public.rpc_record_pending_reseller_profit(
  p_order_id    uuid,
  p_reseller_id uuid,
  p_profit_pkr  numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_profit numeric(14,2) := round(coalesce(p_profit_pkr, 0)::numeric, 2);
  v_cap numeric(14,2);
  v_idem text;
begin
  if not (public.is_service_role() or public.is_admin() or auth.uid() = p_reseller_id) then
    raise exception 'Unauthorized caller.' using errcode = '42501';
  end if;

  if p_reseller_id is null or v_profit <= 0 then
    raise exception 'Invalid reseller ID or profit amount (must be > 0).' using errcode = '22023';
  end if;

  -- Abuse limit: max 20 reseller profit recordings per 10 minutes per actor
  perform public.enforce_rate_limit('profit_edit:' || coalesce(auth.uid()::text, 'svc'), 20, 600);

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;

  if v_order.status not in ('pending_verification', 'stock_checked') then
    raise exception 'Cannot attach reseller profit once order status is %.', v_order.status
      using errcode = '22023';
  end if;

  if v_order.reseller_profit_status <> 'none'::public.reseller_profit_status then
    raise exception 'Reseller profit already recorded for this order (status: %).', v_order.reseller_profit_status
      using errcode = '23505';
  end if;

  -- Server-side profit cap: <= 30% of order base catalog subtotal
  v_cap := floor(greatest(0, coalesce(v_order.subtotal_pkr, 0)) * 0.30);
  if v_profit > v_cap then
    raise exception 'Profit exceeds maximum allowed cap (Rs. % max — 30%% of base cost).', v_cap
      using errcode = '22023';
  end if;

  -- Ensure wallet row exists and is not frozen
  insert into public.wallets (user_id) values (p_reseller_id) on conflict (user_id) do nothing;
  perform 1 from public.wallets where user_id = p_reseller_id for update;

  if exists (select 1 from public.wallets where user_id = p_reseller_id and is_frozen = true) then
    raise exception 'Reseller wallet is frozen. Contact Kajufa support.' using errcode = '42501';
  end if;

  v_idem := 'order_pending_profit:' || p_order_id::text;

  update public.orders
    set reseller_user_id = p_reseller_id,
        reseller_profit_pkr = v_profit,
        reseller_profit_status = 'pending'::public.reseller_profit_status,
        updated_at = now()
    where id = p_order_id;

  insert into public.wallet_transactions (
    user_id, order_id, tx_type, amount_pkr, idempotency_key, note, created_by
  ) values (
    p_reseller_id, p_order_id, 'reseller_profit_pending', v_profit, v_idem,
    'Pending reseller profit locked for order awaiting delivery', auth.uid()
  );

  update public.wallets
    set pending_balance_pkr = pending_balance_pkr + v_profit,
        updated_at = now()
    where user_id = p_reseller_id;

  perform public.write_audit_log(
    'reseller_profit_recorded', 'order', p_order_id::text,
    jsonb_build_object('reseller_id', p_reseller_id, 'profit_pkr', v_profit, 'cap_pkr', v_cap)
  );

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'profit_pkr', v_profit, 'status', 'pending');
end;
$$;

revoke all on function public.rpc_record_pending_reseller_profit(uuid, uuid, numeric) from public, anon;
grant execute on function public.rpc_record_pending_reseller_profit(uuid, uuid, numeric) to authenticated, service_role;

-- 6b. Settle pending reseller profit (ADMIN / SERVICE_ROLE ONLY — atomic single release)
create or replace function public.rpc_settle_order_reseller_profit(
  p_order_id uuid,
  p_outcome  text -- 'delivered' | 'cancelled' | 'returned'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_wallet public.wallets%rowtype;
  v_outcome text := lower(trim(coalesce(p_outcome, '')));
  v_idem text;
  v_move numeric(14,2);
begin
  if not (public.is_service_role() or public.is_admin()) then
    raise exception 'Forbidden: only admin or service_role may settle reseller profit.'
      using errcode = '42501';
  end if;

  if v_outcome not in ('delivered', 'cancelled', 'returned') then
    raise exception 'Invalid outcome. Use delivered, cancelled, or returned.' using errcode = '22023';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;

  -- Strictly atomic single-use settlement guard
  if v_order.reseller_user_id is null
     or v_order.reseller_profit_pkr <= 0
     or v_order.reseller_profit_status <> 'pending'::public.reseller_profit_status then
    return jsonb_build_object(
      'ok', false,
      'skipped', true,
      'reason', format('Already settled or no pending profit (status: %s).', v_order.reseller_profit_status)
    );
  end if;

  select * into v_wallet
  from public.wallets
  where user_id = v_order.reseller_user_id
  for update;

  v_move := least(v_order.reseller_profit_pkr, coalesce(v_wallet.pending_balance_pkr, 0));

  if v_outcome = 'delivered' then
    v_idem := 'order_release_profit:' || p_order_id::text;

    update public.orders
      set reseller_profit_status = 'released'::public.reseller_profit_status,
          profit_released_at = now(),
          updated_at = now()
      where id = p_order_id
        and reseller_profit_status = 'pending'::public.reseller_profit_status;

    insert into public.wallet_transactions (
      user_id, order_id, tx_type, amount_pkr, idempotency_key, note, created_by
    ) values (
      v_order.reseller_user_id, p_order_id, 'reseller_profit_released', v_move, v_idem,
      'Profit released after confirmed delivery', auth.uid()
    );

    update public.wallets
      set pending_balance_pkr   = pending_balance_pkr - v_move,
          available_balance_pkr = available_balance_pkr + v_move,
          total_earned_pkr      = total_earned_pkr + v_move,
          updated_at            = now()
      where user_id = v_order.reseller_user_id;

    perform public.write_audit_log(
      'reseller_profit_released', 'order', p_order_id::text,
      jsonb_build_object('reseller_id', v_order.reseller_user_id, 'amount_pkr', v_move)
    );

    return jsonb_build_object('ok', true, 'outcome', 'released', 'amount_pkr', v_move);
  else
    v_idem := 'order_cancel_profit:' || p_order_id::text;

    update public.orders
      set reseller_profit_status = 'cancelled'::public.reseller_profit_status,
          updated_at = now()
      where id = p_order_id
        and reseller_profit_status = 'pending'::public.reseller_profit_status;

    insert into public.wallet_transactions (
      user_id, order_id, tx_type, amount_pkr, idempotency_key, note, created_by
    ) values (
      v_order.reseller_user_id, p_order_id, 'reseller_profit_cancelled', v_move, v_idem,
      format('Pending profit cancelled (%s)', v_outcome), auth.uid()
    );

    update public.wallets
      set pending_balance_pkr = pending_balance_pkr - v_move,
          updated_at = now()
      where user_id = v_order.reseller_user_id;

    perform public.write_audit_log(
      'reseller_profit_cancelled', 'order', p_order_id::text,
      jsonb_build_object('reseller_id', v_order.reseller_user_id, 'amount_pkr', v_move, 'outcome', v_outcome)
    );

    return jsonb_build_object('ok', true, 'outcome', 'cancelled', 'amount_pkr', v_move);
  end if;
end;
$$;

revoke all on function public.rpc_settle_order_reseller_profit(uuid, text) from public, anon;
grant execute on function public.rpc_settle_order_reseller_profit(uuid, text) to authenticated, service_role;

-- 6c. Save/update default payout method (requires fresh auth session <= 15 min)
create or replace function public.rpc_save_payout_method(
  p_method         public.payout_method_type,
  p_account_title  text,
  p_account_number text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := upper(regexp_replace(coalesce(p_account_number, ''), '[\s\-]', '', 'g'));
  v_masked text;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if not public.require_fresh_auth(900) then
    raise exception 'Step-up verification required: please sign in again before changing payout details.'
      using errcode = '42501';
  end if;

  perform public.enforce_rate_limit('payout_save:' || v_uid::text, 5, 3600);

  if length(trim(coalesce(p_account_title, ''))) < 2 then
    raise exception 'Valid account title is required.' using errcode = '22023';
  end if;

  if not public.is_valid_pak_payout_account(p_method, v_clean) then
    raise exception 'Invalid Pakistani mobile number or bank account/IBAN format.' using errcode = '22023';
  end if;

  v_masked := public.mask_account_number(v_clean);

  insert into public.saved_payout_methods (
    user_id, payout_method, account_title, account_number_masked, last_verified_at, updated_at
  ) values (
    v_uid, p_method, trim(p_account_title), v_masked, now(), now()
  )
  on conflict (user_id) do update set
    payout_method = excluded.payout_method,
    account_title = excluded.account_title,
    account_number_masked = excluded.account_number_masked,
    last_verified_at = now(),
    updated_at = now();

  delete from public.payout_account_vault where user_id = v_uid and is_saved_default = true;
  insert into public.payout_account_vault (
    user_id, payout_method, account_title, account_number_encrypted, account_number_hash, is_saved_default
  ) values (
    v_uid, p_method, trim(p_account_title),
    pgp_sym_encrypt(v_clean, public.kajufa_pii_key()),
    encode(digest(v_clean, 'sha256'), 'hex'),
    true
  );

  perform public.write_audit_log(
    'payout_method_updated', 'wallet', v_uid::text,
    jsonb_build_object('method', p_method, 'masked', v_masked)
  );

  return jsonb_build_object('ok', true, 'payout_method', p_method, 'account_number_masked', v_masked);
end;
$$;

revoke all on function public.rpc_save_payout_method(public.payout_method_type, text, text) from public, anon;
grant execute on function public.rpc_save_payout_method(public.payout_method_type, text, text) to authenticated, service_role;

-- 6d. Request Withdrawal (atomic lock available -> locked_withdrawal_pkr)
create or replace function public.rpc_request_withdrawal(
  p_amount_pkr      numeric,
  p_method          public.payout_method_type,
  p_account_title   text,
  p_account_number  text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_amt numeric(14,2) := round(coalesce(p_amount_pkr, 0)::numeric, 2);
  v_clean text := upper(regexp_replace(coalesce(p_account_number, ''), '[\s\-]', '', 'g'));
  v_idem text := trim(coalesce(p_idempotency_key, ''));
  v_masked text;
  v_wallet public.wallets%rowtype;
  v_existing public.withdrawal_requests%rowtype;
  v_wid uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if length(v_idem) < 8 or length(v_idem) > 120 then
    raise exception 'Valid idempotency key is required.' using errcode = '22023';
  end if;

  -- Return existing request safely on retry
  select * into v_existing
  from public.withdrawal_requests
  where idempotency_key = v_idem and user_id = v_uid;

  if found then
    return jsonb_build_object(
      'ok', true, 'idempotent_replay', true,
      'withdrawal_id', v_existing.id, 'status', v_existing.status,
      'amount_pkr', v_existing.amount_pkr, 'account_number_masked', v_existing.account_number_masked
    );
  end if;

  perform public.enforce_rate_limit('withdrawal_req:' || v_uid::text, 3, 3600);

  if v_amt < 100 or v_amt > 500000 then
    raise exception 'Withdrawal amount must be between Rs. 100 and Rs. 500,000.' using errcode = '22023';
  end if;

  if length(trim(coalesce(p_account_title, ''))) < 2 then
    raise exception 'Account holder title is required.' using errcode = '22023';
  end if;

  if not public.is_valid_pak_payout_account(p_method, v_clean) then
    raise exception 'Invalid EasyPaisa / JazzCash / IBAN account number format.' using errcode = '22023';
  end if;

  insert into public.wallets (user_id) values (v_uid) on conflict (user_id) do nothing;

  select * into v_wallet
  from public.wallets
  where user_id = v_uid
  for update;

  if v_wallet.is_frozen then
    raise exception 'Your wallet is currently frozen for security review.' using errcode = '42501';
  end if;

  if v_wallet.available_balance_pkr < v_amt then
    raise exception 'Insufficient available balance (Available: Rs. %).', v_wallet.available_balance_pkr
      using errcode = '22023';
  end if;

  v_masked := public.mask_account_number(v_clean);

  insert into public.withdrawal_requests (
    user_id, amount_pkr, payout_method, account_title, account_number_masked, status, idempotency_key
  ) values (
    v_uid, v_amt, p_method, trim(p_account_title), v_masked, 'pending', v_idem
  ) returning id into v_wid;

  insert into public.payout_account_vault (
    withdrawal_id, user_id, payout_method, account_title, account_number_encrypted, account_number_hash
  ) values (
    v_wid, v_uid, p_method, trim(p_account_title),
    pgp_sym_encrypt(v_clean, public.kajufa_pii_key()),
    encode(digest(v_clean, 'sha256'), 'hex')
  );

  update public.wallets
    set available_balance_pkr = available_balance_pkr - v_amt,
        locked_withdrawal_pkr = locked_withdrawal_pkr + v_amt,
        updated_at = now()
    where user_id = v_uid;

  insert into public.wallet_transactions (
    user_id, withdrawal_id, tx_type, amount_pkr, idempotency_key, note, created_by
  ) values (
    v_uid, v_wid, 'withdrawal_locked', v_amt, 'wd_lock:' || v_idem,
    format('Withdrawal requested via %s (%s)', upper(p_method::text), v_masked), v_uid
  );

  perform public.write_audit_log(
    'withdrawal_requested', 'withdrawal', v_wid::text,
    jsonb_build_object('amount_pkr', v_amt, 'method', p_method, 'masked', v_masked)
  );

  return jsonb_build_object(
    'ok', true, 'withdrawal_id', v_wid, 'status', 'pending',
    'amount_pkr', v_amt, 'account_number_masked', v_masked
  );
end;
$$;

revoke all on function public.rpc_request_withdrawal(numeric, public.payout_method_type, text, text, text) from public, anon;
grant execute on function public.rpc_request_withdrawal(numeric, public.payout_method_type, text, text, text) to authenticated, service_role;

-- 6e. Resolve Withdrawal (ADMIN ONLY: processing | paid | rejected)
create or replace function public.rpc_resolve_withdrawal(
  p_withdrawal_id   uuid,
  p_action          text, -- 'processing' | 'paid' | 'rejected'
  p_transaction_ref text default null,
  p_admin_note      text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_wd public.withdrawal_requests%rowtype;
  v_wallet public.wallets%rowtype;
  v_action text := lower(trim(coalesce(p_action, '')));
  v_tid text := trim(coalesce(p_transaction_ref, ''));
begin
  if not (public.is_service_role() or public.is_admin()) then
    raise exception 'Forbidden: admin access required.' using errcode = '42501';
  end if;

  if v_action not in ('processing', 'paid', 'rejected') then
    raise exception 'Invalid action. Use processing, paid, or rejected.' using errcode = '22023';
  end if;

  select * into v_wd
  from public.withdrawal_requests
  where id = p_withdrawal_id
  for update;

  if not found then
    raise exception 'Withdrawal request not found.' using errcode = 'P0002';
  end if;

  if v_wd.status in ('paid', 'rejected') then
    raise exception 'Withdrawal already finalized with status %.', v_wd.status using errcode = '23505';
  end if;

  if v_action = 'processing' then
    update public.withdrawal_requests
      set status = 'processing',
          admin_note = nullif(trim(coalesce(p_admin_note, '')), ''),
          processed_by = auth.uid(),
          updated_at = now()
      where id = p_withdrawal_id;

    perform public.write_audit_log('withdrawal_processing', 'withdrawal', p_withdrawal_id::text, jsonb_build_object('note', p_admin_note));
    return jsonb_build_object('ok', true, 'status', 'processing');
  end if;

  select * into v_wallet
  from public.wallets
  where user_id = v_wd.user_id
  for update;

  if v_wallet.locked_withdrawal_pkr < v_wd.amount_pkr then
    raise exception 'Ledger integrity error: locked balance lower than withdrawal amount.'
      using errcode = '22000';
  end if;

  if v_action = 'paid' then
    if length(v_tid) < 4 then
      raise exception 'Transaction reference / TID is required to mark withdrawal paid.' using errcode = '22023';
    end if;

    update public.withdrawal_requests
      set status = 'paid',
          transaction_ref = v_tid,
          admin_note = nullif(trim(coalesce(p_admin_note, '')), ''),
          processed_by = auth.uid(),
          processed_at = now(),
          updated_at = now()
      where id = p_withdrawal_id;

    update public.wallets
      set locked_withdrawal_pkr = locked_withdrawal_pkr - v_wd.amount_pkr,
          total_withdrawn_pkr   = total_withdrawn_pkr + v_wd.amount_pkr,
          updated_at = now()
      where user_id = v_wd.user_id;

    insert into public.wallet_transactions (
      user_id, withdrawal_id, tx_type, amount_pkr, idempotency_key, note, created_by
    ) values (
      v_wd.user_id, p_withdrawal_id, 'withdrawal_paid', v_wd.amount_pkr,
      'wd_paid:' || p_withdrawal_id::text,
      format('Paid via %s · TID %s', upper(v_wd.payout_method::text), v_tid), auth.uid()
    );

    perform public.write_audit_log(
      'withdrawal_paid', 'withdrawal', p_withdrawal_id::text,
      jsonb_build_object('amount_pkr', v_wd.amount_pkr, 'tid', v_tid)
    );

    return jsonb_build_object('ok', true, 'status', 'paid', 'transaction_ref', v_tid);
  else
    update public.withdrawal_requests
      set status = 'rejected',
          admin_note = nullif(trim(coalesce(p_admin_note, '')), ''),
          processed_by = auth.uid(),
          processed_at = now(),
          updated_at = now()
      where id = p_withdrawal_id;

    update public.wallets
      set locked_withdrawal_pkr = locked_withdrawal_pkr - v_wd.amount_pkr,
          available_balance_pkr = available_balance_pkr + v_wd.amount_pkr,
          updated_at = now()
      where user_id = v_wd.user_id;

    insert into public.wallet_transactions (
      user_id, withdrawal_id, tx_type, amount_pkr, idempotency_key, note, created_by
    ) values (
      v_wd.user_id, p_withdrawal_id, 'withdrawal_refunded', v_wd.amount_pkr,
      'wd_refund:' || p_withdrawal_id::text,
      format('Withdrawal rejected & refunded (%s)', coalesce(nullif(trim(p_admin_note), ''), 'Review')), auth.uid()
    );

    perform public.write_audit_log(
      'withdrawal_rejected', 'withdrawal', p_withdrawal_id::text,
      jsonb_build_object('amount_pkr', v_wd.amount_pkr, 'reason', p_admin_note)
    );

    return jsonb_build_object('ok', true, 'status', 'rejected');
  end if;
end;
$$;

revoke all on function public.rpc_resolve_withdrawal(uuid, text, text, text) from public, anon;
grant execute on function public.rpc_resolve_withdrawal(uuid, text, text, text) to authenticated, service_role;

-- 6f. Freeze / Unfreeze suspicious wallet (ADMIN ONLY)
create or replace function public.rpc_set_wallet_freeze(
  p_target_user_id uuid,
  p_is_frozen      boolean,
  p_reason         text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not (public.is_service_role() or public.is_admin()) then
    raise exception 'Forbidden: admin access required.' using errcode = '42501';
  end if;

  insert into public.wallets (user_id) values (p_target_user_id) on conflict (user_id) do nothing;

  update public.wallets
    set is_frozen = coalesce(p_is_frozen, false),
        freeze_reason = case when coalesce(p_is_frozen, false) then left(coalesce(p_reason, 'Security review'), 300) else null end,
        updated_at = now()
    where user_id = p_target_user_id;

  perform public.write_audit_log(
    case when p_is_frozen then 'wallet_frozen' else 'wallet_unfrozen' end,
    'wallet', p_target_user_id::text,
    jsonb_build_object('reason', p_reason)
  );

  return jsonb_build_object('ok', true, 'user_id', p_target_user_id, 'is_frozen', p_is_frozen);
end;
$$;

revoke all on function public.rpc_set_wallet_freeze(uuid, boolean, text) from public, anon;
grant execute on function public.rpc_set_wallet_freeze(uuid, boolean, text) to authenticated, service_role;

-- 6g. Audited PII read RPC (admin or owning customer only — logs every read)
create or replace function public.rpc_read_customer_pii(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pii public.customer_pii_vault%rowtype;
  v_key text;
begin
  select * into v_pii from public.customer_pii_vault where order_id = p_order_id;
  if not found then
    raise exception 'Order PII record not found.' using errcode = 'P0002';
  end if;
  if not (public.is_service_role() or public.is_admin() or auth.uid() = v_pii.customer_user_id) then
    raise exception 'Forbidden: you do not have access to this customer PII.' using errcode = '42501';
  end if;

  v_key := public.kajufa_pii_key();
  perform public.write_audit_log('pii_viewed', 'order_pii', p_order_id::text, '{}'::jsonb);

  return jsonb_build_object(
    'order_id', v_pii.order_id,
    'recipient_name', v_pii.recipient_name,
    'phone', pgp_sym_decrypt(v_pii.phone_encrypted, v_key),
    'street_address', pgp_sym_decrypt(v_pii.street_address_enc, v_key),
    'city', v_pii.city,
    'retention_expires_at', v_pii.retention_expires_at
  );
end;
$$;

revoke all on function public.rpc_read_customer_pii(uuid) from public, anon;
grant execute on function public.rpc_read_customer_pii(uuid) to authenticated, service_role;

commit;

-- ============================================================================
-- SECURITY VERIFICATION CHECKLIST (run as authenticated user vs admin in SQL)
-- ============================================================================
-- 1) Direct balance tamper MUST fail (42501 permission denied):
--    SET LOCAL ROLE authenticated;
--    SET LOCAL request.jwt.claims = '{"sub":"<USER_A_UUID>","role":"authenticated"}';
--    UPDATE public.wallets SET available_balance_pkr = 999999 WHERE user_id = '<USER_A_UUID>';
--
-- 2) Cross-user spoof MUST fail:
--    SELECT public.rpc_record_pending_reseller_profit('<ORDER_UUID>', '<USER_B_UUID>', 500);
--    -- Expect: ERROR Unauthorized caller.
--
-- 3) Double-release of profit MUST be blocked (second call returns skipped=true):
--    SELECT public.rpc_settle_order_reseller_profit('<ORDER_UUID>', 'delivered');
--    SELECT public.rpc_settle_order_reseller_profit('<ORDER_UUID>', 'delivered');
--    -- Expect: available_balance_pkr increased ONCE only.
--
-- 4) Withdrawal < Rs. 100 or over balance or while frozen MUST fail.
--    Duplicate idempotency_key returns existing row without double-locking.
--
-- 5) Immutable ledger MUST reject UPDATE/DELETE:
--    DELETE FROM public.wallet_transactions WHERE user_id = '<USER_A_UUID>';
--    -- Expect: ERROR Immutable ledger.
--
-- 6) Cross-customer PII isolation MUST return 0 rows / 42501:
--    SELECT * FROM public.customer_pii_vault WHERE customer_user_id <> auth.uid();
--    SELECT * FROM public.payout_account_vault; -- permission denied for authenticated
-- ============================================================================
