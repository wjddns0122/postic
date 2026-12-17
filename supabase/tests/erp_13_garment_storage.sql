-- 사진 저장소 업로드: 저장소 API처럼 insert ... returning (읽기 규칙까지 통과해야 한다), 권한 없는 사람은 막힌다
do $$
declare
  o uuid; s uuid;
  ok boolean;
  n text;
begin
  perform pg_temp.as_admin();
  o := pg_temp.mk_user('st-t-owner@test.dev');
  s := pg_temp.mk_user('st-t-staff@test.dev');
  insert into public.staff_members (user_id, display_name, role) values (o, 'O', 'owner'), (s, 'S', 'staff');

  -- owner: 올리고(돌려받기 포함), 덮어쓴다
  perform pg_temp.as_user(o);
  insert into storage.objects (bucket_id, name, owner, owner_id) values ('garments', 'ZZ-TEST/1-front.webp', o, o::text) returning name into n;
  assert n = 'ZZ-TEST/1-front.webp', 'owner upload returns the row';
  update storage.objects set metadata = '{"x":1}' where bucket_id = 'garments' and name = 'ZZ-TEST/1-front.webp' returning name into n;
  assert n is not null, 'owner can overwrite (upsert)';
  -- 지우기는 DB에서 직접 못 한다(저장소 API 전용 보호 장치). 규칙만 확인
  perform pg_temp.as_admin();
  assert exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'garments delete (photo editors)'), 'delete policy present';

  -- 사진 편집 권한 없는 직원: 못 올린다
  perform pg_temp.as_user(s);
  ok := false;
  begin insert into storage.objects (bucket_id, name, owner, owner_id) values ('garments', 'ZZ-TEST/2-front.webp', s, s::text);
  exception when insufficient_privilege then ok := true; end;
  assert ok, 'staff without photo permission cannot upload';

  -- 권한을 켜면 올릴 수 있다
  perform pg_temp.as_user(o);
  perform public.erp_set_staff_photo(s, true);
  perform pg_temp.as_user(s);
  insert into storage.objects (bucket_id, name, owner, owner_id) values ('garments', 'ZZ-TEST/3-front.webp', s, s::text) returning name into n;
  assert n is not null, 'staff with photo permission can upload';

  -- 손님은 못 올린다
  perform pg_temp.as_anon();
  ok := false;
  begin insert into storage.objects (bucket_id, name) values ('garments', 'ZZ-TEST/4-front.webp');
  exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon cannot upload';
end $$;
