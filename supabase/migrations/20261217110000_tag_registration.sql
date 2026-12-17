-- ERP에서 BLE 태그 등록 (2026-12-17)
-- 새로 산 태그는 공장 기본 iBeacon ID(모두 같은 UUID·major·minor)라서 MAC으로 구분한다.
-- 1) g1-ingest가 '등록 안 된' 태그의 MAC·신호를 tag_sightings에 남긴다 (service role만 쓴다).
-- 2) ERP: 태그를 게이트에 바짝 대면 erp_tag_nearby가 가장 가까운 태그를 보여 준다
--    (등록된 태그면 어느 옷에 붙어 있는지도).
-- 3) erp_assign_tag: 행거를 정하고 태그를 붙인다. 다른 옷에 붙은 태그는 확인(p_move)하면 옮긴다.

create table public.tag_sightings (
  mac text primary key check (mac ~ '^[0-9A-F]{12}$'),
  rssi int not null,
  last_seen timestamptz not null default now(),
  gateway text,
  kind text
);
alter table public.tag_sightings enable row level security;   -- 정책 없음: service role(g1-ingest)만
revoke all on public.tag_sightings from public, anon, authenticated;

-- 게이트 가까이(p_min_rssi 이상) 최근(p_seconds 안) 태그. 신호 센 순.
create or replace function public.erp_tag_nearby(p_min_rssi int default -60, p_seconds int default 6)
returns table (mac text, rssi int, seen_at timestamptz, product_id text, product_name text, hanger text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform erp_internal.require_role('manager');
  delete from public.tag_sightings ts where ts.last_seen < now() - interval '1 day';
  return query
    select s.mac, s.rssi, s.last_seen, null::text, null::text, null::text
    from public.tag_sightings s
    where s.last_seen > now() - make_interval(secs => greatest(1, least(p_seconds, 120)))
      and s.rssi >= p_min_rssi
      and not exists (select 1 from public.products p where p.mac = s.mac)
    union all
    select p.mac, t.rssi, t.last_seen, p.id, p.name, p.hanger
    from public.products p
    join public.tag_presence t on t.major = p.major and t.minor = p.minor
    where p.mac is not null and not t.simulated
      and t.last_seen > now() - make_interval(secs => greatest(1, least(p_seconds, 120)))
      and t.rssi >= p_min_rssi
    order by 2 desc;
end $$;

-- 행거 + 태그 등록. 행거를 비우면 행거는 그대로.
create or replace function public.erp_assign_tag(p_product text, p_mac text, p_hanger text default null, p_move boolean default false)
returns public.products
language plpgsql security definer set search_path = '' as $$
declare
  v_mac text;
  v_other text;
begin
  perform erp_internal.require_role('manager');
  if p_mac is null or trim(p_mac) !~ '^[0-9A-Fa-f]{2}([:-]?[0-9A-Fa-f]{2}){5}$' then
    raise exception 'invalid_input';
  end if;
  if p_hanger is not null and p_hanger !~ '^HG-[0-9]{2}$' then
    raise exception 'invalid_input';
  end if;
  if not exists (select 1 from public.products where id = p_product) then
    raise exception 'not_found';
  end if;
  v_mac := upper(regexp_replace(p_mac, '[^0-9A-Fa-f]', '', 'g'));
  select id into v_other from public.products where mac = v_mac and id <> p_product for update;
  if v_other is not null then
    if not coalesce(p_move, false) then
      raise exception 'tag_in_use';
    end if;
    update public.products set mac = null, updated_at = now() where id = v_other;
  end if;
  if p_hanger is not null then
    update public.products set hanger = p_hanger, updated_at = now() where id = p_product;
  end if;
  return public.erp_link_tag(p_product, v_mac);
end $$;

revoke all on function public.erp_tag_nearby(int, int), public.erp_assign_tag(text, text, text, boolean) from public, anon;
grant execute on function public.erp_tag_nearby(int, int), public.erp_assign_tag(text, text, text, boolean) to authenticated;
