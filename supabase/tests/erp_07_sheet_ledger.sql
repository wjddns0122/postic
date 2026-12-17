-- 시트 원장: gs_apply_sheet 생성·수정·재고·판매 엇갈림, 스냅샷, ERP 잠금, 권한
do $$
declare
  o uuid; m uuid; s uuid;
  r jsonb; j jsonb; n int; v int;
  ord public.orders;
  c text;
  fns text[] := array[
    $q$select public.gs_apply_sheet('{}')$q$,
    $q$select public.gs_save_rows('{}')$q$,
    'select public.gs_load_ledger()',
    'select public.gs_set_layout(2)'
  ];
  f jsonb := jsonb_build_object(
    'ledger_no', 7, 'purchased_on', '2026-12-01', 'location', '행거 A-1', 'brand', 'Levis', 'category', '자켓',
    'name', '트러커 자켓', 'color', '블루', 'size', 'M', 'measurements', '어깨 48', 'condition_grade', 'A',
    'selling_point', '70s', 'flaws', null, 'material', '데님', 'care', null, 'cost', 30000, 'price', 89000,
    'status', 'active', 'supplier', '도매', 'sales_channel', null, 'stock', 1
  );
begin
  perform pg_temp.as_admin();
  o := pg_temp.mk_user('gl-t-owner@test.dev');
  m := pg_temp.mk_user('gl-t-mgr@test.dev');
  s := pg_temp.mk_user('gl-t-staff@test.dev');
  insert into public.staff_members (user_id, display_name, role) values (o, 'O', 'owner'), (m, 'M', 'manager'), (s, 'S', 'staff');
  delete from private.google_sheet_link;
  delete from vault.secrets where name = 'google_refresh_token';

  -- 새 상품 (시트 새 줄)
  r := public.gs_apply_sheet(jsonb_build_object('creates', jsonb_build_array(
    jsonb_build_object('row', 0, 'product_id', 'ZL-0001', 'sku_id', 'ZL-0001/M', 'fields', f))));
  assert r->'created'->0->>'sku_id' = 'ZL-0001/M', format('created: %s', r);
  select count(*) into n from public.products where id = 'ZL-0001' and name = '트러커 자켓' and price = 89000 and status = 'active'
    and hanger = 'HG-01' and zone = 'A-01' and ledger_no = 7 and purchased_on = '2026-12-01' and location = '행거 A-1'
    and measurements = '어깨 48' and condition_grade = 'A' and selling_point = '70s' and supplier = '도매';
  assert n = 1, 'product created with ledger fields';
  select on_hand into v from public.stock where sku_id = 'ZL-0001/M';
  assert v = 1, format('stock 1, got %s', v);
  assert (select reorder_point from public.skus where id = 'ZL-0001/M') = 0, 'reorder_point 0';
  assert (select cost from public.sku_costs where sku_id = 'ZL-0001/M') = 30000, 'cost saved';
  assert exists (select 1 from public.inventory_movements where sku_id = 'ZL-0001/M' and reason = 'receive' and note = '시트에서 등록'), 'receive movement';

  -- 같은 생성을 다시 보내도 중복되지 않는다 (코드를 쓴 뒤 반영 전에 실패했을 때)
  r := public.gs_apply_sheet(jsonb_build_object('creates', jsonb_build_array(
    jsonb_build_object('row', 0, 'product_id', 'ZL-0001', 'sku_id', 'ZL-0001/M', 'fields', f))));
  select count(*) into n from public.inventory_movements where sku_id = 'ZL-0001/M';
  assert n = 1, format('create is idempotent, movements %s', n);

  -- 수정: 가격·상태등급
  r := public.gs_apply_sheet(jsonb_build_object('updates', jsonb_build_array(jsonb_build_object(
    'sku_id', 'ZL-0001/M', 'product_id', 'ZL-0001', 'expected_stock', 1,
    'changes', jsonb_build_object('price', 95000, 'condition_grade', 'B', 'flaws', '소매 얼룩')))));
  assert (select price from public.products where id = 'ZL-0001') = 95000, 'price updated';
  assert (select condition_grade || '/' || flaws from public.products where id = 'ZL-0001') = 'B/소매 얼룩', 'text fields updated';

  -- 재고 1 -> 0 (시트에서 판매완료)
  r := public.gs_apply_sheet(jsonb_build_object('updates', jsonb_build_array(jsonb_build_object(
    'sku_id', 'ZL-0001/M', 'product_id', 'ZL-0001', 'expected_stock', 1, 'changes', jsonb_build_object('stock', 0)))));
  assert (select on_hand from public.stock where sku_id = 'ZL-0001/M') = 0, 'stock adjusted to 0';
  assert exists (select 1 from public.inventory_movements where sku_id = 'ZL-0001/M' and reason = 'adjust' and delta = -1 and note = '시트에서 수정'), 'adjust movement';

  -- 판매 엇갈림: 시트는 재고 1이었다고 생각하는데 DB는 이미 0 -> 반영 안 함
  r := public.gs_apply_sheet(jsonb_build_object('updates', jsonb_build_array(jsonb_build_object(
    'sku_id', 'ZL-0001/M', 'product_id', 'ZL-0001', 'expected_stock', 1, 'changes', jsonb_build_object('stock', 3)))));
  assert r->'conflicts' ? 'ZL-0001/M', format('conflict reported: %s', r);
  assert (select on_hand from public.stock where sku_id = 'ZL-0001/M') = 0, 'conflict keeps DB stock';

  -- 사이즈가 겹치면 그 줄만 실패하고 나머지는 반영
  r := public.gs_apply_sheet(jsonb_build_object('creates', jsonb_build_array(
    jsonb_build_object('row', 1, 'product_id', 'ZL-0001', 'sku_id', 'ZL-0001/L', 'fields', f || '{"size": "L"}'))));
  r := public.gs_apply_sheet(jsonb_build_object('updates', jsonb_build_array(
    jsonb_build_object('sku_id', 'ZL-0001/L', 'product_id', 'ZL-0001', 'expected_stock', 1, 'changes', '{"size": "M"}'::jsonb),
    jsonb_build_object('sku_id', 'ZL-0001/M', 'product_id', 'ZL-0001', 'expected_stock', 0, 'changes', '{"color": "인디고"}'::jsonb))));
  assert r->'errors'->>'ZL-0001/L' is not null, format('size clash reported: %s', r);
  assert (select color from public.products where id = 'ZL-0001') = '인디고', 'other update still applied';

  -- 원장 읽기·스냅샷
  j := public.gs_load_ledger();
  assert exists (select 1 from jsonb_array_elements(j->'rows') x where x->>'sku_id' = 'ZL-0001/M'
    and (x->'fields'->>'price')::int = 95000 and (x->'fields'->>'stock')::int = 0 and (x->'fields'->>'cost')::int = 30000), format('load_ledger: %s', j->'rows');
  perform public.gs_save_rows(jsonb_build_object('ZL-0001/M', f, 'ZL-0001/L', f));
  perform public.gs_save_rows(jsonb_build_object('ZL-0001/M', f || '{"price": 1}'));
  j := public.gs_load_ledger();
  assert (j->'snapshot'->'ZL-0001/M'->>'price')::int = 1 and not (j->'snapshot' ? 'ZL-0001/L'), format('snapshot replaced: %s', j->'snapshot');

  -- 양방향 (2026-12-17): 시트가 연결돼 있어도 직원이 ERP에서 상품·재고를 고칠 수 있다 (동기화가 시트로 옮긴다)
  perform public.gs_save_link(o, jsonb_build_object('google_sub', 'sub-1', 'google_email', 'o@example.com', 'spreadsheet_id', 'sheet-1',
    'spreadsheet_url', 'https://docs.google.com/spreadsheets/d/sheet-1', 'inventory_sheet_id', 11, 'sales_sheet_id', 22, 'refresh_token', 'tok'));
  update public.products set status = 'active' where id = 'ZL-0001';
  perform pg_temp.as_user(m);
  perform public.erp_save_product('{"id": "ZL-0001", "price": 1000}');
  assert (select price from public.products where id = 'ZL-0001') = 1000, 'price edit allowed while linked';
  perform public.erp_save_product('{"name": "새 옷", "price": 1000}');
  assert exists (select 1 from public.products where name = '새 옷'), 'new product allowed while linked';
  perform public.erp_save_product('{"id": "ZL-0001", "image_url": "https://example.com/a.jpg"}');
  assert (select image_url from public.products where id = 'ZL-0001') = 'https://example.com/a.jpg', 'photo edit allowed';
  perform public.erp_receive_stock('ZL-0001/L', 1);
  assert (select on_hand from public.stock where sku_id = 'ZL-0001/L') = 2, 'receive allowed while linked';
  perform public.erp_adjust_stock('ZL-0001/L', 5);
  assert (select on_hand from public.stock where sku_id = 'ZL-0001/L') = 5, 'adjust allowed while linked';
  perform public.erp_save_sku('ZL-0001', 'XL');
  assert exists (select 1 from public.skus where id = 'ZL-0001/XL'), 'new size allowed while linked';
  assert not exists (select 1 from pg_trigger where tgname = 'guard_sheet'), 'no sheet lock triggers left';

  -- 손님 주문 -> 매니저 취소: 재고가 돌아온다
  perform pg_temp.as_anon();
  ord := public.place_order('dev-test-0007', 'ZL-0001', 'L', 'purchase', '카드');
  perform pg_temp.as_user(m);
  perform public.erp_order_action(ord.id, 'cancel', '테스트');
  assert exists (select 1 from public.inventory_movements where order_id = ord.id and reason = 'return'), 'cancel returns stock';

  -- 보관
  perform pg_temp.as_admin();
  r := public.gs_apply_sheet(jsonb_build_object('updates', jsonb_build_array(jsonb_build_object(
    'sku_id', 'ZL-0001/M', 'product_id', 'ZL-0001', 'expected_stock', 0, 'changes', '{"status": "archived"}'::jsonb))));
  assert (select status from public.products where id = 'ZL-0001') = 'archived', 'archived';
  j := public.gs_load_ledger();
  assert j->'archived' ? 'ZL-0001/M' and not exists (select 1 from jsonb_array_elements(j->'rows') x where x->>'product_id' = 'ZL-0001'), 'archived listed apart';

  -- 레이아웃
  perform public.gs_set_layout(2);
  assert (select layout from private.google_sheet_link) = 2, 'layout set';

  -- 권한: gs_* 는 service role 전용
  perform pg_temp.as_anon();
  foreach c in array fns loop perform pg_temp.expect_error(c, 'permission denied'); end loop;
  perform pg_temp.as_user(o);
  foreach c in array fns loop perform pg_temp.expect_error(c, 'permission denied'); end loop;

  -- 10초 동기화
  perform pg_temp.as_admin();
  select count(*) into n from cron.job where jobname = 'google-sheets-sync' and schedule = '10 seconds';
  assert n = 1, 'cron every 10 seconds';
end $$;
