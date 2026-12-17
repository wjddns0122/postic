-- 구글시트 원장에 행거 칸 (2026-12-17)
-- 재고 탭 U열 = 행거(HG-01..), 상품코드·매장·마지막 감지·알림은 V~Y로 한 칸씩 밀린다.
-- 원장 읽기(gs_load_ledger)에 hanger를 넣고, 시트 반영(gs_apply_sheet)이 새 줄·수정의 행거를 products.hanger에 쓴다.
-- 시트 탭 배치는 동기화 함수가 layout 3으로 다시 쓴다 (이 마이그레이션 다음에 google-sheets 함수 배포).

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
    'condition_grade', 'selling_point', 'flaws', 'material', 'care', 'price', 'status', 'supplier', 'sales_channel', 'hanger'];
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
        coalesce(f->>'status', 'hidden'), coalesce(f->>'hanger', 'HG-01'), 'A-01', (select coalesce(max(sort), 0) + 1 from public.products), '👕', '{}'::jsonb, now(),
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
          hanger = case when ch ? 'hanger' and ch->>'hanger' ~ '^HG-[0-9]{2}$' then ch->>'hanger' else t.hanger end,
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
          'sales_channel', p.sales_channel, 'stock', coalesce(st.on_hand, 0), 'hanger', p.hanger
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
