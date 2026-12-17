-- 사진 편집 권한: owner가 직원에게 켜고 끈다. 매니저 이상은 늘 허용
do $$
declare
  o uuid; m uuid; s uuid; s2 uuid;
  a public.products; me jsonb;
  ok boolean;
  p jsonb;
begin
  perform pg_temp.as_admin();
  o := pg_temp.mk_user('pp-t-owner@test.dev');
  m := pg_temp.mk_user('pp-t-mgr@test.dev');
  s := pg_temp.mk_user('pp-t-staff@test.dev');
  s2 := pg_temp.mk_user('pp-t-staff2@test.dev');
  insert into public.staff_members (user_id, display_name, role) values (o, 'O', 'owner'), (m, 'M', 'manager'), (s, 'S', 'staff'), (s2, 'S2', 'staff');

  perform pg_temp.as_user(m);
  a := public.erp_save_product('{"name": "권한 옷", "price": 1000, "status": "active"}');
  p := jsonb_build_object('front', a.id || '/1-front.webp', 'anchor', '{"x":0.5,"y":0}'::jsonb);
  perform public.erp_set_photo(a.id, 'top', p);   -- 매니저: 늘 허용
  assert (public.erp_me()->>'can_photo')::boolean, 'manager can_photo';

  -- 직원: 처음엔 못 한다
  perform pg_temp.as_user(s);
  assert not (public.erp_me()->>'can_photo')::boolean, 'staff starts without photo';
  assert not erp_internal.can_edit_photo(), 'storage check false';
  ok := false; begin perform public.erp_set_photo(a.id, 'top', p); exception when others then ok := sqlerrm = 'forbidden'; end;
  assert ok, 'staff without permission forbidden';

  -- owner만 켤 수 있다 (매니저·직원은 못 함)
  perform pg_temp.as_user(m);
  ok := false; begin perform public.erp_set_staff_photo(s, true); exception when others then ok := sqlerrm = 'forbidden'; end;
  assert ok, 'manager cannot grant';
  perform pg_temp.as_user(o);
  perform public.erp_set_staff_photo(s, true);
  assert (select can_photo from public.erp_staff_list() where user_id = s), 'listed as allowed';
  assert not (select can_photo from public.erp_staff_list() where user_id = s2), 'other staff unchanged';

  -- 켜진 직원은 저장 가능, 다른 직원은 여전히 못 함
  perform pg_temp.as_user(s);
  assert (public.erp_me()->>'can_photo')::boolean and erp_internal.can_edit_photo(), 'staff allowed now';
  perform public.erp_set_photo(a.id, 'bottom', p);
  perform pg_temp.as_user(s2);
  ok := false; begin perform public.erp_set_photo(a.id, 'top', p); exception when others then ok := sqlerrm = 'forbidden'; end;
  assert ok, 'other staff still forbidden';

  -- 끄면 다시 못 한다. 비활성 직원도 못 한다
  perform pg_temp.as_user(o);
  perform public.erp_set_staff_photo(s, false);
  perform pg_temp.as_user(s);
  assert not erp_internal.can_edit_photo(), 'revoked';
  perform pg_temp.as_user(o);
  perform public.erp_set_staff_photo(s2, true);
  perform public.erp_update_staff(s2, null, false, null);
  perform pg_temp.as_user(s2);
  assert not erp_internal.can_edit_photo(), 'inactive staff cannot edit photos';

  -- 손님은 권한 함수도 못 부른다
  perform pg_temp.as_anon();
  ok := false; begin perform public.erp_set_staff_photo(s, true); exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon has no execute';
end $$;
