-- 옷 사진 편집 (자동 누끼 + 쇠 옷걸이): 상품마다 옷 종류와 사진 묶음, 사진 저장소
--
-- products.garment_type: 'top'(상의·원피스: 와이어 옷걸이가 옷 안에) / 'bottom'(하의: 집게 바지걸이)
-- products.photo: 편집 화면이 저장하는 사진 묶음 (garments 버킷 안의 경로만 담는다)
--   { front, back, cut, orig, anchor: {x,y,l,r,sw,shoulder}, edit: {...}, v }
--   front/back = 손님 사이트 행거용 완성 사진(앞판·뒤판), cut/orig = 다시 고칠 때 쓰는 누끼·원본

alter table public.products
  add column if not exists garment_type text not null default 'top',
  add column if not exists photo jsonb;

do $$ begin
  alter table public.products add constraint products_garment_type_check check (garment_type in ('top', 'bottom'));
exception when duplicate_object then null; end $$;

-- 사진 저장소: 누구나 읽기(손님 사이트), 쓰기는 매니저 이상
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('garments', 'garments', true, 10485760, array['image/png', 'image/webp', 'image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "garments insert (manager)" on storage.objects;
drop policy if exists "garments update (manager)" on storage.objects;
drop policy if exists "garments delete (manager)" on storage.objects;
create policy "garments insert (manager)" on storage.objects for insert to authenticated
  with check (bucket_id = 'garments' and (select erp_internal.erp_has_role('manager')));
create policy "garments update (manager)" on storage.objects for update to authenticated
  using (bucket_id = 'garments' and (select erp_internal.erp_has_role('manager')))
  with check (bucket_id = 'garments' and (select erp_internal.erp_has_role('manager')));
create policy "garments delete (manager)" on storage.objects for delete to authenticated
  using (bucket_id = 'garments' and (select erp_internal.erp_has_role('manager')));

-- 사진 묶음 저장 (매니저 이상). p_photo = null 이면 사진 편집을 지운다(옷 종류는 그대로 저장)
create or replace function public.erp_set_photo(p_product text, p_type text, p_photo jsonb default null)
returns public.products
language plpgsql security definer set search_path = '' as $$
declare
  v public.products;
  k text;
  path_re constant text := '^[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+\.(webp|png|jpg|jpeg)$';
begin
  perform erp_internal.require_role('manager');
  if p_type is null or p_type not in ('top', 'bottom') then raise exception 'invalid_input'; end if;
  if p_photo is not null then
    if jsonb_typeof(p_photo) <> 'object' or jsonb_typeof(p_photo->'anchor') <> 'object' or p_photo->>'front' is null then
      raise exception 'invalid_input';
    end if;
    foreach k in array array['front', 'back', 'cut', 'orig'] loop   -- 저장소 안 경로만 (다른 사이트 주소는 받지 않는다)
      if p_photo ? k and jsonb_typeof(p_photo->k) <> 'null' and (p_photo->>k) !~ path_re then raise exception 'invalid_input'; end if;
    end loop;
    if length(p_photo::text) > 200000 then raise exception 'invalid_input'; end if;
  end if;
  update public.products set garment_type = p_type, photo = p_photo, updated_at = now() where id = p_product returning * into v;
  if v.id is null then raise exception 'not_found'; end if;
  return v;
end $$;

revoke all on function public.erp_set_photo(text, text, jsonb) from public, anon;
grant execute on function public.erp_set_photo(text, text, jsonb) to authenticated;
