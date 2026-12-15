# 구글시트 연결 설계: ERP 버튼 하나로 재고·판매 내역 실시간 동기화

상태: 초안 (2026-12-15). 사용자 승인 전.
관련: `supabase/functions/inventory-feed` + `tools/sheets/inventory-sync.gs` (커밋 `d519104`, Apps Script 시험판)

## 1. 왜 하나

- 비교 대상(포터리)은 전자바코드를 찍을 때마다 엑셀·구글시트에 재고가 기록된다. POSTIC은 BLE 게이트웨이가 옷마다 단 태그를 계속 듣기 때문에 **재고 조사를 안 해도 늘 맞는 재고표**를 줄 수 있다. 판매 안 됐는데 사라진 옷도 잡는다.
- 빈티지샵 사장님들은 이미 구글시트로 장부를 쓴다(에곤 원장도 구글시트). 새 화면을 배우게 하지 말고, 익숙한 시트에서 숫자를 보게 한다.
- **비개발자도 직접 연결할 수 있어야 한다.** Apps Script 시험판은 코드 붙여넣기, 스크립트 속성, 구글 "확인되지 않은 앱" 경고 화면 때문에 사장님 혼자 붙일 수 없다. 그래서 ERP에 버튼을 두고 구글 로그인만으로 끝나게 한다.
- ERP 우선 방향(재고 관리 + 매출 관리)의 일부다.

## 2. 목표, 비목표, 안티목표

**목표**
- ERP 설정의 "구글시트" 패널에서 대표(owner)가 버튼 한 번 + 구글 허용으로 연결한다.
- POSTIC이 사장님 구글 드라이브에 새 시트를 만든다. 탭은 두 개: **실시간 재고**, **판매 내역**.
- 약 30초마다 갱신한다.
- ERP에서 연결 상태, 연결된 구글 계정, 마지막 갱신 시각, 오류를 보여 주고, 시트 열기와 연결 끊기를 할 수 있다.

**비목표 (이번에 안 함)**
- 시트에서 고친 값을 POSTIC으로 되돌리기. 원본은 ERP다.
- 기존 시트(에곤 원장)에 탭을 붙이기. 좁은 권한(drive.file)으로는 사장님이 직접 고른 파일만 열 수 있어 파일 선택기(Google Picker)가 필요하다. 이번엔 새 시트를 만든다.
- 여러 매장. 지금 DB는 매장 하나다.
- 입고·조정·분실 이력 탭(사용자가 고르지 않은 3번 안).
- ERP 엑셀 다운로드 버튼(별도 작업).

**안티목표 (이렇게 되면 실패)**
- 사장님 드라이브의 다른 파일까지 볼 수 있는 권한을 요청한다 (`drive`, `spreadsheets` 전체 범위 금지).
- 구글 토큰이나 클라이언트 비밀이 공개 레포, 브라우저 번들, 로그, 채팅에 남는다.
- 시트 쓰기가 실패하거나 느려서 ERP, 손님 앱, 게이트웨이 수신(`g1-ingest`)이 느려지거나 멈춘다.
- 연결이 조용히 끊겨 사장님이 옛 숫자를 믿는다. 끊기면 ERP와 시트 맨 윗줄에 반드시 보인다.

## 3. 제약

- 레포 `wjddns0122/postic`은 **공개**다. 비밀은 Supabase secrets와 Vault에만 둔다.
- Supabase MCP 커넥터가 지금 없다. 마이그레이션은 Supabase CLI(`supabase link` + `supabase db push`)나 SQL Editor로, SQL 테스트는 `scripts/sqltest.sh`로 한다. CLI는 postic-prototype 소유 계정으로 로그인되어 있어야 한다.
- Vercel 프로젝트는 Git에 연결돼 있지 않고 환경 변수도 없다. 배포는 깨끗한 `origin/main`에서 CLI로, 사용자 승인 뒤에만 한다.
- 구글 OAuth 앱이 "테스트" 상태면 refresh token이 7일 뒤 만료된다. 실사용 전에 "프로덕션"으로 게시한다. 범위는 비민감 범위만 쓴다: `https://www.googleapis.com/auth/drive.file`, `openid`, `email`.
- Sheets API 쓰기 한도는 사용자당 분당 60회 수준이다. 30초 주기에 요청 2~3개면 분당 6회 이하다.
- Edge Function은 UTC로 돈다. 시트에 보이는 시각은 모두 한국 시간(KST)이다.
- `egonhaus.kr`은 2026-12-15에 Vercel `postic` 프로젝트에 붙였다(가비아 DNS: A 레코드 2개, www는 CNAME, www→apex 308). HTTPS 인증서 발급 완료. 다른 서비스가 쓰던 도메인이 아니다(새로 산 도메인, DNS가 비어 있었음).
- Supabase 프로젝트는 실서비스용 하나뿐이고 스테이징이 없다. 그래서 **production에 단계별로 추가 배포**한다(10.1절). 모든 변경은 추가만 하고 기존 동작을 바꾸지 않는다.

## 4. 고른 방법

| 안 | 사장님이 할 일 | 실시간 | 판단 |
|---|---|---|---|
| **A. ERP 버튼 + 구글 OAuth** | 버튼, 구글 허용 | 약 30초 | **선택 (2026-12-15)** |
| B. 템플릿 시트 사본 + Apps Script 메뉴 | 사본 만들기, 매장 코드 붙여넣기, 경고 화면 통과 | 1분 | 경고 화면이 남고 매장마다 열쇠 전달 필요 |
| C. `=IMPORTDATA(주소)` | 수식 한 줄 | 약 1시간 | 실시간 아님, 열쇠가 셀에 보임 |
| D. ERP 엑셀 다운로드 | 버튼 | 아님 | 연동이 아님. 나중에 보조 수단으로 |

사용자는 A를 골랐고, 시트 내용은 **재고 + 판매 내역**(2번)으로 정했다.

## 5. 사용자 흐름 (ERP 설정 → 구글시트 패널)

```
[연결 전]
 구글시트
 재고와 판매 내역을 내 구글시트에서 실시간으로 봐요.
 POSTIC이 만든 시트 파일 하나만 다뤄요. 다른 파일은 못 봐요.
 [ 구글 계정으로 연결 ]          ← 대표만 누를 수 있음. 매니저·직원은 "대표만 연결할 수 있어요"

[연결됨]
 구글시트 · 연결됨
 계정  owner@gmail.com
 시트  EGONHAUS 재고·판매          [ 시트 열기 ↗ ]
 마지막 갱신 12초 전
 [ 연결 끊기 ]                   ← 대표만

[다시 연결 필요]
 구글시트 · 연결이 끊겼어요
 구글에서 권한을 취소했거나 시트가 삭제됐어요. 시트 숫자가 멈춰 있어요.
 [ 다시 연결 ]
```

- 버튼을 누르면 구글 로그인·허용 화면으로 갔다가 ERP 설정으로 돌아온다(`?google=ok` 또는 `?google=error`).
- 연결 끊기: 구글 토큰을 취소하고 POSTIC의 연결 정보를 지운다. 시트 파일은 사장님 드라이브에 그대로 남는다(더 이상 갱신되지 않음).
- **다시 연결할 때 시트 (빌더 판단으로 정함)**: 저장된 시트를 새 토큰으로 먼저 열어 본다. 열리면 그 시트를 계속 쓴다(사장님이 만든 피벗·메모 탭이 남는다). 안 열리면(권한 취소로 파일 접근이 사라짐, 삭제됨) 새 시트를 만들고 ERP에 "새 시트를 만들었어요"라고 알린다.
- 다른 구글 계정으로 다시 연결하면 옛 토큰을 취소한다. **같은 계정**(OpenID `sub`로 비교)이면 옛 토큰을 취소하지 않는다. 같은 계정의 권한 취소는 방금 받은 권한까지 없앨 수 있어서다.
- 연결 끊기는 토큰을 취소하므로, 그다음 연결은 새 시트를 만든다.

## 6. 시트 모양

시트 파일 하나, 탭 두 개. 각 탭의 1행은 상태 줄, 2행은 제목, 3행부터 데이터. 1~2행은 고정한다.

**탭 1: 실시간 재고**
- 상태 줄: `마지막 갱신 12/15 19:03:21 · 게이트웨이 정상 · 판매중 27벌 · 매장 감지 25벌 · 확인 필요 2건`
- 열: No. · 상품코드 · 상품명 · 브랜드 · 위치 · 가격 · 재고 · 상태(판매중/판매됨/숨김) · 매장(●/○/–/?) · 마지막 감지 · 알림
- 규칙은 `inventory-feed`의 `rows.ts`와 **똑같다**(1분 안에 들림 = ●, 판매 안 된 옷 30분 미감지 = ⚠, 팔린 옷이 들림 = 태그 회수, 게이트웨이 2분 무신호 = 전부 ? 와 알림 보류, 시뮬레이터 신호 무시). 알림 있는 행은 옅은 빨강 배경.

**탭 2: 판매 내역**
- 대상: `orders.type = 'purchase'`만 (피팅 요청 제외). 최신순. 최근 2,000건까지.
- 상태 줄: `마지막 갱신 19:03:21 · 오늘 순매출 ₩412,000 (5건) · 이번 달 순매출 ₩3,120,000 (38건)`
  - 순매출 정의는 ERP `erp_sales_daily`와 같아야 한다: 주문일(KST) 기준 취소 아닌 주문 금액 합 − 환불 마감일(KST) 기준 환불 금액 합. ERP 숫자와 시트 숫자가 다르면 안 된다.
- 열: 주문 시각 · 픽업 코드 · 상품코드 · 상품명 · 사이즈 · 금액 · 결제수단 · 상태 · 처리 직원 · 마감 시각
  - 상태: 준비중 / 준비 완료 / 완료 / 취소 / 환불 (`status`와 `outcome`에서 만든다)
  - 처리 직원: `staff_members.display_name` (없으면 빈칸). 손님 기기 ID는 넣지 않는다.

**공통**
- 데이터 영역에 "경고만" 보호를 건다. 사장님이 고치려 하면 "POSTIC이 덮어써요" 경고가 뜬다.
- 사장님이 다른 탭을 추가해 피벗·메모를 해도 된다. POSTIC은 자기 탭 두 개만 다시 쓴다.
- 탭은 이름이 아니라 sheetId로 찾는다. 사장님이 탭 이름을 바꿔도 계속 쓴다. 탭을 지우면 다시 만든다.
- 데이터가 줄면 아래 남는 행을 비운다.

## 7. 구조

### 7.1 Edge Function `google-sheets` (verify_jwt 끔, 경로마다 인증)

| 경로 | 인증 | 하는 일 |
|---|---|---|
| `POST /start` | ERP 로그인 JWT, **owner만** | state 생성(랜덤, 해시로 저장, 10분, 1회용, user_id, return_to) → 구글 인증 URL 반환 (`access_type=offline`, `prompt=consent`, 범위 3개) |
| `GET /callback` | state | state 확인·소모 → code를 토큰으로 교환 → 이메일 확인 → 시트 생성(탭 2개, 보호, 고정) → 저장 → 첫 동기화 → `return_to/erp/settings?google=ok`로 302. 실패면 `?google=error&reason=<코드>` |
| `POST /sync` | `x-cron-key` = `CRON_KEY` | 연결 없으면 바로 끝. access token 발급 → 재고 행 + 판매 행 → 두 탭을 요청 한두 번에 쓰기 → 상태 기록 |
| `POST /disconnect` | ERP JWT, **owner만** | 구글 토큰 취소 → Vault 비밀 삭제 → 연결 행 삭제 → 작업 기록 |

- 리디렉션 URI는 `https://egonhaus.kr/oauth/google/callback`이다. `vercel.json`에 이 경로를 Supabase 함수 `/google-sheets/callback`으로 넘기는 rewrite를 SPA 전체 rewrite **앞에** 추가한다.
  - 이유: 구글이 게시 단계에서 승인 도메인 소유 확인을 요구하면 `supabase.co`는 확인할 수 없다. `egonhaus.kr`은 가비아 TXT 레코드로 확인할 수 있다.
- `return_to` 허용 목록: `https://egonhaus.kr`, `https://postic-three.vercel.app`, `http://localhost:5173`. 그 밖의 값은 `https://egonhaus.kr`로 바꾼다.

### 7.2 데이터 (새 마이그레이션, 기존 테이블은 안 바꿈)

- `private.google_sheet_link` (행 하나, `id = 1` 제약): 구글 계정 `sub`, 구글 이메일, spreadsheet_id, 시트 URL, 재고 탭 sheetId, 판매 탭 sheetId, refresh token의 Vault secret id, 연결한 사람, 연결 시각, 상태(`ok` / `needs_reconnect`), 마지막 동기화 시각, 마지막 오류와 시각.
- `private.google_oauth_state`: state 해시, user_id, return_to, 만료 시각, 사용 시각.
- **Vault**: refresh token, 그리고 pg_cron이 함수를 부를 때 쓰는 `CRON_KEY`.
- ERP용 RPC `public.erp_google_sheet_status()`: security definer, **manager 이상** 읽기. 이메일, 시트 URL, 상태, 마지막 동기화, 마지막 오류만 돌려준다(토큰·secret id 없음). 버튼은 owner만 활성.
- Edge Function이 쓰는 RPC는 `public`에 두되 `anon`, `authenticated` 실행 권한을 빼고 `service_role`만 허용한다(기존 `private.staff_ok`처럼 API로 직접 노출되지 않게).
- 연결·끊기·다시 연결은 기존 `audit_log`에 남긴다.
- `pg_cron` + `pg_net`을 켜고, 30초마다 `POST /sync`를 부르는 작업을 만든다. 키는 Vault에서 읽는다.

### 7.3 코드 배치

- `supabase/functions/_shared/inventory.ts`: 지금 `inventory-feed/rows.ts`를 옮긴다. `inventory-feed`와 `google-sheets`가 같이 쓴다. 기존 테스트는 같이 옮긴다.
- `supabase/functions/_shared/sales.ts`: 판매 행·요약 만들기 (순수 함수, vitest).
- `supabase/functions/google-sheets/`: 라우팅, 구글 API 호출(토큰 교환, 시트 생성, 값 쓰기, 토큰 취소), 시트 요청 만들기(순수 함수, vitest).
- ERP: `src/erp/pages/Settings.tsx`에 "구글시트" 패널, `src/erp/api.ts`에 호출 함수. 화면은 DESIGN.md를 따른다.
- `inventory-feed`와 Apps Script는 개발·비상용으로 남긴다.

### 7.4 비밀

| 이름 | 어디 | 누가 넣나 |
|---|---|---|
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Supabase secrets | 사용자가 로컬 파일(커밋 안 됨)에 넣으면 CLI `--env-file`로 등록. 채팅에 붙이지 않는다 |
| `CRON_KEY` | Supabase secrets + Vault | 빌더가 생성 |
| refresh token | Vault | 함수가 저장 |

## 8. 실패와 경계

- **권한 취소·비밀번호 변경 등으로 refresh 실패(`invalid_grant`)** → 상태 `needs_reconnect`, 동기화 중단, ERP에 "연결이 끊겼어요".
- **시트 파일 삭제(404)** → `needs_reconnect`. 다시 연결하면 새 시트를 만든다.
- **시트가 휴지통에 있음**: Sheets API는 휴지통 파일에도 계속 써진다. 그래서 Drive API `files.get`(drive.file 범위로 가능)으로 `trashed`를 10분에 한 번 확인하고, 휴지통이면 `needs_reconnect`로 바꾼다 (빌더 판단).
- **일시 오류(429, 5xx, 시간 초과)** → 상태는 `ok` 유지, 마지막 오류와 시각만 기록, 다음 주기에 다시 시도. ERP는 마지막 갱신이 5분 넘게 멈추면 경고를 보여 준다.
- **동시 실행**: 앞선 동기화가 안 끝났으면 이번 차례는 건너뛴다.
- **게이트웨이 끊김**: 재고 탭 상태 줄에 표시, 옷별 알림 보류(`rows.ts` 규칙).
- **state 위조·재사용**: 해시 저장, 1회용, 10분 만료, 시작한 owner의 user_id와 묶음.
- **연결한 owner가 비활성화되거나 역할이 바뀜**: 연결은 유지한다(매장 연결이지 개인 연결이 아님). 끊기는 다른 owner가 할 수 있다.
- 동기화가 실패해도 ERP, 손님 앱, `g1-ingest`에는 영향이 없다(별도 함수, 별도 작업).

## 9. 사용자 준비 (사람이 할 일)

1. `egonhaus0412@gmail.com` 계정으로 Google Cloud 콘솔에서 프로젝트 만들기(예: EGONHAUS). 지원 이메일이 이 계정이어야 동의 화면에 쓸 수 있다. **Google Sheets API**와 **Google Drive API** 사용 설정.
2. Google 인증 플랫폼(OAuth 동의 화면): 앱 이름 **EGONHAUS**, 지원 이메일 `egonhaus0412@gmail.com`, 승인 도메인 `egonhaus.kr`, 홈페이지 `https://egonhaus.kr`, 개인정보처리방침 `https://egonhaus.kr/privacy`, 범위 `drive.file` · `openid` · `email`. 처음에는 로고 이미지를 올리지 않는다. 로고 이미지가 있으면 구글 브랜드 확인(며칠)이 붙기 때문이다. EGONHAUS 로고 파일이 생기면 실연동 테스트 뒤에 올린다.
3. OAuth 클라이언트(웹 애플리케이션) 만들기: 리디렉션 URI `https://egonhaus.kr/oauth/google/callback`. 클라이언트 ID와 비밀은 로컬 파일에 넣고 알려 주기(채팅에 붙이지 않음).
4. 실연동 테스트는 "테스트" 상태에서 테스트 사용자로 한다. 통과하면 게시 상태를 **프로덕션**으로. 구글이 도메인 소유 확인을 요구하면 Search Console에서 받은 TXT 레코드를 가비아 `egonhaus.kr`에 추가.
5. 연결 테스트용 구글 계정 준비(사장님 계정 또는 팀 테스트 계정). 동의 화면 클릭은 사람이 한다.

## 9.1 개인정보처리방침 페이지

- `https://egonhaus.kr/privacy`에 공개 페이지를 하나 둔다(SPA 라우트, 로그인 불필요). 구글 동의 화면과 게시 단계에서 링크로 쓴다.
- 내용: 운영 주체와 연락처, 구글 계정에서 받는 것(이메일 주소, POSTIC이 만든 시트 파일 접근), 쓰는 곳(그 시트에 재고·판매 내역 쓰기), 보관(연결을 끊으면 토큰 삭제), 연결 끊는 방법(ERP 또는 구글 계정 권한 설정).
- 운영자 정보 (사용자 제공, 2026-12-15. 공개 페이지와 공개 레포에 그대로 들어간다):
  - 상호: EGONHAUS
  - 대표자: 황민욱 외 1명
  - 사업자등록번호: 667-36-01723
  - 이메일: egonhaus0412@gmail.com

## 10. 테스트

- **vitest**
  - 판매 행: 상태 라벨 5가지, KST 시각, 최신순, 2,000건 상한, 피팅 제외, 직원 이름 없음 처리.
  - 순매출 요약: 취소 제외, 환불은 마감일 기준 차감, 오늘·이번 달 경계(KST 자정, 월초).
  - 시트 요청: 두 탭 쓰기, 남는 행 비우기 범위, 알림 행 배경.
  - return_to 허용 목록, state 만료·재사용 거부.
  - 옮긴 재고 규칙 테스트 13개 유지.
- **SQL** (`scripts/sqltest.sh`, 롤백)
  - `erp_google_sheet_status`: owner·manager 읽기 가능, staff·anon 거부, 토큰·secret id가 결과에 없음.
  - service_role 전용 RPC를 anon·authenticated가 실행 못 함.
  - state 1회용, 만료.
- **실연동** (사람이 구글 허용 클릭)
  - 연결 → 시트 생성, 탭 2개 확인 → 기존 흐름으로 판매 1건 → 30초 안에 판매 내역 반영, 순매출이 ERP와 같음 → 태그 하나 들고 나가기(게이트웨이 켜져 있을 때) → ○ 반영 → 구글 계정에서 POSTIC 권한 취소 → ERP "다시 연결" 표시 → 다시 연결 → 연결 끊기.
- 기존 테스트 41개와 `npm run build` 통과.

### 10.1 배포 순서 (production, 단계마다 사용자 승인)

1. `vercel.json` rewrite + `/privacy` 페이지 + EGONHAUS 표기(12절) 배포. 기능은 그대로고 보이는 이름만 바뀐다.
2. 마이그레이션(`pg_cron`, `pg_net`, 새 테이블·RPC) + `google-sheets` 함수 + secrets. 연결이 없으면 30초 작업은 바로 끝난다.
3. ERP 설정 패널 배포.
4. 구글 앱 "테스트" 상태에서 실연동 테스트 → 통과하면 "프로덕션" 게시.

## 11. 빌더에게 맡김

이미 빌더 판단으로 정해 문서에 적은 것: 동의 화면에 로고 이미지는 나중에(9절), 다시 연결 때 시트 재사용(5절), 같은 계정이면 옛 토큰 취소 안 함(5절), 휴지통 확인용 Drive API(8절), 단계별 production 배포(10.1절), 로고 없이 동의 화면 구성(9절).


- 설정 패널의 세부 화면과 문구 (DESIGN.md 안에서).
- 시트 제목, 열 너비, 서식 세부.
- 동기화 주기의 정확한 값(30초 근처), 동시 실행 방지 방법.
- 판매 행 상한 숫자(2,000 근처).
- 구글 API를 부를 때 쓸 라이브러리 여부(직접 fetch 권장).

## 12. 브랜드 표기: POSTIC → EGONHAUS

사용자 결정(2026-12-15): 손님과 사장님에게 보이는 이름과 로고는 **EGONHAUS**로 바꾸고, 도메인은 `egonhaus.kr`을 쓴다.

- 바꾸는 곳(화면에 보이는 글자만): 브라우저 제목(`index.html`), 손님 화면 워드마크(`src/ui.tsx`), ERP 워드마크(`src/erp/ErpShell.tsx` 두 곳), 매장 표시 `STORE_LABEL`과 직원 대시보드 부제(`src/ui.tsx`, `src/pages/Admin.tsx`)의 "POSTIC 홍대점 3F" 데모 문구, 구글 동의 화면 앱 이름, 시트 제목, 개인정보처리방침.
- 워드마크는 지금처럼 Oswald Bold 글자로 쓴다(DESIGN.md 그대로, 이미지 로고 아님).
- 결제수단 이름 `POSTIC Pay · 카드`는 `카드`로 바꾼다.
- 안 바꾸는 곳: 레포·함수·DB 이름, 코드 주석, DESIGN.md의 디자인 시스템 이름. 내부 이름은 POSTIC 그대로다.
- 배포 1단계(10.1절)에 같이 넣는다.
