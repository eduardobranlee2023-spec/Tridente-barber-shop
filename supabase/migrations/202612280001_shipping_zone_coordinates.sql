alter table public.shipping_zones
  add column if not exists locality text,
  add column if not exists municipality text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'shipping_zones_coordinates_valid'
      and conrelid = 'public.shipping_zones'::regclass
  ) then
    alter table public.shipping_zones
      add constraint shipping_zones_coordinates_valid
      check (
        (latitude is null and longitude is null)
        or (latitude between -90 and 90 and longitude between -180 and 180)
      );
  end if;
end
$$;
