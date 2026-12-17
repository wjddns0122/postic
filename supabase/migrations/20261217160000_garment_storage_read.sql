-- 사진 저장소 읽기 규칙: 저장소 API는 올린 파일 행을 다시 읽어 돌려주고(insert ... returning), 덮어쓰기·지우기도 읽기 규칙을 거친다.
-- 읽기 규칙이 없어서 owner도 'new row violates row-level security policy'로 업로드가 막혔다.
-- 손님 사이트는 공개 버킷 주소로 보므로 이 규칙과 상관없다. API로 목록·행을 읽는 건 사진 편집 권한이 있는 사람만.
drop policy if exists "garments select (photo editors)" on storage.objects;
create policy "garments select (photo editors)" on storage.objects for select to authenticated
  using (bucket_id = 'garments' and (select erp_internal.can_edit_photo()));
