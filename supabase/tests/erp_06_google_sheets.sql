-- Task 6: 구글시트 연결 — 권한, state 1회용, Vault 토큰, 동기화 lease, 작업 기록
do $$
declare
  o uuid; m uuid; s uuid; x uuid;
  j jsonb;
  r record;
  n int;
  c text;
  fns text[] := array[
    $q$select public.gs_start('00000000-0000-0000-0000-000000000000', 'h', 'https://egonhaus.kr')$q$,
    $q$select * from public.gs_take_state('h')$q$,
    'select public.gs_get_link()',
    $q$select public.gs_save_link('00000000-0000-0000-0000-000000000000', '{}')$q$,
    'select public.gs_begin_sync()',
    $q$select public.gs_finish_sync('{}')$q$,
    $q$select public.gs_disconnect('00000000-0000-0000-0000-000000000000')$q$
  ];
  link jsonb := jsonb_build_object(
    'google_sub', 'sub-1', 'google_email', 'owner@example.com',
    'spreadsheet_id', 'sheet-1', 'spreadsheet_url', 'https://docs.google.com/spreadsheets/d/sheet-1',
    'inventory_sheet_id', 11, 'sales_sheet_id', 22, 'refresh_token', 'tok-1'
  );
begin
  perform pg_temp.as_admin();
  o := pg_temp.mk_user('gs-t-owner@test.dev');
  m := pg_temp.mk_user('gs-t-mgr@test.dev');
  s := pg_temp.mk_user('gs-t-staff@test.dev');
  x := pg_temp.mk_user('gs-t-x@test.dev');
  insert into public.staff_members (user_id, display_name, role) values (o, 'O', 'owner'), (m, 'M', 'manager'), (s, 'S', 'staff');
  -- 실DB에 연결이 이미 있어도 이 트랜잭션 안에서만 지운다 (끝에 롤백)
  delete from private.google_sheet_link;
  delete from vault.secrets where name = 'google_refresh_token';

  -- 상태 조회: owner·manager는 보고, staff는 forbidden, 직원 아닌 계정은 not_staff, anon은 권한 없음
  perform pg_temp.as_user(o);
  assert public.erp_google_sheet_status() = '{"connected": false}'::jsonb, 'owner sees not connected';
  perform pg_temp.as_user(m);
  assert public.erp_google_sheet_status() = '{"connected": false}'::jsonb, 'manager sees not connected';
  perform pg_temp.as_user(s);
  perform pg_temp.expect_error('select public.erp_google_sheet_status()', 'forbidden');
  perform pg_temp.as_user(x);
  perform pg_temp.expect_error('select public.erp_google_sheet_status()', 'not_staff');
  perform pg_temp.as_anon();
  perform pg_temp.expect_error('select public.erp_google_sheet_status()', 'permission denied');

  -- gs_* 는 service role 전용: anon·로그인 사용자 모두 실행 불가, 테이블도 못 봄
  foreach c in array fns loop
    perform pg_temp.expect_error(c, 'permission denied');
  end loop;
  perform pg_temp.expect_error('select count(*) from private.google_sheet_link', 'permission denied');
  perform pg_temp.as_user(o);
  foreach c in array fns loop
    perform pg_temp.expect_error(c, 'permission denied');
  end loop;
  perform pg_temp.expect_error('select count(*) from private.google_oauth_state', 'permission denied');

  -- state: owner만 시작, 1회용, 10분 만료
  perform pg_temp.as_admin();
  perform pg_temp.expect_error(format('select public.gs_start(%L, %L, %L)', s, 'h0', 'https://egonhaus.kr'), 'forbidden');
  perform pg_temp.expect_error(format('select public.gs_start(%L, %L, %L)', x, 'h0', 'https://egonhaus.kr'), 'forbidden');
  perform public.gs_start(o, 'h1', 'https://egonhaus.kr');
  select * into r from public.gs_take_state('h1');
  assert r.user_id = o and r.return_to = 'https://egonhaus.kr', 'take_state returns the owner and return_to';
  perform pg_temp.expect_error($q$select * from public.gs_take_state('h1')$q$, 'bad_state');
  perform public.gs_start(o, 'h2', 'https://egonhaus.kr');
  update private.google_oauth_state set expires_at = now() - interval '1 second' where state_hash = 'h2';
  perform pg_temp.expect_error($q$select * from public.gs_take_state('h2')$q$, 'bad_state');
  perform pg_temp.expect_error($q$select * from public.gs_take_state('nope')$q$, 'bad_state');

  -- 연결 저장: 토큰은 Vault에, 상태 조회에는 토큰이 안 나온다
  perform public.gs_save_link(o, link);
  j := public.gs_get_link();
  assert j->>'refresh_token' = 'tok-1' and j->>'spreadsheet_id' = 'sheet-1' and j->>'status' = 'ok', format('get_link: %s', j - 'refresh_token');
  perform pg_temp.as_user(m);
  j := public.erp_google_sheet_status();
  assert (j->>'connected')::boolean and j->>'email' = 'owner@example.com' and j->>'status' = 'ok'
    and j->>'url' = 'https://docs.google.com/spreadsheets/d/sheet-1', format('status: %s', j);
  assert not (j ? 'refresh_token') and not (j ? 'refresh_secret_id'), 'status hides the token';

  -- 다시 저장해도 Vault 비밀은 하나, 값은 새 토큰
  perform pg_temp.as_admin();
  perform public.gs_save_link(o, link || '{"refresh_token": "tok-2"}');
  select count(*) into n from vault.secrets where name = 'google_refresh_token';
  assert n = 1, format('one vault secret, got %s', n);
  assert public.gs_get_link()->>'refresh_token' = 'tok-2', 'token replaced';

  -- 동기화 lease: 겹치면 건너뛰고, 2분 넘게 멈춘 건 넘겨받는다
  assert public.gs_begin_sync(), 'first sync starts';
  assert not public.gs_begin_sync(), 'overlapping sync skips';
  perform public.gs_finish_sync('{"inventory_rows": 5, "sales_rows": 3, "last_synced_at": "2026-12-15T10:00:00Z"}');
  assert public.gs_begin_sync(), 'sync starts again after finish';
  update private.google_sheet_link set sync_started_at = now() - interval '3 minutes';
  assert public.gs_begin_sync(), 'stale lease is taken over';
  perform public.gs_finish_sync('{"status": "needs_reconnect", "error": "invalid_grant"}');
  assert not public.gs_begin_sync(), 'no sync while needs_reconnect';
  j := public.gs_get_link();
  assert j->>'status' = 'needs_reconnect' and j->>'last_error' = 'invalid_grant' and (j->>'inventory_rows')::int = 5
    and j->>'last_synced_at' is not null, format('finish_sync: %s', j - 'refresh_token');

  -- 같은 시트로 다시 연결하면 행 수를 기억하고(남은 행 비우기), 다른 시트면 0부터
  perform public.gs_save_link(o, link);
  j := public.gs_get_link();
  assert j->>'status' = 'ok' and j->>'last_error' is null and (j->>'inventory_rows')::int = 5, format('same sheet: %s', j - 'refresh_token');
  perform public.gs_save_link(o, link || '{"spreadsheet_id": "sheet-2"}');
  assert (public.gs_get_link()->>'inventory_rows')::int = 0, 'new sheet starts from zero rows';

  -- 끊기: owner만, 비밀과 연결 행 삭제, 작업 기록에 토큰 없음
  perform pg_temp.expect_error(format('select public.gs_disconnect(%L)', m), 'forbidden');
  perform public.gs_disconnect(o);
  assert public.gs_get_link() is null, 'link removed';
  select count(*) into n from vault.secrets where name = 'google_refresh_token';
  assert n = 0, 'vault secret removed';
  select count(*) into n from public.audit_log where actor = o and action in ('google_sheets_connect', 'google_sheets_disconnect');
  assert n = 5, format('4 connects + 1 disconnect logged, got %s', n);
  assert not exists (
    select 1 from public.audit_log where action like 'google_sheets_%' and (coalesce(after::text, '') like '%tok-%' or coalesce(before::text, '') like '%tok-%')
  ), 'audit has no token';

  -- 30초 동기화 작업
  select count(*) into n from cron.job where jobname = 'google-sheets-sync' and schedule = '30 seconds';
  assert n = 1, 'cron job scheduled';
end $$;
