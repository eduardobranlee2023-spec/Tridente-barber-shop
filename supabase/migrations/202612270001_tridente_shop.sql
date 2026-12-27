create extension if not exists pgcrypto;

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 180),
  brand text,
  description text,
  category text,
  image_url text,
  active boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 120),
  price numeric(12, 0) not null check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  unique (product_id, label)
);

create table if not exists public.store_settings (
  id smallint primary key default 1 check (id = 1),
  store_name text not null default 'Tridente Shop',
  support_contact text,
  payment_methods jsonb not null default '[]'::jsonb
    check (jsonb_typeof(payment_methods) = 'array'),
  updated_at timestamptz not null default now()
);

create table if not exists public.shipping_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  enabled boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.shipping_options (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(label) between 1 and 120),
  method text not null check (method in ('pilot', 'pickup', 'branch', 'home')),
  zone_id uuid references public.shipping_zones(id) on delete restrict,
  price numeric(12, 0) not null default 0 check (price >= 0),
  instructions text,
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  check ((method = 'pickup' and zone_id is null) or (method <> 'pickup' and zone_id is not null))
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null,
  customer_dni text,
  customer_phone text not null,
  customer_email text,
  delivery_address jsonb not null default '{}'::jsonb,
  delivery_method text not null check (delivery_method in ('pilot', 'pickup', 'branch', 'home')),
  shipping_zone_id uuid references public.shipping_zones(id) on delete set null,
  shipping_zone_name text,
  shipping_option_label text not null,
  shipping_cost numeric(12, 0) not null check (shipping_cost >= 0),
  payment_method text not null,
  subtotal numeric(15, 0) not null check (subtotal >= 0),
  total numeric(16, 0) not null check (total = subtotal + shipping_cost),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  status text not null default 'PENDING_VERIFICATION'
    check (status in ('PENDING_VERIFICATION', 'PAID', 'SHIPPED', 'CANCELLED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists product_variants_product_id_idx on public.product_variants(product_id);
create index if not exists orders_created_at_idx on public.orders(created_at desc);
create index if not exists shipping_options_zone_method_idx on public.shipping_options(zone_id, method);

alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.store_settings enable row level security;
alter table public.shipping_zones enable row level security;
alter table public.shipping_options enable row level security;
alter table public.orders enable row level security;

drop policy if exists "Public reads active products" on public.products;
create policy "Public reads active products"
  on public.products for select to anon, authenticated
  using (active = true);

drop policy if exists "Public reads active variants of active products" on public.product_variants;
create policy "Public reads active variants of active products"
  on public.product_variants for select to anon, authenticated
  using (
    active = true
    and exists (
      select 1 from public.products p
      where p.id = product_id and p.active = true
    )
  );

drop policy if exists "Public reads store settings" on public.store_settings;
create policy "Public reads store settings"
  on public.store_settings for select to anon, authenticated
  using (id = 1);

drop policy if exists "Public reads enabled shipping zones" on public.shipping_zones;
create policy "Public reads enabled shipping zones"
  on public.shipping_zones for select to anon, authenticated
  using (enabled = true);

drop policy if exists "Public reads enabled shipping options" on public.shipping_options;
create policy "Public reads enabled shipping options"
  on public.shipping_options for select to anon, authenticated
  using (
    enabled = true
    and (zone_id is null or exists (
      select 1 from public.shipping_zones z
      where z.id = zone_id and z.enabled = true
    ))
  );

revoke all on public.products, public.product_variants, public.store_settings,
  public.shipping_zones, public.shipping_options, public.orders from anon, authenticated;
grant select on public.products, public.product_variants, public.store_settings,
  public.shipping_zones, public.shipping_options to anon, authenticated;
grant all on public.products, public.product_variants, public.store_settings,
  public.shipping_zones, public.shipping_options, public.orders to service_role;

create or replace function public.create_tridente_order(p_checkout jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item jsonb;
  v_variant_id uuid;
  v_quantity integer;
  v_product_name text;
  v_variant_label text;
  v_unit_price numeric(12, 0);
  v_stock integer;
  v_subtotal numeric(15, 0) := 0;
  v_items jsonb := '[]'::jsonb;
  v_option public.shipping_options%rowtype;
  v_zone_name text;
  v_payment_enabled boolean;
  v_order_id uuid;
  v_customer jsonb := p_checkout->'customer';
  v_delivery jsonb := p_checkout->'delivery';
  v_address jsonb := coalesce(p_checkout->'delivery'->'address', '{}'::jsonb);
  v_duplicate_count integer;
begin
  if jsonb_typeof(p_checkout->'items') <> 'array'
    or jsonb_array_length(p_checkout->'items') = 0
    or jsonb_array_length(p_checkout->'items') > 50 then
    raise exception using errcode = 'P0001', message = 'INVALID_ITEMS';
  end if;

  select count(*) - count(distinct (item->>'variantId')::uuid)
    into v_duplicate_count
    from jsonb_array_elements(p_checkout->'items') as entries(item);
  if v_duplicate_count > 0 then
    raise exception using errcode = 'P0001', message = 'INVALID_ITEMS';
  end if;

  if coalesce(length(trim(v_customer->>'name')), 0) = 0
    or coalesce(length(trim(v_customer->>'phone')), 0) = 0 then
    raise exception using errcode = 'P0001', message = 'INVALID_CUSTOMER';
  end if;

  for v_item in
    select entries.item
    from jsonb_array_elements(p_checkout->'items') as entries(item)
    order by entries.item->>'variantId'
  loop
    v_variant_id := (v_item->>'variantId')::uuid;
    v_quantity := (v_item->>'quantity')::integer;
    if v_quantity < 1 or v_quantity > 20 then
      raise exception using errcode = 'P0001', message = 'INVALID_QUANTITY';
    end if;

    select p.name, v.label, v.price, v.stock
      into v_product_name, v_variant_label, v_unit_price, v_stock
      from public.product_variants v
      join public.products p on p.id = v.product_id
      where v.id = v_variant_id and v.active = true and p.active = true
      for update of v, p;

    if not found then
      raise exception using errcode = 'P0001', message = 'PRODUCT_UNAVAILABLE';
    end if;
    if v_stock < v_quantity then
      raise exception using errcode = 'P0001', message = 'INSUFFICIENT_STOCK';
    end if;

    update public.product_variants
      set stock = stock - v_quantity
      where id = v_variant_id;

    v_subtotal := v_subtotal + v_unit_price * v_quantity;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'variant_id', v_variant_id,
      'product_name', v_product_name,
      'variant_label', v_variant_label,
      'quantity', v_quantity,
      'unit_price', v_unit_price,
      'line_total', v_unit_price * v_quantity
    ));
  end loop;

  select so.* into v_option
    from public.shipping_options so
    left join public.shipping_zones z on z.id = so.zone_id
    where so.id = (v_delivery->>'optionId')::uuid
      and so.enabled = true
      and (so.zone_id is null or z.enabled = true)
    for update of so;

  if not found then
    raise exception using errcode = 'P0001', message = 'DELIVERY_UNAVAILABLE';
  end if;

  if v_option.method = 'home' and (
    coalesce(length(trim(v_address->>'line1')), 0) = 0
    or coalesce(length(trim(v_address->>'city')), 0) = 0
    or coalesce(length(trim(v_address->>'province')), 0) = 0
  ) then
    raise exception using errcode = 'P0001', message = 'ADDRESS_REQUIRED';
  end if;

  select z.name into v_zone_name
    from public.shipping_zones z
    where z.id = v_option.zone_id and z.enabled = true;

  select exists (
    select 1
    from public.store_settings s,
      jsonb_array_elements(s.payment_methods) payment_entry
    where s.id = 1
      and payment_entry->>'id' = p_checkout->>'paymentMethod'
      and payment_entry->>'active' = 'true'
  ) into v_payment_enabled;

  if not coalesce(v_payment_enabled, false) then
    raise exception using errcode = 'P0001', message = 'PAYMENT_UNAVAILABLE';
  end if;

  insert into public.orders (
    customer_name, customer_dni, customer_phone, customer_email,
    delivery_address, delivery_method, shipping_zone_id, shipping_zone_name,
    shipping_option_label, shipping_cost, payment_method, subtotal, total, items
  ) values (
    trim(v_customer->>'name'),
    nullif(trim(v_customer->>'dni'), ''),
    trim(v_customer->>'phone'),
    nullif(trim(v_customer->>'email'), ''),
    v_address,
    v_option.method,
    v_option.zone_id,
    v_zone_name,
    v_option.label,
    v_option.price,
    p_checkout->>'paymentMethod',
    v_subtotal,
    v_subtotal + v_option.price,
    v_items
  ) returning id into v_order_id;

  return jsonb_build_object(
    'id', v_order_id,
    'status', 'PENDING_VERIFICATION',
    'subtotal', v_subtotal,
    'shipping_cost', v_option.price,
    'total', v_subtotal + v_option.price
  );
end;
$$;

revoke all on function public.create_tridente_order(jsonb) from public, anon, authenticated;
grant execute on function public.create_tridente_order(jsonb) to service_role;
