-- 사진 묶음에 깊이 지도(depth) 추가: 편집 화면이 저장하는 흑백 사진. 손님 사이트 행거에서 옷 앞판 굴곡이 된다
-- 다른 사진 경로처럼 저장소(garments) 안 경로만 받는다. 함수 본문은 20261217170000 그대로, 검사 목록에 depth만 더한다
create or replace function public.erp_set_photo(p_product text, p_type text, p_photo jsonb default null)
returns public.products
language plpgsql security definer set search_path = '' as $$
declare
  v public.products;
  k text;
  path_re constant text := '^[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+\.(webp|png|jpg|jpeg)$';
begin
  perform erp_internal.require_role('staff');
  if not erp_internal.can_edit_photo() then raise exception 'forbidden'; end if;
  if p_type is null or p_type not in ('top', 'bottom') then raise exception 'invalid_input'; end if;
  if p_photo is not null then
    if jsonb_typeof(p_photo) <> 'object' or jsonb_typeof(p_photo->'anchor') <> 'object' or p_photo->>'front' is null then
      raise exception 'invalid_input';
    end if;
    foreach k in array array['front', 'back', 'full', 'depth', 'cut', 'orig'] loop   -- 저장소 안 경로만 (다른 사이트 주소는 받지 않는다)
      if p_photo ? k and jsonb_typeof(p_photo->k) <> 'null' and (p_photo->>k) !~ path_re then raise exception 'invalid_input'; end if;
    end loop;
    if length(p_photo::text) > 200000 then raise exception 'invalid_input'; end if;
  end if;
  update public.products set garment_type = p_type, photo = p_photo, updated_at = now() where id = p_product returning * into v;
  if v.id is null then raise exception 'not_found'; end if;
  return v;
end $$;
