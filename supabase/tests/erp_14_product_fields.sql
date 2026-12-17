-- 상품 등록·수정: 원장 칸 저장·지우기, 형식 검사, 행거 검사, 사진 full 경로 검사
do $$
declare
  m uuid; a public.products; ok boolean;
begin
  perform pg_temp.as_admin();
  m := pg_temp.mk_user('pf-t-mgr@test.dev');
  insert into public.staff_members (user_id, display_name, role) values (m, 'M', 'manager');
  perform pg_temp.as_user(m);

  a := public.erp_save_product('{"name": "원장 옷", "price": 39000, "status": "active", "hanger": "HG-03", "ledger_no": "12", "purchased_on": "2026-12-01", "location": "창고 A", "measurements": "어깨 48 / 총장 70", "condition_grade": "A", "selling_point": "빈티지 워싱", "flaws": "없음", "care": "드라이", "supplier": "도매처", "sales_channel": "매장"}');
  assert a.hanger = 'HG-03' and a.ledger_no = 12 and a.purchased_on = '2026-12-01' and a.location = '창고 A' and a.sales_channel = '매장', format('created: %s', row_to_json(a));

  a := public.erp_save_product(jsonb_build_object('id', a.id, 'location', '', 'flaws', '단추 하나 교체', 'ledger_no', ''));
  assert a.location is null and a.ledger_no is null and a.flaws = '단추 하나 교체' and a.care = '드라이', format('updated/cleared: %s', row_to_json(a));

  ok := false; begin perform public.erp_save_product(jsonb_build_object('id', a.id, 'purchased_on', '12월 1일')); exception when others then ok := sqlerrm = 'invalid_input'; end;
  assert ok, 'bad date rejected';
  ok := false; begin perform public.erp_save_product(jsonb_build_object('id', a.id, 'hanger', '3번')); exception when others then ok := sqlerrm = 'invalid_input'; end;
  assert ok, 'bad hanger rejected';
  ok := false; begin perform public.erp_save_product(jsonb_build_object('id', a.id, 'ledger_no', '-1')); exception when others then ok := sqlerrm = 'invalid_input'; end;
  assert ok, 'negative ledger no rejected';

  ok := false; begin perform public.erp_set_photo(a.id, 'top', jsonb_build_object('front', a.id || '/1-front.webp', 'full', 'https://evil.example/x.png', 'anchor', '{}'::jsonb)); exception when others then ok := sqlerrm = 'invalid_input'; end;
  assert ok, 'full path checked';
  perform public.erp_set_photo(a.id, 'top', jsonb_build_object('front', a.id || '/1-front.webp', 'full', a.id || '/1-full.webp', 'anchor', '{}'::jsonb));
end $$;
