-- ERP에서 옷 삭제 (2026-12-17)
-- 주문 기록이 없는 옷은 완전 삭제(사이즈·재고·입출고·원가), 있는 옷은 보관(archived) + 태그 떼기.
-- 완전 삭제한 옷의 SKU는 private.deleted_skus에 남긴다: 동기화가 시트의 그 줄을 지운다.
-- (남기지 않으면 시트에 남은 상품코드를 '방금 만든 새 상품'으로 보고 다시 만든다)

create table if not exists private.deleted_skus (
  sku_id text primary key,
  deleted_at timestamptz not null default now()
);
revoke all on private.deleted_skus from public, anon, authenticated;

create or replace function public.erp_delete_product(p_product text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform erp_internal.require_role('manager');
  if not exists (select 1 from public.products where id = p_product) then
    raise exception 'not_found';
  end if;
  if exists (select 1 from public.orders o where o.product_id = p_product)
     or exists (select 1 from public.orders o join public.skus k on k.id = o.sku_id where k.product_id = p_product) then
    update public.products set status = 'archived', mac = null, updated_at = now() where id = p_product;
    return jsonb_build_object('mode', 'archived');
  end if;
  insert into private.deleted_skus (sku_id)
    select k.id from public.skus k where k.product_id = p_product
    on conflict (sku_id) do update set deleted_at = now();
  delete from public.inventory_movements where sku_id in (select k.id from public.skus k where k.product_id = p_product);
  delete from public.products where id = p_product;   -- 사이즈·재고·원가·시트 스냅샷은 함께 지워진다 (cascade)
  return jsonb_build_object('mode', 'deleted');
end $$;

revoke all on function public.erp_delete_product(text) from public, anon;
grant execute on function public.erp_delete_product(text) to authenticated;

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
      select jsonb_agg(t.id) from (
        select k.id from public.products p join public.skus k on k.product_id = p.id where p.status = 'archived'
        union
        select d.sku_id from private.deleted_skus d   -- ERP에서 완전 삭제한 옷: 시트 줄을 지운다(다시 만들지 않게)
      ) t(id)
    ), '[]'::jsonb),
    'snapshot', coalesce((select jsonb_object_agg(r.sku_id, r.values) from private.google_sheet_rows r), '{}'::jsonb)
  );
$$;
