-- 태그 등록: 게이트가 본 새 태그(tag_sightings) -> erp_tag_nearby -> erp_assign_tag (행거 + 태그), 옮기기, 권한
do $$
declare
  m uuid; s uuid;
  p1 public.products; p2 public.products;
  r record; n int;
begin
  perform pg_temp.as_admin();
  m := pg_temp.mk_user('tg-t-mgr@test.dev');
  s := pg_temp.mk_user('tg-t-staff@test.dev');
  insert into public.staff_members (user_id, display_name, role) values (m, 'M', 'manager'), (s, 'S', 'staff');

  perform pg_temp.as_user(m);
  p1 := public.erp_save_product('{"name": "태그 테스트 1", "price": 1000}');
  p2 := public.erp_save_product('{"name": "태그 테스트 2", "price": 1000}');

  -- 게이트가 본 '등록 안 된' 태그: 가까이 + 방금 / 멀리 / 오래전
  perform pg_temp.as_admin();
  insert into public.tag_sightings (mac, rssi, last_seen, gateway, kind) values
    ('AABBCCDDEE01', -42, now(), 'G1-TEST', 'ib'),
    ('AABBCCDDEE02', -80, now(), 'G1-TEST', 'ib'),
    ('AABBCCDDEE03', -40, now() - interval '1 minute', 'G1-TEST', 'ib');
  perform pg_temp.as_user(m);
  select count(*) into n from public.erp_tag_nearby(-60, 6) t where t.mac like 'AABBCCDDEE%';
  assert n = 1, format('only the close, fresh tag: %s', n);
  select * into r from public.erp_tag_nearby(-60, 6) t where t.mac = 'AABBCCDDEE01';
  assert r.product_id is null and r.rssi = -42, format('new tag has no product: %s', row_to_json(r));

  -- 등록: 행거를 정하고 태그를 붙인다 (MAC은 콜론·소문자도 받는다)
  p1 := public.erp_assign_tag(p1.id, 'aa:bb:cc:dd:ee:01', 'HG-03');
  assert p1.mac = 'AABBCCDDEE01' and p1.hanger = 'HG-03' and p1.major is not null and p1.minor is not null,
    format('assigned: %s', row_to_json(p1));
  select count(*) into n from public.erp_tag_nearby(-60, 6) t where t.mac = 'AABBCCDDEE01' and t.product_id is null;
  assert n = 0, 'a registered tag is no longer listed as new';

  -- 이미 다른 옷에 붙은 태그: 확인(p_move) 없이는 거절, 확인하면 옮긴다
  perform pg_temp.expect_error(format('select public.erp_assign_tag(%L, %L)', p2.id, 'AABBCCDDEE01'), 'tag_in_use');
  p2 := public.erp_assign_tag(p2.id, 'AABBCCDDEE01', 'HG-04', true);
  assert p2.mac = 'AABBCCDDEE01' and p2.hanger = 'HG-04', format('moved: %s', row_to_json(p2));
  assert (select mac from public.products where id = p1.id) is null, 'old product released';

  -- 행거 없이도 태그만 붙일 수 있다
  p1 := public.erp_assign_tag(p1.id, 'AABBCCDDEE02');
  assert p1.mac = 'AABBCCDDEE02' and p1.hanger = 'HG-03', 'tag only, hanger kept';

  -- 잘못된 값
  perform pg_temp.expect_error(format('select public.erp_assign_tag(%L, %L)', p1.id, 'zz'), 'invalid_input');
  perform pg_temp.expect_error(format('select public.erp_assign_tag(%L, %L, %L)', p1.id, 'AABBCCDDEE09', 'A-1'), 'invalid_input');
  perform pg_temp.expect_error(format('select public.erp_assign_tag(%L, %L)', 'ZZ-9999', 'AABBCCDDEE09'), 'not_found');

  -- 등록된 태그가 게이트 가까이 있으면 어느 옷인지 같이 보여 준다 (tag_presence)
  perform pg_temp.as_admin();
  insert into public.tag_presence (key, major, minor, rssi, last_seen, gateway)
    values (p2.major || '-' || p2.minor, p2.major, p2.minor, -45, now(), 'G1-TEST')
    on conflict (key) do update set rssi = excluded.rssi, last_seen = excluded.last_seen;
  perform pg_temp.as_user(m);
  select * into r from public.erp_tag_nearby(-60, 6) t where t.mac = 'AABBCCDDEE01';
  assert r.product_id = p2.id and r.product_name = '태그 테스트 2' and r.hanger = 'HG-04', format('registered tag shows its product: %s', row_to_json(r));

  -- 권한: 직원(staff)은 못 하고, 손님은 표도 함수도 못 본다
  perform pg_temp.as_user(s);
  perform pg_temp.expect_error('select * from public.erp_tag_nearby()', 'forbidden');
  perform pg_temp.expect_error(format('select public.erp_assign_tag(%L, %L)', p1.id, 'AABBCCDDEE09'), 'forbidden');
  perform pg_temp.as_anon();
  perform pg_temp.expect_error('select * from public.tag_sightings', 'permission denied');
  perform pg_temp.expect_error('select * from public.erp_tag_nearby()', 'permission denied');
  perform pg_temp.as_user(m);
  perform pg_temp.expect_error('select * from public.tag_sightings', 'permission denied');
  perform pg_temp.as_admin();
end $$;
