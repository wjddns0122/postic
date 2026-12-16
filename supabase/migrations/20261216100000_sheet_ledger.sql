-- 시트 원장 (설계: docs/superpowers/specs/2026-12-16-sheet-ledger-design.md)
-- 구글시트 "실시간 재고" 탭이 상품·재고의 원본이 된다. Edge Function google-sheets가 10초마다 시트를 읽어
-- gs_apply_sheet로 반영하고, 시트가 연결된 동안 ERP 직원의 상품·재고 수정은 막는다 (주문 처리·사진·태그는 그대로).
-- 기존 테이블에는 칸을 추가만 한다.

-- ── 원장 칸 ──
alter table public.products
  add column if not exists ledger_no int,
  add column if not exists purchased_on date,
  add column if not exists location text,
  add column if not exists measurements text,
  add column if not exists condition_grade text,
  add column if not exists selling_point text,
  add column if not exists flaws text,
  add column if not exists care text,
  add column if not exists supplier text,
  add column if not exists sales_channel text;

-- ── 스냅샷: 마지막으로 시트와 DB가 일치했던 편집 칸 값 (sku_id -> 값) ──
create table private.google_sheet_rows (
  sku_id text primary key references public.skus (id) on delete cascade,
  values jsonb not null,
  synced_at timestamptz not null default now()
);
revoke all on table private.google_sheet_rows from public, anon, authenticated;

-- 1 = 예전 보기 전용 배치, 2 = 원장 배치
alter table private.google_sheet_link add column if not exists layout int not null default 1;

-- 다시 연결하면 스냅샷을 비워 첫 동기화가 시트를 DB 값으로 맞추게 하고, 다른 시트면 배치를 새로 쓴다
create or replace function private.gs_link_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    delete from private.google_sheet_rows;
    return old;
  end if;
  if tg_op = 'INSERT' or new.connected_at is distinct from old.connected_at then
    delete from private.google_sheet_rows;
  end if;
  if tg_op = 'UPDATE' and new.spreadsheet_id is distinct from old.spreadsheet_id then
    new.layout := 1;
  end if;
  return new;
end $$;
create trigger gs_link_changed before insert or update on private.google_sheet_link
  for each row execute function private.gs_link_changed();
create trigger gs_link_deleted after delete on private.google_sheet_link
  for each row execute function private.gs_link_changed();

-- ── ERP 잠금 ──
create or replace function erp_internal.sheet_managed() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.google_sheet_link where id = 1 and status = 'ok');
$$;

-- 로그인한 직원(auth.uid() 있음)의 수정만 막는다. 손님 주문(anon)·동기화(service role)·마이그레이션은 통과
create or replace function erp_internal.guard_sheet() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not erp_internal.sheet_managed() then
    return new;
  end if;
  if tg_table_name = 'products' then
    if tg_op = 'INSERT' or (
      new.name, new.brand, new.category, new.color, new.material, new.price, new.status, new.ledger_no, new.purchased_on,
      new.location, new.measurements, new.condition_grade, new.selling_point, new.flaws, new.care, new.supplier, new.sales_channel
    ) is distinct from (
      old.name, old.brand, old.category, old.color, old.material, old.price, old.status, old.ledger_no, old.purchased_on,
      old.location, old.measurements, old.condition_grade, old.selling_point, old.flaws, old.care, old.supplier, old.sales_channel
    ) then
      raise exception 'sheet_managed';
    end if;
  elsif tg_table_name = 'skus' then
    if tg_op = 'INSERT' or (new.size, new.active) is distinct from (old.size, old.active) then
      raise exception 'sheet_managed';
    end if;
  elsif tg_table_name = 'sku_costs' then
    raise exception 'sheet_managed';
  elsif tg_table_name = 'inventory_movements' then
    if new.reason in ('receive', 'adjust', 'loss', 'opening') then
      raise exception 'sheet_managed';
    end if;
  end if;
  return new;
end $$;

create trigger guard_sheet before insert or update on public.products for each row execute function erp_internal.guard_sheet();
create trigger guard_sheet before insert or update on public.skus for each row execute function erp_internal.guard_sheet();
create trigger guard_sheet before insert or update on public.sku_costs for each row execute function erp_internal.guard_sheet();
create trigger guard_sheet before insert on public.inventory_movements for each row execute function erp_internal.guard_sheet();

-- ── 동기화가 쓰는 함수 (service role 전용) ──

-- 시트에서 온 새 상품·수정을 반영한다. 줄마다 따로 실패할 수 있고(errors), 나머지는 반영된다.
-- 재고는 "이 값으로 맞추기": 시트가 본 재고(expected_stock)와 지금 DB 재고가 다르면(그사이 판매·반품) 반영하지 않는다(conflicts)
create or replace function public.gs_apply_sheet(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  it jsonb;
  f jsonb;
  ch jsonb;
  v_pid text;
  v_sku text;
  v_on int;
  v_target int;
  v_new boolean;
  created jsonb := '[]'::jsonb;
  conflicts jsonb := '[]'::jsonb;
  applied jsonb := '[]'::jsonb;
  errors jsonb := '{}'::jsonb;
  pkeys text[] := array['ledger_no', 'purchased_on', 'location', 'brand', 'category', 'name', 'color', 'measurements',
    'condition_grade', 'selling_point', 'flaws', 'material', 'care', 'price', 'status', 'supplier', 'sales_channel'];
begin
  for it in select value from jsonb_array_elements(coalesce(p->'creates', '[]'::jsonb)) loop
    v_pid := it->>'product_id';
    v_sku := it->>'sku_id';
    f := it->'fields';
    begin
      insert into public.products (
        id, name, brand, price, color, material, category, status, hanger, zone, sort, emoji, sizes, updated_at,
        ledger_no, purchased_on, location, measurements, condition_grade, selling_point, flaws, care, supplier, sales_channel
      ) values (
        v_pid, f->>'name', coalesce(f->>'brand', ''), coalesce((f->>'price')::int, 0), f->>'color', f->>'material', f->>'category',
        coalesce(f->>'status', 'hidden'), 'HG-01', 'A-01', (select coalesce(max(sort), 0) + 1 from public.products), '👕', '{}'::jsonb, now(),
        (f->>'ledger_no')::int, (f->>'purchased_on')::date, f->>'location', f->>'measurements', f->>'condition_grade',
        f->>'selling_point', f->>'flaws', f->>'care', f->>'supplier', f->>'sales_channel'
      )
      on conflict (id) do nothing;
      insert into public.skus (id, product_id, size, reorder_point) values (v_sku, v_pid, coalesce(f->>'size', 'FREE'), 0)
      on conflict do nothing;
      v_new := found;
      if v_new then -- 같은 생성을 다시 받아도 재고·원가를 두 번 넣지 않는다
        if f->>'cost' is not null then
          insert into public.sku_costs (sku_id, cost) values (v_sku, (f->>'cost')::int);
        end if;
        if coalesce((f->>'stock')::int, 0) > 0 then
          insert into public.inventory_movements (sku_id, delta, reason, note) values (v_sku, (f->>'stock')::int, 'receive', '시트에서 등록');
        end if;
      end if;
      created := created || jsonb_build_array(jsonb_build_object('row', it->'row', 'product_id', v_pid, 'sku_id', v_sku));
    exception when others then
      errors := errors || jsonb_build_object(coalesce(v_sku, 'row:' || (it->>'row')), sqlerrm);
    end;
  end loop;

  for it in select value from jsonb_array_elements(coalesce(p->'updates', '[]'::jsonb)) loop
    v_pid := it->>'product_id';
    v_sku := it->>'sku_id';
    ch := it->'changes';
    begin
      if ch ?| pkeys then
        update public.products t set
          ledger_no = case when ch ? 'ledger_no' then (ch->>'ledger_no')::int else t.ledger_no end,
          purchased_on = case when ch ? 'purchased_on' then (ch->>'purchased_on')::date else t.purchased_on end,
          location = case when ch ? 'location' then ch->>'location' else t.location end,
          brand = case when ch ? 'brand' then coalesce(ch->>'brand', '') else t.brand end,
          category = case when ch ? 'category' then ch->>'category' else t.category end,
          name = case when ch ? 'name' then ch->>'name' else t.name end,
          color = case when ch ? 'color' then ch->>'color' else t.color end,
          measurements = case when ch ? 'measurements' then ch->>'measurements' else t.measurements end,
          condition_grade = case when ch ? 'condition_grade' then ch->>'condition_grade' else t.condition_grade end,
          selling_point = case when ch ? 'selling_point' then ch->>'selling_point' else t.selling_point end,
          flaws = case when ch ? 'flaws' then ch->>'flaws' else t.flaws end,
          material = case when ch ? 'material' then ch->>'material' else t.material end,
          care = case when ch ? 'care' then ch->>'care' else t.care end,
          price = case when ch ? 'price' then (ch->>'price')::int else t.price end,
          status = case when ch ? 'status' then ch->>'status' else t.status end,
          supplier = case when ch ? 'supplier' then ch->>'supplier' else t.supplier end,
          sales_channel = case when ch ? 'sales_channel' then ch->>'sales_channel' else t.sales_channel end,
          updated_at = now()
        where t.id = v_pid;
      end if;
      if ch ? 'size' then
        update public.skus set size = ch->>'size' where id = v_sku;
      end if;
      if ch ? 'cost' then
        if ch->>'cost' is null then
          delete from public.sku_costs where sku_id = v_sku;
        else
          insert into public.sku_costs (sku_id, cost) values (v_sku, (ch->>'cost')::int)
          on conflict (sku_id) do update set cost = excluded.cost, updated_at = now();
        end if;
      end if;
      if ch ? 'stock' then
        select s.on_hand into v_on from public.stock s where s.sku_id = v_sku for update;
        v_on := coalesce(v_on, 0);
        if v_on <> (it->>'expected_stock')::int then
          conflicts := conflicts || to_jsonb(v_sku);
        else
          v_target := (ch->>'stock')::int;
          if v_target <> v_on then
            insert into public.inventory_movements (sku_id, delta, reason, note) values (v_sku, v_target - v_on, 'adjust', '시트에서 수정');
          end if;
        end if;
      end if;
      applied := applied || to_jsonb(v_sku);
    exception when others then
      errors := errors || jsonb_build_object(v_sku, sqlerrm);
    end;
  end loop;

  return jsonb_build_object('created', created, 'conflicts', conflicts, 'applied', applied, 'errors', errors);
end $$;

-- 시트에 보일 원장 줄(보관 아닌 상품의 활성 SKU), 보관된 SKU, 스냅샷
create or replace function public.gs_load_ledger() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sku_id', k.id, 'product_id', p.id, 'major', p.major, 'minor', p.minor,
        'fields', jsonb_build_object(
          'ledger_no', p.ledger_no, 'purchased_on', p.purchased_on, 'location', p.location, 'brand', nullif(p.brand, ''),
          'category', p.category, 'name', p.name, 'color', p.color, 'size', k.size, 'measurements', p.measurements,
          'condition_grade', p.condition_grade, 'selling_point', p.selling_point, 'flaws', p.flaws, 'material', p.material,
          'care', p.care, 'cost', c.cost, 'price', p.price, 'status', p.status, 'supplier', p.supplier,
          'sales_channel', p.sales_channel, 'stock', coalesce(st.on_hand, 0)
        )
      ) order by p.sort, p.id, k.sort, k.size)
      from public.products p
      join public.skus k on k.product_id = p.id and k.active
      left join public.stock st on st.sku_id = k.id
      left join public.sku_costs c on c.sku_id = k.id
      where p.status <> 'archived'
    ), '[]'::jsonb),
    'archived', coalesce((
      select jsonb_agg(k.id) from public.products p join public.skus k on k.product_id = p.id where p.status = 'archived'
    ), '[]'::jsonb),
    'snapshot', coalesce((select jsonb_object_agg(r.sku_id, r.values) from private.google_sheet_rows r), '{}'::jsonb)
  );
$$;

-- 스냅샷을 통째로 바꾼다 (넘긴 sku_id만 남는다)
create or replace function public.gs_save_rows(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.google_sheet_rows r where not (p ? r.sku_id);
  insert into private.google_sheet_rows (sku_id, values, synced_at)
  select e.key, e.value, now() from jsonb_each(p) e where exists (select 1 from public.skus k where k.id = e.key)
  on conflict (sku_id) do update set values = excluded.values, synced_at = now();
end $$;

create or replace function public.gs_set_layout(p_layout int) returns void
language sql security definer set search_path = '' as $$
  update private.google_sheet_link set layout = p_layout where id = 1;
$$;

revoke all on function private.gs_link_changed(), erp_internal.sheet_managed(), erp_internal.guard_sheet() from public, anon, authenticated;
revoke all on function public.gs_apply_sheet(jsonb), public.gs_load_ledger(), public.gs_save_rows(jsonb), public.gs_set_layout(int)
  from public, anon, authenticated;
grant execute on function public.gs_apply_sheet(jsonb), public.gs_load_ledger(), public.gs_save_rows(jsonb), public.gs_set_layout(int)
  to service_role;

-- ── 10초마다 동기화 (시트 수정이 ERP에 10~15초 안에) ──
select cron.unschedule('google-sheets-sync') where exists (select 1 from cron.job where jobname = 'google-sheets-sync');
select cron.schedule(
  'google-sheets-sync',
  '10 seconds',
  $job$
  select net.http_post(
    url := 'https://hnnsiqgiibqgiyskdxyj.supabase.co/functions/v1/google-sheets/sync',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-key', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'google_sheets_cron_key'), '')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  )
  where exists (select 1 from private.google_sheet_link where id = 1 and status = 'ok');
  $job$
);
