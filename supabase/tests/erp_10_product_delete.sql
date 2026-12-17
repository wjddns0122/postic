-- 옷 삭제: 주문 없으면 완전 삭제(시트 줄도 지우게 원장 '보관' 목록에 남김), 주문 있으면 보관. 권한
do $$
declare
  m uuid; s uuid;
  a public.products; b public.products;
  ord public.orders;
  r jsonb; j jsonb;
begin
  perform pg_temp.as_admin();
  delete from private.google_sheet_link;
  m := pg_temp.mk_user('dl-t-mgr@test.dev');
  s := pg_temp.mk_user('dl-t-staff@test.dev');
  insert into public.staff_members (user_id, display_name, role) values (m, 'M', 'manager'), (s, 'S', 'staff');

  perform pg_temp.as_user(m);
  a := public.erp_save_product('{"name": "지울 옷", "price": 1000, "status": "active"}');
  b := public.erp_save_product('{"name": "팔린 옷", "price": 1000, "status": "active"}');
  perform public.erp_save_sku(a.id, 'M');
  perform public.erp_save_sku(b.id, 'L');
  perform public.erp_receive_stock(a.id || '/M', 2);
  perform public.erp_receive_stock(b.id || '/L', 1);
  perform public.erp_assign_tag(a.id, 'AABBCCDDEE11', 'HG-02');

  perform pg_temp.as_anon();
  ord := public.place_order('dev-test-0010', b.id, 'L', 'purchase', '카드');

  -- 주문 없는 옷: 완전 삭제 (사이즈·재고·입출고·원가까지), 시트에서 지우도록 원장 보관 목록에 남는다
  perform pg_temp.as_user(m);
  r := public.erp_delete_product(a.id);
  assert r->>'mode' = 'deleted', format('deleted: %s', r);
  assert not exists (select 1 from public.products where id = a.id), 'product gone';
  assert not exists (select 1 from public.skus where product_id = a.id), 'skus gone';
  assert not exists (select 1 from public.inventory_movements where sku_id = a.id || '/M'), 'movements gone';
  perform pg_temp.as_admin();
  j := public.gs_load_ledger();
  assert j->'archived' ? (a.id || '/M'), format('tombstone listed so the sheet row is removed: %s', j->'archived');

  -- 주문 있는 옷: 보관 + 태그 떼기
  perform pg_temp.as_user(m);
  perform public.erp_assign_tag(b.id, 'AABBCCDDEE12');
  r := public.erp_delete_product(b.id);
  assert r->>'mode' = 'archived', format('archived: %s', r);
  assert (select status from public.products where id = b.id) = 'archived', 'status archived';
  assert (select mac from public.products where id = b.id) is null, 'tag released';
  assert exists (select 1 from public.orders where id = ord.id), 'order kept';

  -- 없는 옷 / 권한
  perform pg_temp.expect_error($q$select public.erp_delete_product('ZZ-9999')$q$, 'not_found');
  perform pg_temp.as_user(s);
  perform pg_temp.expect_error(format('select public.erp_delete_product(%L)', b.id), 'forbidden');
  perform pg_temp.as_anon();
  perform pg_temp.expect_error(format('select public.erp_delete_product(%L)', b.id), 'permission denied');
  perform pg_temp.as_admin();
end $$;
