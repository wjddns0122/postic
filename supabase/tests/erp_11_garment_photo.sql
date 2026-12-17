-- 옷 사진 묶음 저장: 매니저만, 저장소 경로만, 옷 종류 검사, 지우기
do $$
declare
  m uuid; s uuid;
  a public.products; r public.products;
  ok boolean;
begin
  perform pg_temp.as_admin();
  m := pg_temp.mk_user('ph-t-mgr@test.dev');
  s := pg_temp.mk_user('ph-t-staff@test.dev');
  insert into public.staff_members (user_id, display_name, role) values (m, 'M', 'manager'), (s, 'S', 'staff');

  perform pg_temp.as_user(m);
  a := public.erp_save_product('{"name": "사진 옷", "price": 1000, "status": "active"}');
  assert a.garment_type = 'top', 'default type is top';

  r := public.erp_set_photo(a.id, 'bottom', jsonb_build_object('front', a.id || '/1-front.webp', 'back', null, 'cut', a.id || '/1-cut.webp', 'orig', a.id || '/1-orig.jpg', 'anchor', '{"x":0.5,"y":0,"l":0.2,"r":0.8}'::jsonb, 'v', 1));
  assert r.garment_type = 'bottom' and r.photo->>'front' = a.id || '/1-front.webp', format('saved: %s', r.photo);

  -- 다른 사이트 주소·이상한 경로는 거절
  ok := false; begin perform public.erp_set_photo(a.id, 'top', '{"front": "https://evil.example/x.png", "anchor": {}}'); exception when others then ok := sqlerrm = 'invalid_input'; end;
  assert ok, 'outside url rejected';
  ok := false; begin perform public.erp_set_photo(a.id, 'top', '{"front": "../x.png", "anchor": {}}'); exception when others then ok := sqlerrm = 'invalid_input'; end;
  assert ok, 'path traversal rejected';
  ok := false; begin perform public.erp_set_photo(a.id, 'side', null); exception when others then ok := sqlerrm = 'invalid_input'; end;
  assert ok, 'bad type rejected';
  ok := false; begin perform public.erp_set_photo('NO-SUCH', 'top', null); exception when others then ok := sqlerrm = 'not_found'; end;
  assert ok, 'not found';

  -- 지우기
  r := public.erp_set_photo(a.id, 'top', null);
  assert r.photo is null and r.garment_type = 'top', 'cleared';

  -- 직원·손님은 못 한다
  perform pg_temp.as_user(s);
  ok := false; begin perform public.erp_set_photo(a.id, 'top', null); exception when others then ok := sqlerrm = 'forbidden'; end;
  assert ok, 'staff forbidden';
  perform pg_temp.as_anon();
  ok := false; begin perform public.erp_set_photo(a.id, 'top', null); exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon has no execute';

  -- 저장소: 공개 버킷
  perform pg_temp.as_admin();
  assert exists (select 1 from storage.buckets where id = 'garments' and public), 'public garments bucket';
end $$;
