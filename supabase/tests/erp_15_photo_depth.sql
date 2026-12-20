-- 사진 묶음의 깊이 지도(depth): 저장소 경로만 받는다
do $$
declare
  m uuid; a public.products; r public.products; ok boolean;
begin
  perform pg_temp.as_admin();
  m := pg_temp.mk_user('pd-t-mgr@test.dev');
  insert into public.staff_members (user_id, display_name, role) values (m, 'M', 'manager');
  perform pg_temp.as_user(m);
  a := public.erp_save_product('{"name": "깊이 옷", "price": 1000, "status": "active"}');

  r := public.erp_set_photo(a.id, 'top', jsonb_build_object('front', a.id || '/1-front.webp', 'full', a.id || '/1-full.webp', 'depth', a.id || '/1-depth.webp', 'anchor', '{"x":0.5,"y":0.1,"l":0.2,"r":0.8}'::jsonb, 'v', 1));
  assert r.photo->>'depth' = a.id || '/1-depth.webp', format('depth saved: %s', r.photo);

  ok := false; begin perform public.erp_set_photo(a.id, 'top', jsonb_build_object('front', a.id || '/1-front.webp', 'depth', 'https://evil.example/d.png', 'anchor', '{}'::jsonb)); exception when others then ok := sqlerrm = 'invalid_input'; end;
  assert ok, 'outside depth url rejected';
  ok := false; begin perform public.erp_set_photo(a.id, 'top', jsonb_build_object('front', a.id || '/1-front.webp', 'depth', '../d.png', 'anchor', '{}'::jsonb)); exception when others then ok := sqlerrm = 'invalid_input'; end;
  assert ok, 'depth path traversal rejected';
end $$;
