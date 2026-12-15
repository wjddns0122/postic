-- 구글시트 연결 (설계: docs/superpowers/specs/2026-12-15-google-sheets-link-design.md)
-- 추가만 한다. 기존 테이블·함수는 바꾸지 않는다.
-- - 연결 상태는 private 스키마(API로 노출 안 됨), refresh token은 Vault에 암호화해서 둔다.
-- - Edge Function google-sheets는 service role로 public.gs_* 만 부른다 (anon·로그인 사용자는 실행 불가).
-- - ERP는 public.erp_google_sheet_status()로 상태만 본다 (토큰 없음).
-- - 30초 동기화 작업의 열쇠는 레포에 넣지 않는다. Vault에 'google_sheets_cron_key'로 따로 넣는다.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create schema if not exists private;

create table private.google_sheet_link (
  id int primary key default 1 check (id = 1),
  google_sub text not null,
  google_email text not null,
  spreadsheet_id text not null,
  spreadsheet_url text not null,
  inventory_sheet_id int not null,
  sales_sheet_id int not null,
  refresh_secret_id uuid not null,
  connected_by uuid not null,
  connected_at timestamptz not null default now(),
  status text not null default 'ok' check (status in ('ok', 'needs_reconnect')),
  inventory_rows int not null default 0,
  sales_rows int not null default 0,
  sync_started_at timestamptz,
  last_synced_at timestamptz,
  last_error text,
  last_error_at timestamptz,
  last_trash_check_at timestamptz
);

create table private.google_oauth_state (
  state_hash text primary key,
  user_id uuid not null,
  return_to text not null,
  expires_at timestamptz not null,
  used_at timestamptz
);

revoke all on table private.google_sheet_link, private.google_oauth_state from public, anon, authenticated;

create or replace function private.gs_is_owner(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff_members s where s.user_id = p_user and s.active and s.role = 'owner');
$$;

-- 연결 시작: owner만. state는 해시로 저장, 10분, 1회용
create or replace function public.gs_start(p_user uuid, p_state_hash text, p_return_to text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.gs_is_owner(p_user) then
    raise exception 'forbidden';
  end if;
  delete from private.google_oauth_state where expires_at < now() - interval '1 day';
  insert into private.google_oauth_state (state_hash, user_id, return_to, expires_at)
  values (p_state_hash, p_user, p_return_to, now() + interval '10 minutes');
end $$;

-- 콜백에서 state 소모. 없거나, 썼거나, 만료됐으면 bad_state
create or replace function public.gs_take_state(p_state_hash text) returns table (user_id uuid, return_to text)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with used as (
    update private.google_oauth_state s
    set used_at = now()
    where s.state_hash = p_state_hash and s.used_at is null and s.expires_at > now()
    returning s.user_id, s.return_to
  )
  select used.user_id, used.return_to from used;
  if not found then
    raise exception 'bad_state';
  end if;
end $$;

-- 연결 정보 + 복호화한 refresh token. 연결이 없으면 null
create or replace function public.gs_get_link() returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(l) || jsonb_build_object(
    'refresh_token', (select d.decrypted_secret from vault.decrypted_secrets d where d.id = l.refresh_secret_id)
  )
  from private.google_sheet_link l
  where l.id = 1;
$$;

-- 연결 저장(처음 연결·다시 연결). 같은 시트면 지난 행 수를 기억해서 남은 행을 비울 수 있게 한다
create or replace function public.gs_save_link(p_user uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old private.google_sheet_link;
  v_secret uuid;
begin
  if coalesce(p->>'refresh_token', '') = '' or coalesce(p->>'google_sub', '') = '' or coalesce(p->>'spreadsheet_id', '') = '' then
    raise exception 'bad_link';
  end if;
  select * into v_old from private.google_sheet_link where id = 1 for update;
  if v_old.id is not null then
    perform vault.update_secret(v_old.refresh_secret_id, p->>'refresh_token');
    v_secret := v_old.refresh_secret_id;
  else
    delete from vault.secrets where name = 'google_refresh_token'; -- 짝 잃은 옛 비밀
    v_secret := vault.create_secret(p->>'refresh_token', 'google_refresh_token', 'EGONHAUS 구글시트 연결 refresh token');
  end if;

  insert into private.google_sheet_link as l (
    id, google_sub, google_email, spreadsheet_id, spreadsheet_url, inventory_sheet_id, sales_sheet_id,
    refresh_secret_id, connected_by, connected_at, status
  )
  values (
    1, p->>'google_sub', p->>'google_email', p->>'spreadsheet_id', p->>'spreadsheet_url',
    (p->>'inventory_sheet_id')::int, (p->>'sales_sheet_id')::int, v_secret, p_user, now(), 'ok'
  )
  on conflict (id) do update set
    google_sub = excluded.google_sub,
    google_email = excluded.google_email,
    spreadsheet_id = excluded.spreadsheet_id,
    spreadsheet_url = excluded.spreadsheet_url,
    inventory_sheet_id = excluded.inventory_sheet_id,
    sales_sheet_id = excluded.sales_sheet_id,
    refresh_secret_id = excluded.refresh_secret_id,
    connected_by = excluded.connected_by,
    connected_at = now(),
    status = 'ok',
    inventory_rows = case when l.spreadsheet_id = excluded.spreadsheet_id then l.inventory_rows else 0 end,
    sales_rows = case when l.spreadsheet_id = excluded.spreadsheet_id then l.sales_rows else 0 end,
    sync_started_at = null,
    last_error = null,
    last_error_at = null,
    last_trash_check_at = null;

  insert into public.audit_log (actor, actor_kind, action, entity, entity_id, before, after)
  values (
    p_user, 'staff', 'google_sheets_connect', 'google_sheet_link', '1',
    case when v_old.id is null then null
         else jsonb_build_object('google_email', v_old.google_email, 'spreadsheet_id', v_old.spreadsheet_id) end,
    jsonb_build_object('google_email', p->>'google_email', 'spreadsheet_id', p->>'spreadsheet_id')
  );
end $$;

-- 동기화 시작 표시. 연결이 ok이고 앞선 동기화가 없거나 2분 넘게 멈췄을 때만 true
create or replace function public.gs_begin_sync() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update private.google_sheet_link
  set sync_started_at = now()
  where id = 1 and status = 'ok' and (sync_started_at is null or sync_started_at < now() - interval '2 minutes');
  return found;
end $$;

-- 동기화 끝. p에 있는 키만 반영한다. "error": null 이면 지난 오류를 지운다
create or replace function public.gs_finish_sync(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update private.google_sheet_link
  set sync_started_at = null,
      status = coalesce(p->>'status', status),
      last_synced_at = coalesce((p->>'last_synced_at')::timestamptz, last_synced_at),
      inventory_rows = coalesce((p->>'inventory_rows')::int, inventory_rows),
      sales_rows = coalesce((p->>'sales_rows')::int, sales_rows),
      inventory_sheet_id = coalesce((p->>'inventory_sheet_id')::int, inventory_sheet_id),
      sales_sheet_id = coalesce((p->>'sales_sheet_id')::int, sales_sheet_id),
      last_trash_check_at = coalesce((p->>'last_trash_check_at')::timestamptz, last_trash_check_at),
      last_error = case when p ? 'error' then p->>'error' else last_error end,
      last_error_at = case when p ? 'error' then case when p->>'error' is null then null else now() end else last_error_at end
  where id = 1;
end $$;

-- 연결 끊기: owner만. 연결 행과 Vault 비밀 삭제 (구글 토큰 취소는 Edge Function이 먼저 한다)
create or replace function public.gs_disconnect(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old private.google_sheet_link;
begin
  if not private.gs_is_owner(p_user) then
    raise exception 'forbidden';
  end if;
  select * into v_old from private.google_sheet_link where id = 1 for update;
  if v_old.id is null then
    return;
  end if;
  delete from private.google_sheet_link where id = 1;
  delete from vault.secrets where id = v_old.refresh_secret_id;
  insert into public.audit_log (actor, actor_kind, action, entity, entity_id, before, after)
  values (
    p_user, 'staff', 'google_sheets_disconnect', 'google_sheet_link', '1',
    jsonb_build_object('google_email', v_old.google_email, 'spreadsheet_id', v_old.spreadsheet_id), null
  );
end $$;

-- ERP 설정 패널용 상태 (manager 이상). 토큰·비밀 id는 돌려주지 않는다
create or replace function public.erp_google_sheet_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v jsonb;
begin
  perform erp_internal.require_role('manager');
  select jsonb_build_object(
    'connected', true,
    'email', l.google_email,
    'url', l.spreadsheet_url,
    'status', l.status,
    'last_synced_at', l.last_synced_at,
    'last_error', l.last_error,
    'last_error_at', l.last_error_at
  )
  into v
  from private.google_sheet_link l
  where l.id = 1;
  return coalesce(v, '{"connected": false}'::jsonb);
end $$;

revoke all on function private.gs_is_owner(uuid) from public, anon, authenticated;
revoke all on function
  public.gs_start(uuid, text, text), public.gs_take_state(text), public.gs_get_link(), public.gs_save_link(uuid, jsonb),
  public.gs_begin_sync(), public.gs_finish_sync(jsonb), public.gs_disconnect(uuid)
  from public, anon, authenticated;
grant execute on function
  public.gs_start(uuid, text, text), public.gs_take_state(text), public.gs_get_link(), public.gs_save_link(uuid, jsonb),
  public.gs_begin_sync(), public.gs_finish_sync(jsonb), public.gs_disconnect(uuid)
  to service_role;
revoke all on function public.erp_google_sheet_status() from public, anon;
grant execute on function public.erp_google_sheet_status() to authenticated;

-- 30초마다 동기화. 연결이 없거나 다시 연결이 필요하면 부르지 않는다
select cron.unschedule('google-sheets-sync') where exists (select 1 from cron.job where jobname = 'google-sheets-sync');
select cron.schedule(
  'google-sheets-sync',
  '30 seconds',
  $job$
  select net.http_post(
    url := 'https://hnnsiqgiibqgiyskdxyj.supabase.co/functions/v1/google-sheets/sync',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-key', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'google_sheets_cron_key'), '')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 25000
  )
  where exists (select 1 from private.google_sheet_link where id = 1 and status = 'ok');
  $job$
);
