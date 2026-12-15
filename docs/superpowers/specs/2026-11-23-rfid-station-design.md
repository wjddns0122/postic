# POSTIC RFID 스테이션 설계

- 2026-11-23 · 상태: 초안 (승인 전)
- 범위: 예전 RFID 캡스톤 하드웨어(RC522 + ESP)를 POSTIC에 붙인다. 픽업 확정과 태그 등록을 서버가 자동으로 처리하고, 화면은 POSTIC 웹(ERP)에 둔다.

## 1. 왜

- 팀에서 RFID와 BLE를 합치자는 제안이 나왔다. 예전 캡스톤(`rfid_user`, `rfid_admin` Flutter 앱, RC522 + ESP8266, Firebase)의 하드웨어가 남아 있다. Firebase DB는 테스트 모드가 끝나 지금은 모든 요청이 401로 막혀 있다.
- POSTIC 기획서는 "RFID 계산대는 고정된 자리에서만 인식"을 기존 방식의 한계로 적었다. 그래서 역할을 나눈다.
  - 매장 전체에서 둘러보기: BLE (지금 그대로)
  - 고정된 자리에서 확정하기: RFID (픽업대, 입고 데스크)
- BLE 비콘은 상품당 하나지만 RFID 스티커는 옷 한 벌마다 붙는다. ERP 재고를 실물 한 벌 단위로 세는 근거가 된다.

## 2. 목표 · 하지 않는 것 · 실패 조건

**목표**
1. **픽업 스테이션**: 직원이 옷을 대면 서버가 그 옷의 SKU와 맞는 구매 주문을 찾아 "수령 완료"로 바꾼다. 손님 주문 화면은 기존 Broadcast로 바로 바뀐다.
2. **등록 스테이션**: ERP에서 "상품·사이즈 + 장수"로 등록 모드를 켜 두면, 대는 태그마다 그 SKU로 등록하고 재고를 1씩 입고한다.
3. ERP `태그·게이트` 화면에서 RFID 스테이션 연결 상태, 실시간 태깅 기록, 미등록 태그를 본다.
4. 스테이션은 대자마자 결과를 소리로 알려 준다. 성공과 실패가 구분돼야 한다.

**하지 않는 것**
- 셀프 장바구니(예전 라이브 카트), 여러 벌 주문
- UHF E310 게이트·휴대 단말기, 출입 도난 방지 게이트
- 손님 폰 NFC 태깅, 피팅룸 RFID
- 여러 매장
- Flutter 앱 수정·유지, Firebase 복구

**실패로 치는 것 (기능이 돼도 실패)**
- 후보 주문이 둘 이상인데 서버가 하나를 골라 남의 주문을 조용히 완료한다.
- 스테이션 키 없이 보낸 요청으로 주문이나 재고가 바뀐다.
- 한 번 댄 것이 두 번 처리된다 (주문 중복 완료, 재고 +2).
- 기존 손님 흐름, BLE 수신(`g1-ingest`), ERP 기존 기능 중 하나라도 깨진다.

## 3. 제약

- 실DB(`postic-prototype`)가 운영 중이다. 마이그레이션은 추가만 한다. 기존 테이블 컬럼과 함수는 바꾸지 않고, 필요하면 새 함수·트리거를 더한다. 스테이션 행이 하나도 없으면 아무 동작도 일어나지 않아야 한다.
- 하드웨어:
  - RC522 (13.56MHz, 2~5cm, 4바이트 UID 카드·스티커)
  - ESP8266(NodeMCU) 4개, ESP32 DevKitC. 기존 코드는 ESP8266 기준이다.
  - 부저(5V 능동) 2개가 있다. 아직 배선됐는지는 모른다.
- ESP는 HTTPS 인증서를 검증하지 않는다(`setInsecure`). 스테이션 키는 사실상 평문으로 나간다고 보고 설계한다.
- 예전 RFID 레포 두 개는 **공개** 레포다. 키와 와이파이 비밀번호를 거기에 두지 않는다. 새 펌웨어는 비공개 `postic` 레포의 `hardware/`에 두고, 비밀값은 커밋하지 않는 `secrets.h`에 둔다.
- 무료(Nano) DB라서 실시간은 Postgres Changes 대신 `realtime.send` Broadcast를 쓴다. 기존 `orders_broadcast`와 같은 방식이다.
- 시연 Wi-Fi는 핫스팟이다. ESP8266은 2.4GHz만 된다.

## 4. 방식

| | 방식 | 장점 | 단점 |
|---|---|---|---|
| A | 직원 화면이 처리: 스테이션은 기록만, 직원이 ERP에서 탭 | 키가 새도 기록만 쌓임. 누가 처리했는지 남음 | 픽업마다 탭 1번. ERP 화면이 켜져 있어야 함 |
| **B** | **서버 자동 처리 (선택)** | 대면 끝. 시연에서 바로 보임 | 키를 가진 사람은 주문을 완료할 수 있음 → 아래 안전장치로 줄임 |
| C | ESP가 DB에 직접 쓰기 | 함수 하나 덜 만듦 | DB 키를 펌웨어에 넣어야 함. B보다 나은 점 없음 → 버림 |

선택: **B** (2026-11-23 사용자 결정).

B의 위험을 줄이는 장치:
- 스테이션마다 다른 키를 쓴다. DB에는 해시만 두고, ERP에서 언제든 재발급하거나 끌 수 있다.
- 픽업 스테이션은 후보 주문이 정확히 하나일 때만 완료한다. 둘 이상이면 직원이 고른다.
- 태그 하나는 주문 하나에만 쓰인다. 한 번 판매된 태그는 다시 완료를 만들지 못한다.
- 모든 자동 처리는 주문 메모(`order_notes`)와 감사 기록에 스테이션 이름으로 남는다.
  - 감사 기록: `rfid_tap`은 service role로 돌아서 `auth.uid()`가 null이다. 그래서 기존 `audit_row` 트리거가 주문 변경을 `actor_kind = 'pin'`으로 남긴다. 기존 CHECK와 트리거를 바꾸지 않고, `rfid_tap`이 `actor_kind = 'system'`, `action = 'rfid_complete'`, `after`에 스테이션 id·이름을 담은 행을 하나 더 넣는다. 감사 화면이 생기면 `pin` 행 옆의 이 행으로 스테이션을 알 수 있다. (작성자 결정)

## 5. 설계

### 5.1 흐름

```
ESP + RC522 ── POST {uid}, 헤더 x-station-id / x-station-key ──▶ Edge Function rfid-ingest
                                                                    │ service role
                                                                    ▼
                                                        rfid_tap(station, key, uid)  ← 한 트랜잭션
                                                                    │
            ◀──────────── 결과 JSON {result, ...} ───────────────────┤
     부저 울림                                                      ├─ realtime.send → staff:rfid (ERP 실시간 기록)
                                                                    └─ orders 변경 → 기존 orders_broadcast → 손님 화면
```

### 5.2 데이터 (새 테이블)

- `rfid_stations`: `id` text pk (예: `pickup-1`), `name`, `role` (`pickup` | `register`), `key_hash` (sha256 hex), `active`, `last_seen_at`, `created_at`
- `rfid_tags`: `uid` text pk (대문자 hex), `sku_id` → `skus`, `state` (`in_stock` | `sold`), `order_id` → `orders` (null 가능, 값이 있으면 유일), `registered_at`, `registered_by_station`, `registered_by_staff`
  - 태그 하나 = 옷 한 벌. SKU 하나에 태그 여러 개.
- `rfid_scans`: `id`, `station_id`, `uid`, `result`, `order_id`, `sku_id`, `created_at`. 쌓기만 한다.
- `rfid_register_runs`: 등록 모드. 스테이션당 최대 하나. `station_id`, `sku_id`, `remaining`, `receive` (입고 같이 하기), `armed_by`, `expires_at`.

권한: 네 테이블 모두 손님(anon)과 로그인 사용자(authenticated)의 직접 쓰기를 막는다. ERP 직원은 읽기만 한다. 쓰기는 함수로만 한다.

### 5.3 `rfid_tap` 결과

**공통**
- 스테이션이 없거나, 꺼져 있거나, 키가 틀리면 `forbidden`. 스캔 기록을 남기지 않는다.
- 키가 맞으면 `last_seen_at`을 갱신한다.
- 같은 스테이션에서 같은 UID가 3초 안에 다시 오면 `duplicate`. 아무것도 바꾸지 않는다.
- 결과는 매번 `rfid_scans`에 쌓고 `staff:rfid`로 보낸다.

**픽업 스테이션**
- 후보 주문: `type = 'purchase'`, `outcome is null`, `status in ('ready', 'preparing')`, `sku_id = 태그의 sku_id`, 그리고 **오늘(Asia/Seoul) 만든 주문**만.
  - `ready`와 `preparing`을 같이 센다. `ready`를 먼저 고르지 않는다. 같은 SKU에 `ready` 하나와 `preparing` 하나가 있으면 `ambiguous`다.
  - 이유: 실DB에 11/17에 만들어진 뒤 닫히지 않은 구매 주문 4건(`preparing`)이 남아 있다(2026-11-23 확인). 날짜 제한이 없으면 남은 주문이 오늘 손님 주문 대신 조용히 완료될 수 있다. 하루 지난 주문은 `no_order`가 되고 직원이 ERP에서 손으로 완료한다. (작성자 결정)

| result | 조건 | 하는 일 |
|---|---|---|
| `completed` | 등록된 태그, `in_stock`, 후보가 정확히 1개 | 주문 `done` / `completed` / `closed_at`, `order_notes`에 `complete` · `RFID <스테이션 이름>` · actor null. 태그 `sold` + `order_id` |
| `ambiguous` | 후보 2개 이상 | 아무것도 안 바꿈. ERP에서 직원이 주문을 고름 (5.5) |
| `no_order` | 후보 0개 | 없음 |
| `unknown_tag` | 등록 안 된 태그 | 미등록 목록에 표시 |
| `already_sold` | 이미 `sold`인 태그 | 없음 |

**등록 스테이션**

| result | 조건 | 하는 일 |
|---|---|---|
| `registered` | 등록 모드 켜짐, 새 태그 | `rfid_tags` 추가. `receive`면 `inventory_movements`에 `receive` +1 (note `RFID <스테이션>`). `remaining` −1, 0이 되면 모드 끔 |
| `already_registered` | 이미 등록된 태그 | 그 태그의 상품·사이즈를 돌려줌 |
| `not_armed` | 등록 모드 꺼짐 또는 만료 | 미등록 목록에 표시 |

**심장 박동**: 펌웨어가 60초마다 `{"ping": true}`를 보내면 `last_seen_at`만 갱신하고 `pong`을 돌려준다. 스캔 기록은 남기지 않는다.

### 5.4 ERP 쪽 함수 (직원 로그인 필요)

- `erp_rfid_station_save(id, name, role)`, `erp_rfid_station_rotate_key(id)` → 새 키를 한 번만 돌려준다. `erp_rfid_station_set_active(id, bool)`. manager 이상.
- `erp_rfid_arm(station, sku, count, receive)`, `erp_rfid_disarm(station)`. staff 이상. 기본 만료 10분.
- `erp_rfid_resolve(scan_id, order_id)`: `ambiguous` 스캔의 후보 중 직원이 고른 주문을 완료한다. actor는 그 직원.
- `erp_rfid_link_tag(uid, sku, receive)`: 미등록 태그를 손으로 연결한다.
- 환불: RFID로 `sold`가 된 태그의 주문이 `refunded`가 되면 태그를 `in_stock`, `order_id` null로 되돌린다. `orders`에 트리거를 새로 단다. 기존 함수는 건드리지 않는다.

### 5.5 ERP 화면 (`태그·게이트` 페이지에 RFID 섹션 추가)

- **스테이션**: 이름, 역할, 연결 상태(마지막 수신 2분 안 = 연결됨), 키 재발급(새 키는 한 번만 보여 줌), 끄기·켜기. 추가·재발급은 manager 이상.
- **등록 모드**: 상품·사이즈 고르기, 장수, "입고도 같이" (기본 켬), 켜기·끄기, 남은 장수.
- **실시간 태깅 기록**: 최근 30건, 결과 배지. `ambiguous`는 후보 주문 고르기 버튼.
- **미등록 태그**: `unknown_tag` / `not_armed`로 본 UID, 손으로 연결.
- 주문 목록·상세: RFID로 완료된 주문에 작은 배지.
- 손님 화면은 바꾸지 않는다. 주문 화면은 기존 Broadcast로 "수령 완료"가 된다.

### 5.6 Edge Function `rfid-ingest`

- `POST`, body `{"uid": "D6A32907"}` 또는 `{"ping": true}`. 헤더 `x-station-id`, `x-station-key`.
- UID는 대문자로 바꾼 뒤 `^[0-9A-F]{8,20}$`인지 확인한다. 아니면 400.
- service role로 `rfid_tap`을 부른다. `rfid_tap`은 service role만 실행할 수 있다.
- 응답: 200 + `{result, product?, size?, pickup_no?}`. `forbidden`은 403. 시간은 서버 시간을 쓴다 (ESP `millis()`는 안 씀).
- `g1-ingest`는 건드리지 않는다.

### 5.7 펌웨어 (`hardware/rfid-station/`)

- 기존 `rfid.ino`(ESP8266 + RC522)를 바탕으로 한다. ESP32는 `#if` 분기로 같이 지원한다.
- `secrets.h` (gitignore): `WIFI_SSID`, `WIFI_PASS`, `STATION_ID`, `STATION_KEY`, `INGEST_URL`. `secrets.example.h`만 커밋한다.
- 부저 (선택, 핀 하나):
  - 성공 (`completed`, `registered`): 짧게 1번
  - 확인 필요 (`ambiguous`, `unknown_tag`, `not_armed`, `already_registered`): 짧게 2번
  - 실패 (`no_order`, `already_sold`, `forbidden`, 네트워크 오류): 길게 1번
  - 부저가 없으면 시리얼 출력만.
- Wi-Fi가 끊기면 다시 붙는다. 60초마다 ping. 같은 카드 연속 인식은 기존처럼 1초 쉰다 (서버 3초 중복 방지와 별개).
- 배선은 예전 `CLAUDE.md` 표를 따른다.

### 5.8 시연 준비

- 시연 옷 3벌에 RFID 스티커를 붙이고, 등록 스테이션으로 각 SKU에 등록한다.
- 시나리오: 손님이 BLE로 옷 발견 → 구매 → 직원 "준비 완료" → 픽업대에서 옷을 댐 → 삑 + 손님 화면 "수령 완료".

### 5.9 테스트 · 검증

- SQL 테스트 (기존 ERP 테스트 방식):
  - 결과 값 하나하나
  - 3초 중복
  - 같은 태그 동시 요청 두 개 → 한 번만 완료
  - 틀린 키, 꺼진 스테이션
  - 환불 시 태그 복귀
  - anon·authenticated의 직접 쓰기 거부
- Edge Function: 테스트 스테이션으로 curl.
- 실제 하드웨어 테스트는 사용자가 한다. 와이파이 비밀번호와 키 입력도 사용자가 한다.
- 회귀: 기존 SQL 테스트, `npm run build`, `g1-ingest` 변경 없음 확인.

## 6. 빌더에게 맡기는 것

- 테이블·함수 이름 세부, 마이그레이션 파일 나누기
- 키 생성 방식 (예: 32바이트 랜덤 hex), 해시 비교 방법
- 중복 방지 시간(3초), 등록 모드 만료(10분) 미세 조정
- ERP 화면 배치와 문구 (기존 ERP 화면 톤을 따름)
- 펌웨어 핀 번호, 부저 패턴 세부

## 7. 적용 · 배포

- 마이그레이션 적용과 `rfid-ingest` 배포는 계획 승인 후 빌더가 Supabase MCP로 한다. ERP 때와 같이 적용 전 되돌리기 시험을 거친다. (작성자 결정)
- 프론트(Vercel) 배포는 사용자가 따로 요청할 때만 한다.
- 남아 있는 11/17 주문 4건 정리는 이 작업 범위가 아니다. 날짜 제한 덕분에 RFID 동작에는 영향이 없다.

## 8. 열린 질문

1. **테스트를 어디서 하나.** 실DB만 있고, 기존 `scripts/sqltest.sh`는 한 트랜잭션 안에서 돌리고 항상 되돌린다. "같은 태그 동시 요청 → 한 번만 완료"와 Edge Function curl 테스트는 커밋된 스테이션·주문이 있어야 한다. 실DB에 테스트 데이터를 쓰고 지워도 되는가? (사용자 답 대기)
