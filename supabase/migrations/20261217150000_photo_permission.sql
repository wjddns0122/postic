-- 옷 사진 편집 권한을 직원에게도: owner가 직원마다 '사진 편집'을 켜고 끈다. 매니저 이상은 늘 허용.

alter table public.staff_members add column if not exists can_photo boolean not null default false;

-- 지금 로그인한 사람이 옷 사진을 올리고 저장할 수 있는가 (활성 직원 + 매니저 이상 또는 사진 편집 허용)
create or replace function erp_internal.can_edit_photo() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff_members s
    where s.user_id = auth.uid() and s.active
      and (erp_internal.rank(s.role) >= erp_internal.rank('manager') or s.can_photo)
  )
$$;
revoke all on function erp_internal.can_edit_photo() from public, anon;
grant execute on function erp_internal.can_edit_photo() to authenticated;

-- 사진 저장소 쓰기: 매니저 이상 → 사진 편집 권한이 있는 사람
drop policy if exists "garments insert (manager)" on storage.objects;
drop policy if exists "garments update (manager)" on storage.objects;
drop policy if exists "garments delete (manager)" on storage.objects;
drop policy if exists "garments insert (photo editors)" on storage.objects;
drop policy if exists "garments update (photo editors)" on storage.objects;
drop policy if exists "garments delete (photo editors)" on storage.objects;
create policy "garments insert (photo editors)" on storage.objects for insert to authenticated
  with check (bucket_id = 'garments' and (select erp_internal.can_edit_photo()));
create policy "garments update (photo editors)" on storage.objects for update to authenticated
  using (bucket_id = 'garments' and (select erp_internal.can_edit_photo()))
  with check (bucket_id = 'garments' and (select erp_internal.can_edit_photo()));
create policy "garments delete (photo editors)" on storage.objects for delete to authenticated
  using (bucket_id = 'garments' and (select erp_internal.can_edit_photo()));

-- 사진 묶음 저장: 같은 검사 (나머지는 20261217140000과 같다)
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
    foreach k in array array['front', 'back', 'cut', 'orig'] loop   -- 저장소 안 경로만 (다른 사이트 주소는 받지 않는다)
      if p_photo ? k and jsonb_typeof(p_photo->k) <> 'null' and (p_photo->>k) !~ path_re then raise exception 'invalid_input'; end if;
    end loop;
    if length(p_photo::text) > 200000 then raise exception 'invalid_input'; end if;
  end if;
  update public.products set garment_type = p_type, photo = p_photo, updated_at = now() where id = p_product returning * into v;
  if v.id is null then raise exception 'not_found'; end if;
  return v;
end $$;

-- 사진 편집 권한 켜고 끄기 (owner만)
create or replace function public.erp_set_staff_photo(p_user uuid, p_allow boolean)
returns public.staff_members
language plpgsql security definer set search_path = '' as $$
declare
  v public.staff_members;
begin
  perform erp_internal.require_role('owner');
  if p_allow is null then raise exception 'invalid_input'; end if;
  update public.staff_members set can_photo = p_allow where user_id = p_user returning * into v;
  if v.user_id is null then raise exception 'not_found'; end if;
  return v;
end $$;
revoke all on function public.erp_set_staff_photo(uuid, boolean) from public, anon;
grant execute on function public.erp_set_staff_photo(uuid, boolean) to authenticated;

-- 내 정보에 사진 편집 가능 여부
create or replace function public.erp_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('user_id', s.user_id, 'email', u.email, 'display_name', s.display_name, 'role', s.role,
    'can_photo', erp_internal.rank(s.role) >= erp_internal.rank('manager') or s.can_photo)
  from public.staff_members s
  join auth.users u on u.id = s.user_id
  where s.user_id = auth.uid() and s.active
$$;

-- 직원 목록에 사진 편집 허용 여부 (돌려주는 칸이 바뀌어서 다시 만든다)
drop function if exists public.erp_staff_list();
create function public.erp_staff_list()
returns table (user_id uuid, email text, display_name text, role text, active boolean, created_at timestamptz, can_photo boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform erp_internal.require_role('manager');
  return query
    select s.user_id, u.email::text, s.display_name, s.role, s.active, s.created_at, s.can_photo
    from public.staff_members s
    join auth.users u on u.id = s.user_id
    order by erp_internal.rank(s.role) desc, s.created_at;
end $$;
revoke all on function public.erp_staff_list() from public, anon;
grant execute on function public.erp_staff_list() to authenticated;
