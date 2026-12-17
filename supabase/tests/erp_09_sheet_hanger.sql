-- 시트 원장의 행거 칸: 새 줄의 행거, 시트에서 행거 옮기기, 원장 읽기에 행거, 잘못된 값은 무시
do $$
declare
  r jsonb; j jsonb; x jsonb;
  f jsonb := jsonb_build_object('name', '행거 테스트', 'price', 1000, 'status', 'active', 'size', 'FREE', 'stock', 1, 'hanger', 'HG-03');
begin
  perform pg_temp.as_admin();
  delete from private.google_sheet_link;

  r := public.gs_apply_sheet(jsonb_build_object('creates', jsonb_build_array(
    jsonb_build_object('row', 0, 'product_id', 'HZ-0001', 'sku_id', 'HZ-0001/FREE', 'fields', f),
    jsonb_build_object('row', 1, 'product_id', 'HZ-0002', 'sku_id', 'HZ-0002/FREE', 'fields', f - 'hanger'))));
  assert (select hanger from public.products where id = 'HZ-0001') = 'HG-03', 'new row takes the sheet hanger';
  assert (select hanger from public.products where id = 'HZ-0002') = 'HG-01', 'new row without hanger goes to HG-01';

  r := public.gs_apply_sheet(jsonb_build_object('updates', jsonb_build_array(
    jsonb_build_object('sku_id', 'HZ-0001/FREE', 'product_id', 'HZ-0001', 'expected_stock', 1, 'changes', '{"hanger": "HG-04"}'::jsonb),
    jsonb_build_object('sku_id', 'HZ-0002/FREE', 'product_id', 'HZ-0002', 'expected_stock', 1, 'changes', '{"hanger": "A-1"}'::jsonb))));
  assert (select hanger from public.products where id = 'HZ-0001') = 'HG-04', 'sheet moves the garment';
  assert (select hanger from public.products where id = 'HZ-0002') = 'HG-01', 'a malformed hanger is ignored';

  j := public.gs_load_ledger();
  select value into x from jsonb_array_elements(j->'rows') where value->>'sku_id' = 'HZ-0001/FREE';
  assert x->'fields'->>'hanger' = 'HG-04', format('ledger carries the hanger: %s', x);
end $$;
