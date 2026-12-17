-- ERP 상품 등록·수정에서 시트의 모든 칸을 다룬다: 원장 칸(No.·매입일자·보관위치·실측·상태등급·셀링포인트·하자·Care·매입처·판매채널)도
-- erp_save_product로 저장 (빈칸 = 지우기). 행거는 HG-00 형식만. 시트와는 기존 양방향 동기화로 맞춰진다.
-- 사진 묶음에 full(목 구멍 없는 완성 사진: 상품 카드·상품 화면용) 경로도 검사한다.

create or replace function public.erp_save_product(p jsonb) returns public.products
language plpgsql security definer set search_path = '' as $$
declare
  v_id text := nullif(trim(p ->> 'id'), '');
  v_price int;
  v_sort int;
  v_no int;
  v_bought date;
  k text;
  v_row public.products;
begin
  perform erp_internal.require_role('manager');
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'invalid_input';
  end if;
  begin
    v_price := (p ->> 'price')::int;
    v_sort := (p ->> 'sort')::int;
    v_no := nullif(trim(p ->> 'ledger_no'), '')::int;           -- 시트 원장 칸 (빈칸이면 지운다)
    v_bought := nullif(trim(p ->> 'purchased_on'), '')::date;
  exception when others then
    raise exception 'invalid_input';
  end;
  if v_no < 0 or (p ? 'hanger' and coalesce(trim(p ->> 'hanger'), '') !~ '^HG-[0-9]{2}$') then
    raise exception 'invalid_input';
  end if;
  foreach k in array array['location', 'measurements', 'condition_grade', 'selling_point', 'flaws', 'care', 'supplier', 'sales_channel', 'image_url'] loop
    if length(coalesce(p ->> k, '')) > 2000 then raise exception 'invalid_input'; end if;
  end loop;
  if (p ? 'name' and coalesce(trim(p ->> 'name'), '') = '')
     or v_price < 0
     or (p ? 'status' and coalesce(p ->> 'status', '') not in ('active', 'hidden', 'archived')) then
    raise exception 'invalid_input';
  end if;

  if v_id is null then
    if coalesce(trim(p ->> 'name'), '') = '' or v_price is null then
      raise exception 'invalid_input';
    end if;
    loop
      v_id := upper(substr(md5(random()::text), 1, 2)) || '-' || upper(substr(md5(random()::text), 1, 4));
      exit when not exists (select 1 from public.products where id = v_id);
    end loop;
    insert into public.products (
      id, name, brand, price, color, material, category, image_url, back_image_url,
      hanger, zone, sort, status, emoji, sizes, updated_at,
      ledger_no, purchased_on, location, measurements, condition_grade, selling_point, flaws, care, supplier, sales_channel
    ) values (
      v_id,
      trim(p ->> 'name'),
      coalesce(nullif(trim(p ->> 'brand'), ''), 'POSTIC STUDIO'),
      v_price,
      p ->> 'color',
      p ->> 'material',
      p ->> 'category',
      p ->> 'image_url',
      p ->> 'back_image_url',
      coalesce(nullif(trim(p ->> 'hanger'), ''), 'HG-01'),
      coalesce(nullif(trim(p ->> 'zone'), ''), 'A-01'),
      coalesce(v_sort, (select coalesce(max(sort), 0) + 1 from public.products)),
      coalesce(p ->> 'status', 'hidden'),
      coalesce(nullif(p ->> 'emoji', ''), '👕'),
      '{}'::jsonb,
      now(),
      v_no, v_bought,
      nullif(trim(p ->> 'location'), ''), nullif(trim(p ->> 'measurements'), ''), nullif(trim(p ->> 'condition_grade'), ''),
      nullif(trim(p ->> 'selling_point'), ''), nullif(trim(p ->> 'flaws'), ''), nullif(trim(p ->> 'care'), ''),
      nullif(trim(p ->> 'supplier'), ''), nullif(trim(p ->> 'sales_channel'), '')
    )
    returning * into v_row;
    return v_row;
  end if;

  update public.products t set
    name = coalesce(nullif(trim(p ->> 'name'), ''), t.name),
    brand = coalesce(nullif(trim(p ->> 'brand'), ''), t.brand),
    price = coalesce(v_price, t.price),
    color = case when p ? 'color' then p ->> 'color' else t.color end,
    material = case when p ? 'material' then p ->> 'material' else t.material end,
    category = case when p ? 'category' then p ->> 'category' else t.category end,
    image_url = case when p ? 'image_url' then p ->> 'image_url' else t.image_url end,
    back_image_url = case when p ? 'back_image_url' then p ->> 'back_image_url' else t.back_image_url end,
    hanger = coalesce(nullif(trim(p ->> 'hanger'), ''), t.hanger),
    zone = coalesce(nullif(trim(p ->> 'zone'), ''), t.zone),
    sort = coalesce(v_sort, t.sort),
    status = coalesce(p ->> 'status', t.status),
    emoji = coalesce(nullif(p ->> 'emoji', ''), t.emoji),
    ledger_no = case when p ? 'ledger_no' then v_no else t.ledger_no end,
    purchased_on = case when p ? 'purchased_on' then v_bought else t.purchased_on end,
    location = case when p ? 'location' then nullif(trim(p ->> 'location'), '') else t.location end,
    measurements = case when p ? 'measurements' then nullif(trim(p ->> 'measurements'), '') else t.measurements end,
    condition_grade = case when p ? 'condition_grade' then nullif(trim(p ->> 'condition_grade'), '') else t.condition_grade end,
    selling_point = case when p ? 'selling_point' then nullif(trim(p ->> 'selling_point'), '') else t.selling_point end,
    flaws = case when p ? 'flaws' then nullif(trim(p ->> 'flaws'), '') else t.flaws end,
    care = case when p ? 'care' then nullif(trim(p ->> 'care'), '') else t.care end,
    supplier = case when p ? 'supplier' then nullif(trim(p ->> 'supplier'), '') else t.supplier end,
    sales_channel = case when p ? 'sales_channel' then nullif(trim(p ->> 'sales_channel'), '') else t.sales_channel end,
    updated_at = now()
  where t.id = v_id
  returning * into v_row;
  if not found then
    raise exception 'not_found';
  end if;
  return v_row;
end $$;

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
    foreach k in array array['front', 'back', 'full', 'cut', 'orig'] loop   -- 저장소 안 경로만 (다른 사이트 주소는 받지 않는다)
      if p_photo ? k and jsonb_typeof(p_photo->k) <> 'null' and (p_photo->>k) !~ path_re then raise exception 'invalid_input'; end if;
    end loop;
    if length(p_photo::text) > 200000 then raise exception 'invalid_input'; end if;
  end if;
  update public.products set garment_type = p_type, photo = p_photo, updated_at = now() where id = p_product returning * into v;
  if v.id is null then raise exception 'not_found'; end if;
  return v;
end $$;
