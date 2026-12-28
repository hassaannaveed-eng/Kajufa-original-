-- ============================================================================
-- Kajufa E-Commerce — 002_secure_checkout.sql
-- Hardened RLS, Privilege-Escalation Guards, Server-Side Checkout RPC,
-- Protected Coupon Validation & Verified-Buyer Review Enforcement
-- Currency / Locale: PKR (Rs.)
-- Fulfillment Workflow:
--   pending_verification -> stock_checked -> ordered_from_supplier
--     -> shipped -> delivered -> cancelled / returned
-- ============================================================================

begin;

-- Ensure required extensions exist
create extension if not exists "pgcrypto";

-- Helper: strict service_role detection (Supabase PostgREST sets JWT role)
create or replace function public.is_service_role()
returns boolean
language sql
stable
as $$
  select coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
      or coalesce(auth.role(), '') = 'service_role';
$$;

-- Harden is_admin() so it only trusts database role lookup and never client claims
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated, service_role;

-- Optional: atomic pricing helper matching storefront math (PKR)
create or replace function public.compute_product_unit_price_pkr(
  p_base_price numeric,
  p_margin_type public.margin_type,
  p_profit_margin_value numeric,
  p_discount_basis public.discount_basis,
  p_discount_percent numeric,
  p_variant_delta numeric default 0,
  p_min_allowed_profit numeric default 0
)
returns table (
  pre_discount_price_pkr numeric(12,2),
  discount_amount_pkr numeric(12,2),
  final_unit_price_pkr numeric(12,2),
  supplier_unit_cost_pkr numeric(12,2)
)
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_base numeric := greatest(0, coalesce(p_base_price, 0));
  v_delta numeric := coalesce(p_variant_delta, 0);
  v_min_profit numeric := greatest(0, coalesce(p_min_allowed_profit, 0));
  v_margin_amt numeric;
  v_pre_discount numeric;
  v_pct numeric := least(100, greatest(0, coalesce(p_discount_percent, 0)));
  v_discount_base numeric;
  v_final numeric;
  v_floor numeric;
begin
  if p_margin_type = 'fixed' then
    v_margin_amt := greatest(0, coalesce(p_profit_margin_value, 0));
  else
    v_margin_amt := (v_base * greatest(0, coalesce(p_profit_margin_value, 0))) / 100.0;
  end if;

  v_pre_discount := greatest(0, v_base + v_margin_amt + v_delta);

  if p_discount_basis = 'base_only' then
    v_discount_base := v_base;
  else
    v_discount_base := v_pre_discount;
  end if;

  v_final := v_pre_discount - (v_discount_base * v_pct) / 100.0;
  v_floor := v_base + v_delta + v_min_profit;

  if v_final < v_floor then
    v_final := v_floor;
  end if;

  v_final := round(greatest(0, v_final)::numeric, 2);
  v_pre_discount := round(v_pre_discount::numeric, 2);

  return query select
    v_pre_discount::numeric(12,2),
    round(greatest(0, v_pre_discount - v_final)::numeric, 2)::numeric(12,2),
    v_final::numeric(12,2),
    round(greatest(0, v_base + v_delta)::numeric, 2)::numeric(12,2);
end;
$$;

revoke all on function public.compute_product_unit_price_pkr(
  numeric, public.margin_type, numeric, public.discount_basis, numeric, numeric, numeric
) from public;
grant execute on function public.compute_product_unit_price_pkr(
  numeric, public.margin_type, numeric, public.discount_basis, numeric, numeric, numeric
) to service_role;

-- ============================================================================
-- 1. LOCK profiles.role & profiles.completed_orders_count
--    (Prevent Self-Admin Escalation & Order Count Spoofing)
-- ============================================================================

-- Trigger: enforce immutability of role & completed_orders_count for non-admins
create or replace function public.guard_profile_privileged_columns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Allow server-side service_role and verified admins
  if public.is_service_role() or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.role is distinct from 'customer'::public.user_role then
      raise exception 'Forbidden: new profiles must start with customer role.'
        using errcode = '42501';
    end if;
    if coalesce(new.completed_orders_count, 0) <> 0 then
      raise exception 'Forbidden: completed_orders_count cannot be set by client.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.role is distinct from old.role then
    raise exception 'Forbidden: only admins may change profiles.role.'
      using errcode = '42501';
  end if;

  if new.completed_orders_count is distinct from old.completed_orders_count then
    raise exception 'Forbidden: completed_orders_count is system-managed.'
      using errcode = '42501';
  end if;

  if new.id is distinct from old.id then
    raise exception 'Forbidden: profile id is immutable.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_profile_privileged on public.profiles;
create trigger trg_guard_profile_privileged
  before insert or update on public.profiles
  for each row
  execute function public.guard_profile_privileged_columns();

-- Replace profile policies with strict WITH CHECK role & count lock
drop policy if exists "profiles_own_read" on public.profiles;
drop policy if exists "profiles_own_update" on public.profiles;
drop policy if exists "profiles_own_insert" on public.profiles;
drop policy if exists "profiles_admin_all" on public.profiles;

create policy "profiles_own_read"
  on public.profiles
  for select
  using (auth.uid() = id or public.is_admin());

create policy "profiles_own_insert"
  on public.profiles
  for insert
  with check (
    (auth.uid() = id and role = 'customer'::public.user_role and completed_orders_count = 0)
    or public.is_admin()
  );

create policy "profiles_own_update"
  on public.profiles
  for update
  using (auth.uid() = id or public.is_admin())
  with check (
    public.is_admin()
    or (
      auth.uid() = id
      and role = (select p.role from public.profiles p where p.id = auth.uid())
      and completed_orders_count = (select p.completed_orders_count from public.profiles p where p.id = auth.uid())
    )
  );

-- ============================================================================
-- 2. BLOCK DIRECT CUSTOMER INSERTS ON orders & order_items
--    Enforce Server-Side Pricing, Coupon, Shipping & Logging via place_order()
-- ============================================================================

drop policy if exists "orders_customer_insert" on public.orders;
drop policy if exists "orders_owner_or_admin_read" on public.orders;
drop policy if exists "orders_admin_update" on public.orders;
drop policy if exists "orders_admin_insert" on public.orders;
drop policy if exists "orders_admin_delete" on public.orders;

drop policy if exists "order_items_customer_insert" on public.order_items;
drop policy if exists "order_items_owner_or_admin_read" on public.order_items;
drop policy if exists "order_items_admin_write" on public.order_items;

-- Orders: customers may only read their own non-sensitive rows (see safe view below);
-- writes are strictly forbidden for customers via PostgREST.
create policy "orders_owner_or_admin_read"
  on public.orders
  for select
  using (auth.uid() = user_id or public.is_admin());

create policy "orders_admin_insert"
  on public.orders
  for insert
  with check (public.is_admin() or public.is_service_role());

create policy "orders_admin_update"
  on public.orders
  for update
  using (public.is_admin() or public.is_service_role())
  with check (public.is_admin() or public.is_service_role());

create policy "orders_admin_delete"
  on public.orders
  for delete
  using (public.is_admin() or public.is_service_role());

-- Order items: customers read own rows only; writes are admin / service_role only.
create policy "order_items_owner_or_admin_read"
  on public.order_items
  for select
  using (
    public.is_admin()
    or exists (
      select 1 from public.orders o
      where o.id = order_id and o.user_id = auth.uid()
    )
  );

create policy "order_items_admin_write"
  on public.order_items
  for all
  using (public.is_admin() or public.is_service_role())
  with check (public.is_admin() or public.is_service_role());

-- Explicit table-level privilege hardening to hide supplier cost columns from clients
revoke insert, update, delete on public.orders from anon, authenticated;
revoke insert, update, delete on public.order_items from anon, authenticated;

-- Hide sensitive supplier profit/cost columns from regular SELECT on orders/order_items
revoke select (supplier_cost_total_pkr, expected_net_profit_pkr, supplier_reference, admin_notes)
  on public.orders from anon, authenticated;
revoke select (supplier_unit_cost_pkr)
  on public.order_items from anon, authenticated;

-- Provide a safe customer-facing order summary view (no supplier cost or profit fields)
create or replace view public.customer_orders
with (security_invoker = true) as
select
  o.id,
  o.order_number,
  o.user_id,
  o.status,
  o.payment_method,
  o.payment_proof_url,
  o.recipient_name,
  o.phone,
  o.city,
  o.shipping_zone_id,
  o.street_address,
  o.landmark,
  o.coupon_code,
  o.subtotal_pkr,
  o.product_discount_total_pkr,
  o.coupon_discount_pkr,
  o.shipping_fee_pkr,
  o.total_payable_pkr,
  o.tracking_number,
  o.created_at,
  o.updated_at
from public.orders o
where o.user_id = auth.uid() or public.is_admin();

grant select on public.customer_orders to authenticated;

-- Increment profile completed_orders_count automatically when an order hits delivered
create or replace function public.sync_completed_orders_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'delivered'::public.order_status
     and old.status is distinct from 'delivered'::public.order_status then
    update public.profiles
      set completed_orders_count = completed_orders_count + 1,
          updated_at = now()
      where id = new.user_id;
  elsif old.status = 'delivered'::public.order_status
     and new.status is distinct from 'delivered'::public.order_status then
    update public.profiles
      set completed_orders_count = greatest(0, completed_orders_count - 1),
          updated_at = now()
      where id = new.user_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sync_completed_orders_count on public.orders;
create trigger trg_sync_completed_orders_count
  after update of status on public.orders
  for each row
  execute function public.sync_completed_orders_count();

-- ============================================================================
-- 3. PROTECT coupons (NO CLIENT ENUMERATION) & ENFORCE reviews.is_verified_buyer
-- ============================================================================

drop policy if exists "coupons_auth_read" on public.coupons;
drop policy if exists "coupons_admin_write" on public.coupons;
drop policy if exists "coupons_admin_all" on public.coupons;

-- Only admins and service_role can read/list/manage coupons directly
create policy "coupons_admin_all"
  on public.coupons
  for all
  using (public.is_admin() or public.is_service_role())
  with check (public.is_admin() or public.is_service_role());

revoke select, insert, update, delete on public.coupons from anon, authenticated;

-- Coupon redemptions: owner reads own; NO client writes
drop policy if exists "redemptions_owner_or_admin_read" on public.coupon_redemptions;
drop policy if exists "redemptions_admin_write" on public.coupon_redemptions;

create policy "redemptions_owner_or_admin_read"
  on public.coupon_redemptions
  for select
  using (auth.uid() = user_id or public.is_admin());

create policy "redemptions_admin_write"
  on public.coupon_redemptions
  for all
  using (public.is_admin() or public.is_service_role())
  with check (public.is_admin() or public.is_service_role());

revoke insert, update, delete on public.coupon_redemptions from anon, authenticated;

-- Safe server-side coupon quote validator RPC (returns ONLY validity + discount amount)
create or replace function public.validate_coupon_quote(
  p_code text,
  p_items jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_coupon public.coupons%rowtype;
  v_completed_orders integer := 0;
  v_user_redemptions integer := 0;
  v_subtotal numeric(12,2) := 0;
  v_eligible_subtotal numeric(12,2) := 0;
  v_discount numeric(12,2) := 0;
  v_item record;
  v_prod record;
  v_var_delta numeric(12,2);
  v_qty integer;
  v_unit_price numeric(12,2);
begin
  if v_uid is null then
    return jsonb_build_object(
      'valid', false,
      'reason', 'Please sign in to apply a coupon code.',
      'discount_amount_pkr', 0
    );
  end if;

  if v_code = '' then
    return jsonb_build_object(
      'valid', false,
      'reason', 'Enter a coupon code.',
      'discount_amount_pkr', 0
    );
  end if;

  select * into v_coupon
  from public.coupons c
  where upper(c.code) = v_code
    and c.is_active = true;

  if not found then
    return jsonb_build_object(
      'valid', false,
      'reason', 'Invalid coupon code.',
      'discount_amount_pkr', 0
    );
  end if;

  if now() < v_coupon.starts_at or (v_coupon.expires_at is not null and now() > v_coupon.expires_at) then
    return jsonb_build_object(
      'valid', false,
      'reason', 'Coupon has expired or is not active yet.',
      'discount_amount_pkr', 0
    );
  end if;

  if v_coupon.usage_limit_total is not null and v_coupon.usage_count_total >= v_coupon.usage_limit_total then
    return jsonb_build_object(
      'valid', false,
      'reason', 'This coupon has reached its total usage limit.',
      'discount_amount_pkr', 0
    );
  end if;

  select count(*)::integer into v_user_redemptions
  from public.coupon_redemptions cr
  where cr.coupon_id = v_coupon.id and cr.user_id = v_uid;

  if v_user_redemptions >= v_coupon.usage_limit_per_user then
    return jsonb_build_object(
      'valid', false,
      'reason', 'You have already reached the usage limit for this coupon.',
      'discount_amount_pkr', 0
    );
  end if;

  select coalesce(p.completed_orders_count, 0) into v_completed_orders
  from public.profiles p
  where p.id = v_uid;

  if v_coupon.first_order_only and v_completed_orders > 0 then
    return jsonb_build_object(
      'valid', false,
      'reason', 'This coupon is valid for first orders only.',
      'discount_amount_pkr', 0
    );
  end if;

  -- Compute subtotal from server-side catalog prices using either supplied item IDs or cart_items
  if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0 then
    for v_item in
      select
        (elem->>'product_id')::uuid as product_id,
        nullif(elem->>'variant_id', '')::uuid as variant_id,
        greatest(1, coalesce((elem->>'quantity')::integer, 1)) as quantity
      from jsonb_array_elements(p_items) elem
    loop
      select id, category_id, final_unit_price_pkr, is_active into v_prod
      from public.products where id = v_item.product_id and is_active = true;
      if found then
        v_var_delta := 0;
        if v_item.variant_id is not null then
          select coalesce(pv.price_delta_pkr, 0) into v_var_delta
          from public.product_variants pv
          where pv.id = v_item.variant_id and pv.product_id = v_prod.id and pv.is_active = true;
        end if;
        v_unit_price := round(greatest(0, v_prod.final_unit_price_pkr + coalesce(v_var_delta, 0)), 2);
        v_qty := v_item.quantity;
        v_subtotal := v_subtotal + (v_unit_price * v_qty);
        if (v_coupon.eligible_product_id is null or v_prod.id = v_coupon.eligible_product_id)
           and (v_coupon.eligible_category_id is null or v_prod.category_id = v_coupon.eligible_category_id) then
          v_eligible_subtotal := v_eligible_subtotal + (v_unit_price * v_qty);
        end if;
      end if;
    end loop;
  else
    for v_item in
      select ci.product_id, ci.variant_id, ci.quantity
      from public.cart_items ci
      where ci.user_id = v_uid
    loop
      select id, category_id, final_unit_price_pkr, is_active into v_prod
      from public.products where id = v_item.product_id and is_active = true;
      if found then
        v_var_delta := 0;
        if v_item.variant_id is not null then
          select coalesce(pv.price_delta_pkr, 0) into v_var_delta
          from public.product_variants pv
          where pv.id = v_item.variant_id and pv.product_id = v_prod.id and pv.is_active = true;
        end if;
        v_unit_price := round(greatest(0, v_prod.final_unit_price_pkr + coalesce(v_var_delta, 0)), 2);
        v_subtotal := v_subtotal + (v_unit_price * v_item.quantity);
        if (v_coupon.eligible_product_id is null or v_prod.id = v_coupon.eligible_product_id)
           and (v_coupon.eligible_category_id is null or v_prod.category_id = v_coupon.eligible_category_id) then
          v_eligible_subtotal := v_eligible_subtotal + (v_unit_price * v_item.quantity);
        end if;
      end if;
    end loop;
  end if;

  if v_subtotal < v_coupon.min_subtotal_pkr then
    return jsonb_build_object(
      'valid', false,
      'reason', format('Minimum order Rs. %s required.', round(v_coupon.min_subtotal_pkr, 0)),
      'discount_amount_pkr', 0
    );
  end if;

  if v_eligible_subtotal <= 0 then
    return jsonb_build_object(
      'valid', false,
      'reason', 'This coupon is not eligible for the items in your cart.',
      'discount_amount_pkr', 0
    );
  end if;

  if v_coupon.discount_type = 'percent'::public.discount_type then
    v_discount := round((v_eligible_subtotal * v_coupon.discount_value) / 100.0, 2);
  else
    v_discount := round(v_coupon.discount_value, 2);
  end if;

  if v_coupon.max_discount_pkr is not null then
    v_discount := least(v_discount, round(v_coupon.max_discount_pkr, 2));
  end if;
  v_discount := least(v_discount, v_eligible_subtotal);

  return jsonb_build_object(
    'valid', true,
    'code', v_code,
    'discount_amount_pkr', v_discount,
    'description', coalesce(v_coupon.description, 'Coupon applied')
  );
end;
$$;

revoke all on function public.validate_coupon_quote(text, jsonb) from public;
grant execute on function public.validate_coupon_quote(text, jsonb) to authenticated, service_role;

-- Verified Buyer Review Enforcement Trigger
create or replace function public.enforce_verified_buyer_review()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_delivered_order_id uuid;
begin
  -- Admins/service_role may override explicitly if needed
  if public.is_service_role() or public.is_admin() then
    return new;
  end if;

  -- Lock user_id on insert/update to the authenticated user
  if auth.uid() is null or new.user_id is distinct from auth.uid() then
    raise exception 'Forbidden: review user_id must match authenticated user.'
      using errcode = '42501';
  end if;

  -- Always derive is_verified_buyer server-side from delivered orders only
  select o.id into v_delivered_order_id
  from public.orders o
  join public.order_items oi on oi.order_id = o.id
  where o.user_id = new.user_id
    and o.status = 'delivered'::public.order_status
    and oi.product_id = new.product_id
  order by o.created_at desc
  limit 1;

  if v_delivered_order_id is not null then
    new.is_verified_buyer := true;
    new.order_id := v_delivered_order_id;
  else
    new.is_verified_buyer := false;
    new.order_id := null;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_verified_buyer_review on public.reviews;
create trigger trg_enforce_verified_buyer_review
  before insert or update on public.reviews
  for each row
  execute function public.enforce_verified_buyer_review();

drop policy if exists "reviews_owner_write" on public.reviews;
drop policy if exists "reviews_owner_insert" on public.reviews;
drop policy if exists "reviews_owner_update" on public.reviews;
drop policy if exists "reviews_owner_delete" on public.reviews;

create policy "reviews_owner_insert"
  on public.reviews
  for insert
  with check (auth.uid() = user_id or public.is_admin());

create policy "reviews_owner_update"
  on public.reviews
  for update
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

create policy "reviews_owner_delete"
  on public.reviews
  for delete
  using (auth.uid() = user_id or public.is_admin());

-- ============================================================================
-- 4. SERVER-SIDE place_order(...) RPC (SECURITY DEFINER)
--    Recomputes ALL prices, discounts, coupons, shipping & profit server-side.
--    Does NOT auto-deduct stock (matches semi-automated Markaz workflow).
-- ============================================================================

create or replace function public.place_order(
  p_recipient_name text,
  p_phone text,
  p_city text,
  p_street_address text,
  p_landmark text default null,
  p_payment_method public.payment_method default 'cod',
  p_payment_proof_url text default null,
  p_coupon_code text default null,
  p_items jsonb default null -- optional: [{"product_id": "...", "variant_id": "...", "quantity": 1}]; defaults to cart_items
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_phone_clean text := regexp_replace(btrim(coalesce(p_phone, '')), '[\s\-]', '', 'g');
  v_city text := btrim(coalesce(p_city, ''));
  v_settings public.store_settings%rowtype;
  v_order_id uuid;
  v_order_number text;
  v_item record;
  v_prod public.products%rowtype;
  v_var public.product_variants%rowtype;
  v_has_variant boolean;
  v_qty integer;
  v_available_stock integer;
  v_unit_price numeric(12,2);
  v_pre_discount_unit numeric(12,2);
  v_unit_cost numeric(12,2);
  v_line_total numeric(12,2);
  v_subtotal numeric(12,2) := 0;
  v_product_discount_total numeric(12,2) := 0;
  v_supplier_cost_total numeric(12,2) := 0;
  v_total_units integer := 0;
  v_total_grams bigint := 0;
  v_coupon public.coupons%rowtype;
  v_coupon_id uuid := null;
  v_coupon_code_applied text := null;
  v_coupon_discount numeric(12,2) := 0;
  v_eligible_subtotal numeric(12,2) := 0;
  v_completed_orders integer := 0;
  v_user_redemptions integer := 0;
  v_zone public.shipping_zones%rowtype;
  v_zone_found boolean := false;
  v_net_merch numeric(12,2);
  v_billable_kg numeric;
  v_shipping_fee numeric(12,2) := 0;
  v_total_payable numeric(12,2) := 0;
  v_expected_profit numeric(12,2) := 0;
  v_items_snapshot jsonb := '[]'::jsonb;
  v_normalized_items jsonb;
begin
  -- 4.1 Mandatory authentication check
  if v_uid is null then
    raise exception 'Authentication required to place an order.'
      using errcode = '42501';
  end if;

  -- 4.2 Input & Pakistan phone validation (03XXXXXXXXX or +923XXXXXXXXX)
  if length(btrim(coalesce(p_recipient_name, ''))) < 2 then
    raise exception 'Recipient name is required.';
  end if;
  if v_phone_clean !~ '^(03[0-9]{9}|\+923[0-9]{9})$' then
    raise exception 'Enter a valid Pakistani mobile number (03XX-XXXXXXX or +923XXXXXXXXX).';
  end if;
  if length(v_city) < 2 then
    raise exception 'Delivery city is required.';
  end if;
  if length(btrim(coalesce(p_street_address, ''))) < 6 then
    raise exception 'Complete street address is required.';
  end if;
  if p_payment_method = 'wallet_proof'::public.payment_method
     and length(btrim(coalesce(p_payment_proof_url, ''))) < 8 then
    raise exception 'Payment proof URL is required for wallet proof payments.';
  end if;

  select * into v_settings from public.store_settings where id = 1;

  -- 4.3 Resolve requested items from explicit argument or authenticated cart_items
  if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 0 then
    v_normalized_items := p_items;
  else
    select coalesce(
      jsonb_agg(jsonb_build_object(
        'product_id', ci.product_id,
        'variant_id', ci.variant_id,
        'quantity', ci.quantity
      )),
      '[]'::jsonb
    )
    into v_normalized_items
    from public.cart_items ci
    where ci.user_id = v_uid;
  end if;

  if jsonb_array_length(v_normalized_items) = 0 then
    raise exception 'Your cart is empty.';
  end if;

  -- 4.4 Validate each product/variant & recompute unit prices from authoritative products table
  for v_item in
    select
      (elem->>'product_id')::uuid as product_id,
      nullif(elem->>'variant_id', '')::uuid as variant_id,
      (elem->>'quantity')::integer as quantity
    from jsonb_array_elements(v_normalized_items) elem
  loop
    v_qty := coalesce(v_item.quantity, 0);
    if v_qty <= 0 or v_qty > 50 then
      raise exception 'Invalid quantity % for product %.', v_qty, v_item.product_id;
    end if;

    select * into v_prod
    from public.products p
    where p.id = v_item.product_id
      and p.is_active = true
    for share;

    if not found then
      raise exception 'One or more products are unavailable or inactive.';
    end if;

    v_has_variant := false;
    v_var := null;
    if v_item.variant_id is not null then
      select * into v_var
      from public.product_variants pv
      where pv.id = v_item.variant_id
        and pv.product_id = v_prod.id
        and pv.is_active = true
      for share;
      if not found then
        raise exception 'Selected variant for "%" is no longer available.', v_prod.title;
      end if;
      v_has_variant := true;
      v_available_stock := v_var.stock_qty;
    else
      v_available_stock := v_prod.stock_qty;
    end if;

    -- Verify stock without deducting (Markaz fulfillment verifies live supplier stock first)
    if v_available_stock < v_qty then
      raise exception 'Insufficient stock for "%" (available: %).', v_prod.title, v_available_stock;
    end if;

    if p_payment_method = 'cod'::public.payment_method and not v_prod.cod_available then
      raise exception 'Cash on Delivery is not available for "%".', v_prod.title;
    end if;

    -- Compute authoritative unit pricing + supplier cost
    select cp.pre_discount_price_pkr, cp.final_unit_price_pkr, cp.supplier_unit_cost_pkr
      into v_pre_discount_unit, v_unit_price, v_unit_cost
    from public.compute_product_unit_price_pkr(
      v_prod.base_price_pkr,
      v_prod.margin_type,
      v_prod.profit_margin_value,
      v_prod.discount_basis,
      v_prod.product_discount_percent,
      case when v_has_variant then coalesce(v_var.price_delta_pkr, 0) else 0 end,
      0
    ) cp;

    v_line_total := round(v_unit_price * v_qty, 2);
    v_subtotal := v_subtotal + v_line_total;
    v_product_discount_total := v_product_discount_total
      + round(greatest(0, v_pre_discount_unit - v_unit_price) * v_qty, 2);
    v_supplier_cost_total := v_supplier_cost_total + round(v_unit_cost * v_qty, 2);
    v_total_units := v_total_units + v_qty;
    v_total_grams := v_total_grams + (coalesce(v_prod.weight_grams, 500) * v_qty);

    v_items_snapshot := v_items_snapshot || jsonb_build_object(
      'product_id', v_prod.id,
      'category_id', v_prod.category_id,
      'variant_id', case when v_has_variant then v_var.id else null end,
      'sku_snapshot', case
        when v_has_variant and coalesce(v_var.sku_suffix, '') <> ''
          then v_prod.sku || '-' || v_var.sku_suffix
        else v_prod.sku
      end,
      'title_snapshot', v_prod.title,
      'variant_name_snapshot', case when v_has_variant then v_var.variant_name else null end,
      'quantity', v_qty,
      'unit_price_pkr', v_unit_price,
      'line_total_pkr', v_line_total,
      'supplier_unit_cost_pkr', v_unit_cost
    );
  end loop;

  -- 4.5 Validate & apply coupon atomically under row lock (FOR UPDATE)
  if length(btrim(coalesce(p_coupon_code, ''))) > 0 then
    select * into v_coupon
    from public.coupons c
    where upper(c.code) = upper(btrim(p_coupon_code))
      and c.is_active = true
    for update;

    if not found then
      raise exception 'Invalid coupon code.';
    end if;
    if now() < v_coupon.starts_at or (v_coupon.expires_at is not null and now() > v_coupon.expires_at) then
      raise exception 'Coupon expired or not active.';
    end if;
    if v_coupon.usage_limit_total is not null and v_coupon.usage_count_total >= v_coupon.usage_limit_total then
      raise exception 'Coupon usage limit reached.';
    end if;

    select count(*)::integer into v_user_redemptions
    from public.coupon_redemptions cr
    where cr.coupon_id = v_coupon.id and cr.user_id = v_uid;

    if v_user_redemptions >= v_coupon.usage_limit_per_user then
      raise exception 'You have reached the per-user limit for this coupon.';
    end if;

    select coalesce(p.completed_orders_count, 0) into v_completed_orders
    from public.profiles p where p.id = v_uid;

    if v_coupon.first_order_only and v_completed_orders > 0 then
      raise exception 'Coupon is valid for first order only.';
    end if;

    if v_subtotal < v_coupon.min_subtotal_pkr then
      raise exception 'Minimum order Rs. % required for coupon %.',
        round(v_coupon.min_subtotal_pkr, 0), v_coupon.code;
    end if;

    select coalesce(sum((elem->>'line_total_pkr')::numeric), 0)
      into v_eligible_subtotal
    from jsonb_array_elements(v_items_snapshot) elem
    where (v_coupon.eligible_product_id is null
           or (elem->>'product_id')::uuid = v_coupon.eligible_product_id)
      and (v_coupon.eligible_category_id is null
           or nullif(elem->>'category_id', '')::uuid = v_coupon.eligible_category_id);

    if v_eligible_subtotal <= 0 then
      raise exception 'Coupon % is not eligible for your cart items.', v_coupon.code;
    end if;

    if v_coupon.discount_type = 'percent'::public.discount_type then
      v_coupon_discount := round((v_eligible_subtotal * v_coupon.discount_value) / 100.0, 2);
    else
      v_coupon_discount := round(v_coupon.discount_value, 2);
    end if;

    if v_coupon.max_discount_pkr is not null then
      v_coupon_discount := least(v_coupon_discount, round(v_coupon.max_discount_pkr, 2));
    end if;
    v_coupon_discount := least(v_coupon_discount, v_eligible_subtotal);

    v_coupon_id := v_coupon.id;
    v_coupon_code_applied := upper(v_coupon.code);
  end if;

  -- 4.6 Recompute Daraz-style tiered shipping fees in PKR
  select * into v_zone
  from public.shipping_zones sz
  where sz.is_active = true
    and exists (
      select 1 from jsonb_array_elements_text(sz.cities) c
      where lower(btrim(c)) = lower(v_city)
    )
  limit 1;
  v_zone_found := found;

  if not v_zone_found then
    select * into v_zone
    from public.shipping_zones sz
    where sz.is_active = true and sz.tier = 'standard'::public.shipping_tier
    limit 1;
    v_zone_found := found;
  end if;

  if not v_zone_found then
    select * into v_zone from public.shipping_zones sz where sz.is_active = true limit 1;
    v_zone_found := found;
  end if;

  v_net_merch := greatest(0, v_subtotal - v_coupon_discount);

  if v_settings.free_shipping_threshold_pkr is not null
     and v_net_merch >= v_settings.free_shipping_threshold_pkr then
    v_shipping_fee := 0;
  elsif v_zone_found then
    v_billable_kg := greatest(0, (v_total_grams / 1000.0) - 0.5);
    if v_settings.default_shipping_mode = 'per_item' then
      v_shipping_fee := (v_zone.base_fee_pkr * greatest(1, v_total_units))
                      + (v_billable_kg * v_zone.per_kg_fee_pkr);
    else
      v_shipping_fee := v_zone.base_fee_pkr
                      + (greatest(0, v_total_units - 1) * v_zone.addon_item_fee_pkr)
                      + (v_billable_kg * v_zone.per_kg_fee_pkr);
    end if;
    v_shipping_fee := round(greatest(0, v_shipping_fee), 2);
  else
    v_shipping_fee := 0;
  end if;

  v_total_payable := round(v_net_merch + v_shipping_fee, 2);
  v_expected_profit := round(v_net_merch - v_supplier_cost_total, 2);

  -- 4.7 Generate human-readable Kajufa order number (e.g., KJF-20261221-8F3A21)
  v_order_number := 'KJF-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substring(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  -- 4.8 Insert order in pending_verification status
  insert into public.orders (
    order_number, user_id, status, payment_method, payment_proof_url,
    recipient_name, phone, city, shipping_zone_id, street_address, landmark,
    coupon_id, coupon_code,
    subtotal_pkr, product_discount_total_pkr, coupon_discount_pkr, shipping_fee_pkr,
    total_payable_pkr, supplier_cost_total_pkr, expected_net_profit_pkr
  ) values (
    v_order_number, v_uid, 'pending_verification'::public.order_status, p_payment_method, nullif(btrim(coalesce(p_payment_proof_url, '')), ''),
    btrim(p_recipient_name), v_phone_clean, v_city, case when v_zone_found then v_zone.id else null end,
    btrim(p_street_address), nullif(btrim(coalesce(p_landmark, '')), ''),
    v_coupon_id, v_coupon_code_applied,
    v_subtotal, v_product_discount_total, v_coupon_discount, v_shipping_fee,
    v_total_payable, v_supplier_cost_total, v_expected_profit
  )
  returning id into v_order_id;

  -- 4.9 Insert order items snapshot
  insert into public.order_items (
    order_id, product_id, variant_id, sku_snapshot, title_snapshot, variant_name_snapshot,
    quantity, unit_price_pkr, line_total_pkr, supplier_unit_cost_pkr
  )
  select
    v_order_id,
    (elem->>'product_id')::uuid,
    nullif(elem->>'variant_id', '')::uuid,
    elem->>'sku_snapshot',
    elem->>'title_snapshot',
    nullif(elem->>'variant_name_snapshot', ''),
    (elem->>'quantity')::integer,
    (elem->>'unit_price_pkr')::numeric(12,2),
    (elem->>'line_total_pkr')::numeric(12,2),
    (elem->>'supplier_unit_cost_pkr')::numeric(12,2)
  from jsonb_array_elements(v_items_snapshot) elem;

  -- 4.10 Record coupon redemption + increment usage atomically
  if v_coupon_id is not null then
    insert into public.coupon_redemptions (coupon_id, user_id, order_id, discount_applied_pkr)
    values (v_coupon_id, v_uid, v_order_id, v_coupon_discount);

    update public.coupons
      set usage_count_total = usage_count_total + 1
      where id = v_coupon_id;
  end if;

  -- 4.11 Initial fulfillment_logs audit trail entry
  insert into public.fulfillment_logs (order_id, actor_id, from_status, to_status, note)
  values (
    v_order_id,
    v_uid,
    null,
    'pending_verification'::public.order_status,
    'Order placed by customer. Awaiting manual Markaz stock verification.'
  );

  -- 4.12 Clear user's cart
  delete from public.cart_items where user_id = v_uid;

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'status', 'pending_verification',
    'subtotal_pkr', v_subtotal,
    'product_discount_total_pkr', v_product_discount_total,
    'coupon_code', v_coupon_code_applied,
    'coupon_discount_pkr', v_coupon_discount,
    'shipping_fee_pkr', v_shipping_fee,
    'total_payable_pkr', v_total_payable,
    'currency', 'PKR'
  );
end;
$$;

revoke all on function public.place_order(
  text, text, text, text, text, public.payment_method, text, text, jsonb
) from public;
grant execute on function public.place_order(
  text, text, text, text, text, public.payment_method, text, text, jsonb
) to authenticated, service_role;

-- ============================================================================
-- 5. TIGHTEN fulfillment_logs, products & public_catalog_products
-- ============================================================================

drop policy if exists "fulfillment_logs_admin_all" on public.fulfillment_logs;
create policy "fulfillment_logs_admin_all"
  on public.fulfillment_logs
  for all
  using (public.is_admin() or public.is_service_role())
  with check (public.is_admin() or public.is_service_role());

revoke all on public.fulfillment_logs from anon, authenticated;
grant select, insert, update, delete on public.fulfillment_logs to authenticated; -- gated strictly by RLS is_admin()

-- Ensure raw products table (containing base_price_pkr) is strictly admin/service_role only
drop policy if exists "products_admin_all" on public.products;
create policy "products_admin_all"
  on public.products
  for all
  using (public.is_admin() or public.is_service_role())
  with check (public.is_admin() or public.is_service_role());

revoke select, insert, update, delete on public.products from anon, authenticated;
grant select, insert, update, delete on public.products to authenticated; -- gated strictly by RLS is_admin()

-- Storefront view excludes supplier fields (base_price_pkr, margin_type, profit_margin_value, supplier_name, supplier_sku)
create or replace view public.public_catalog_products
with (security_invoker = false) as
select
  p.id,
  p.sku,
  p.category_id,
  p.title,
  p.slug,
  p.short_description,
  p.description,
  p.specifications,
  p.compare_at_price_pkr,
  p.product_discount_percent,
  p.final_unit_price_pkr,
  p.weight_grams,
  p.stock_qty,
  p.cod_available,
  p.delivery_window_text,
  p.last_verified_at,
  p.created_at
from public.products p
where p.is_active = true;

grant select on public.public_catalog_products to anon, authenticated;

-- Admin-only RPC to safely advance fulfillment status & log audit trail
create or replace function public.advance_order_status(
  p_order_id uuid,
  p_to_status public.order_status,
  p_note text default null,
  p_supplier_reference text default null,
  p_tracking_number text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_allowed boolean := false;
begin
  if not (public.is_admin() or public.is_service_role()) then
    raise exception 'Forbidden: admin access required.' using errcode = '42501';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found.';
  end if;

  v_allowed := case v_order.status
    when 'pending_verification' then p_to_status in ('stock_checked', 'cancelled')
    when 'stock_checked'        then p_to_status in ('ordered_from_supplier', 'cancelled')
    when 'ordered_from_supplier' then p_to_status in ('shipped', 'cancelled')
    when 'shipped'              then p_to_status in ('delivered', 'returned')
    when 'delivered'            then p_to_status in ('returned')
    else false
  end;

  if not v_allowed then
    raise exception 'Invalid status transition from % to %.', v_order.status, p_to_status;
  end if;

  update public.orders
    set status = p_to_status,
        supplier_reference = coalesce(nullif(btrim(p_supplier_reference), ''), supplier_reference),
        tracking_number = coalesce(nullif(btrim(p_tracking_number), ''), tracking_number),
        updated_at = now()
    where id = p_order_id;

  insert into public.fulfillment_logs (order_id, actor_id, from_status, to_status, note)
  values (
    p_order_id,
    auth.uid(),
    v_order.status,
    p_to_status,
    coalesce(nullif(btrim(p_note), ''), format('Status updated to %s.', p_to_status))
  );

  return jsonb_build_object(
    'order_id', p_order_id,
    'from_status', v_order.status,
    'to_status', p_to_status
  );
end;
$$;

revoke all on function public.advance_order_status(uuid, public.order_status, text, text, text) from public;
grant execute on function public.advance_order_status(uuid, public.order_status, text, text, text) to authenticated, service_role;

commit;

-- ============================================================================
-- VERIFICATION CHECKLIST (Run in Supabase SQL Editor after migration)
-- ============================================================================
/*
-- 1. Confirm RLS is enabled on all sensitive public tables:
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in (
    'store_settings', 'profiles', 'categories', 'products', 'product_variants',
    'product_media', 'shipping_zones', 'coupons', 'cart_items', 'orders',
    'order_items', 'coupon_redemptions', 'reviews', 'product_questions', 'fulfillment_logs'
  )
order by tablename;

-- 2. Confirm customer CANNOT self-promote profiles.role (expect ERROR 42501):
--    (Replace <customer-uuid> with a test customer account id)
set local role authenticated;
set local "request.jwt.claim.sub" = '<customer-uuid>';
update public.profiles set role = 'admin' where id = '<customer-uuid>';
-- Expected: ERROR: Forbidden: only admins may change profiles.role.

-- 3. Confirm direct INSERT into orders / order_items is denied for customers (expect ERROR 42501):
insert into public.orders (
  order_number, user_id, recipient_name, phone, city, street_address,
  subtotal_pkr, total_payable_pkr
) values (
  'KJF-FORGED-001', '<customer-uuid>', 'Attacker', '03001234567', 'Lahore', 'Street 1',
  1, 1
);
-- Expected: ERROR: permission denied for table orders (and RLS policy violation).

-- 4. Confirm customers CANNOT list/select coupons directly (expect ERROR 42501 or 0 rows):
select * from public.coupons;
-- Expected: ERROR: permission denied for table coupons.

-- 5. Confirm storefront view exposes ZERO supplier cost columns:
select column_name
from information_schema.columns
where table_schema = 'public' and table_name = 'public_catalog_products'
  and column_name in ('base_price_pkr', 'margin_type', 'profit_margin_value', 'supplier_name', 'supplier_sku');
-- Expected: 0 rows.

-- 6. Confirm coupon quote RPC works safely for authenticated customers:
select public.validate_coupon_quote('KAJUFA10');

-- 7. Confirm customer cannot spoof reviews.is_verified_buyer = true without delivered order:
--    INSERT a review with is_verified_buyer = true for an undelivered product;
--    SELECT is_verified_buyer FROM public.reviews WHERE ... -> Expected: false.

reset role;
*/
