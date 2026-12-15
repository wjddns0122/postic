# 에곤 실증: Shopify 상품·재고 연동 + 행거 BLE 설계

상태: **폐기 (2026-12-11).** Shopify를 쓰지 않기로 해서 `2026-12-11-egon-pilot-design.md`로 대체됨.

## 1. 왜 하나

12월 11일(금)부터 빈티지샵 에곤에서 POSTIC 실증을 시작한다(사업계획서 1R, 1개월차: 상품·태그 매핑, 데이터 설정).
에곤은 Shopify 스토어 **EGONHAUS**(Basic 플랜, KRW, 위치 1곳)로 상품을 관리하고 온라인 판매를 열 예정이며, 나중에 자사몰을 낼 계획이다.

POSTIC이 할 일은 두 가지다.
- 매장 안에서: 행거에 붙은 BLE 태그로 손님 폰에 "앞에 걸린 옷"을 보여주고, 앱에서 바로 사게 한다.
- 재고: 한 벌이 Shopify 온라인, POSTIC 매장, 다른 채널(후르츠패밀리, 번개장터, 인스타그램)에서 두 번 팔리지 않게 한다.

빈티지는 한 벌이 곧 재고 1이다. 두 번 팔리면 환불과 사과로 끝나서 실증 신뢰를 잃는다. 이 설계의 핵심은 그걸 막는 것이다.

지향점은 **논스톱 매장**이다. 계산대가 없다. 손님은 들어와서 행거 앞에서 폰으로 옷을 보고, 앱에서 결제하고, 바로 받아 간다. 상품 등록, 재고, 주문, 출고는 POSTIC ERP 하나에서 처리한다. 상품 등록은 Shopify처럼 CSV를 올리면 바로 반영돼야 한다.

## 2. 사용자가 정한 것

| 결정 | 내용 |
|---|---|
| 상품·재고 원본 | **Shopify(EGONHAUS)**. POSTIC은 Shopify를 따라간다. |
| 태그 단위 | **행거마다 태그 1개**. 옷마다 태그는 나중(사업계획서 Q4). |
| 연결 순서 | **1단계 CSV**(12/11 실증 시작용) → **2단계 Shopify API 자동 동기화**(온라인 판매 열기 전). |
| 계산대 | **없다.** 매장 판매는 전부 POSTIC 앱 주문이다. |
| 매장 결제 | **POSTIC 앱 안에서** 받는다. 지금은 계좌이체 + ERP 입금 확인, 토스페이먼츠 심사 통과 뒤 토스 결제위젯으로 바꾼다. Shopify 결제창은 매장에서 쓰지 않는다(온라인 스토어 손님만). |
| CSV 가져오기 | Shopify처럼 **언제든 올리고 바로 반영**되는 핵심 기능. 한 번 쓰고 마는 데이터 이전이 아니다. |

## 3. 목표, 비목표, 반목표

**목표**
- 1단계 (12/10까지): ERP에서 Shopify 상품 CSV를 올리면 POSTIC 상품·SKU·재고가 Shopify와 같아지고, 열려 있는 손님 화면에도 몇 초 안에 반영된다. 상품에 행거 위치를 붙인다. 행거 태그 하나가 잡히면 그 행거의 판매 가능 상품이 모두 "앞에 있음"이 된다. 손님은 앱에서 주문하고 계좌이체로 결제하며, 직원이 ERP에서 입금을 확인하고 옷을 건넨다(6.9절). 매장 판매는 POSTIC 재고에서 바로 빠지고, Shopify에 반영해야 할 판매가 ERP 목록에 쌓인다(직원이 Shopify에서 고치고 "반영함" 처리).
- 2단계: Shopify에서 상품·재고가 바뀌면 POSTIC이 몇 초 안에 따라간다(웹훅). POSTIC에서 팔리거나 취소·환불되면 Shopify 재고가 자동으로 조정된다. 두 곳에서 동시에 팔린 경우를 잡아서 ERP에 알린다.

**비목표**
- 옷마다 BLE 태그, RFID 픽업 확인(별도 초안 `2026-11-23-rfid-station-design.md`).
- POSTIC 판매를 Shopify **주문**으로 만드는 것. Shopify에는 재고만 조정한다(6.4절).
- 토스 결제위젯 연동(심사 통과 뒤 별도 설계). 매장에서 Shopify 결제창 쓰기.
- 온라인 주문의 택배 출고(물류) 화면. 논스톱 구조의 다음 단계로 따로 설계한다.
- 여러 매장·여러 Shopify 스토어, 구글 시트 연동, 자사몰.
- Shopify 형식이 아닌 CSV의 열 짝짓기 화면. 지금은 POSTIC 템플릿(Shopify 형식 + 보관위치 열)으로 맞춰 올리게 한다.
- POSTIC에서 상품 이름·가격·사진·설명 편집을 Shopify로 보내는 것.

**반목표 (기술적으로 돌아가도 이러면 실패)**
- 자동 동기화가 켜진 뒤에도 한 벌이 두 채널에서 팔린다.
- POSTIC이 Shopify의 상품 정보(이름, 가격, 설명, 메타필드)를 덮어쓴다.
- CSV를 다시 올렸더니 이미 매장에서 팔린 옷이 재고 1로 되살아난다.
- 실증 중 손님 화면이나 기존 데모 상품이 멈춘다.
- Shopify 키가 공개 레포에 들어간다.

## 4. 제약

- 레포 `wjddns0122/postic`은 **공개**다. Shopify Client secret, 토큰, 웹훅 비밀은 Supabase 시크릿에만 둔다.
- 운영 중인 서비스다. 마이그레이션은 추가형으로만(컬럼 추가, 새 테이블). 기존 데모 상품(상품별 태그)은 그대로 동작해야 한다.
- Supabase 무료 플랜. 손님 화면은 지금처럼 폴링(태그 2초, 주문 6초) + Broadcast 구조를 유지한다.
- Shopify: 관리자 화면에서 만드는 커스텀 앱은 더 이상 새로 만들 수 없다. **Dev Dashboard 앱 + client credentials grant**를 쓴다. 토큰은 24시간마다 다시 받아야 하고, 앱과 스토어가 **같은 Shopify 조직**에 있어야 한다(아니면 `shop_not_permitted`).
- Shopify Admin API 2026-10. 재고 변경 mutation은 `@idempotent(key: ...)`를 붙인다(2026-04부터 일부 필수).
- 비콘은 FSC-BP106 3개뿐이다. 에곤 행거 묶음은 5곳이다(7절).
- 기존 `g1-ingest`의 `INGEST_KEY` 기본값 `"postic"`이 공개 레포에 있다. 실증 전에 시크릿을 설정한다.

## 5. 접근 방식

| | 방식 | 장점 | 단점 |
|---|---|---|---|
| A | CSV만 | 1~2일. 실증 시작에 충분 | 매장 판매마다 직원이 Shopify를 손으로 고쳐야 함. 온라인을 열면 놓칠 때마다 이중 판매 |
| **B (선택)** | CSV로 시작, 온라인 열기 전 API 연결 | 원본이 Shopify 하나. 자사몰도 Shopify 위(헤드리스)라면 끝까지 같은 구조 | API 연결에 3~5일 더 |
| C | POSTIC이 원본, Shopify로 밀어 넣음 | 자사몰이 Shopify를 떠날 때 유리 | 지금 상세정보를 Shopify에서 관리 중. 일이 가장 많음 |

B를 고른 이유: 에곤은 이미 Shopify에 44건을 올렸고 상세정보(메타필드 `egon.*`)도 Shopify에 있다. 지금 온라인에서 살 수 있는 상품은 0건이라(재고 있는 28건이 전부 DRAFT) 실증 첫 주는 CSV만으로 안전하다. 위험은 DRAFT를 ACTIVE로 여는 순간부터 생기므로, 그 전에 2단계를 붙인다.

## 6. 설계

### 6.1 데이터 모델 (추가형 마이그레이션)

**행거와 태그**
- 새 테이블 `hangers`: `id text pk`(예: `HG-A`), `name text`(예: "행거 A"), `major int`, `minor int`, `mac text unique`, `sort int`, `active bool`, `unique(major, minor)`, `check (mac is null or (major is not null and minor is not null))`.
- `products.hanger`가 `hangers.id`를 가리킨다(기존 텍스트 컬럼 그대로, 외래키는 걸지 않는다: 기존 데모 값 `HG-01` 등이 있음). `products.zone`은 행거 안의 자리(예: `A-1`).
- 상품이 "앞에 있음"인지: 상품에 자기 태그(`major/minor`)가 있으면 지금처럼 그 태그로, 없으면 **자기 행거의 태그**로 판단한다. 기존 데모 상품은 바뀌지 않는다.
- `g1-ingest`의 MAC 매핑은 `products.mac`과 `hangers.mac`을 합쳐서 읽는다. `tag_presence` 구조는 그대로.

**Shopify 연결**
- `products`: `shopify_handle text unique`, `shopify_product_gid text unique`(2단계), `shopify_status text`(ACTIVE/DRAFT/ARCHIVED, 표시용), `shopify_synced_at timestamptz`.
- `skus`: `shopify_sku text unique`(예: `EGON-001`), `shopify_inventory_item_gid text unique`(2단계).
- 1단계 연결 키는 **handle + SKU**(Shopify CSV에는 ID가 없다). 2단계에서 API로 GID를 채우고 그 뒤로는 GID가 키다(handle은 바뀔 수 있다).
- 새 상품 ID는 `SP-` + 순번 같은 짧은 값(빌더 재량). SKU ID는 기존 규칙 `<상품ID>/<사이즈>`.

**Shopify로 보낼 재고 변경 (outbox)**
- 새 테이블 `shopify_outbox`: `id`, `sku_id`, `delta int`, `reason`, `order_id`, `movement_id unique`, `status`(`pending` / `done` / `conflict` / `failed` / `skipped`), `idempotency_key uuid`, `attempts`, `last_error`, `created_at`, `done_at`, `done_by`.
- `inventory_movements`에 행이 생기면, 그 SKU가 Shopify와 연결돼 있고 변경의 출처가 Shopify가 아닐 때(가져오기·웹훅이 만든 이동은 제외) outbox 행을 만든다. 대상: `sale`, `return`, `receive`, `adjust`, `loss`.
- 출처 구분은 `inventory_movements`에 `source text`(`postic` / `shopify_import` / `shopify_webhook` / `shopify_manual`)를 추가해서 한다. outbox는 `postic`에서만 생긴다.
- **Shopify와 연결된 SKU는 ERP에서 입고·조정·손실을 막는다**(원본은 Shopify). 재고를 늘리거나 줄일 일은 Shopify에서 한다. 예외는 6.7절의 "다른 채널에서 팔림" 한 가지뿐이다. 연결 안 된 SKU(기존 데모 상품 등)는 지금처럼 고칠 수 있다. (빌더 점검 후 정함)

### 6.2 판매 가능 규칙 (빈티지)

- POSTIC 손님 화면에 보이는 조건: POSTIC `status = 'active'` + 재고 > 0 + 행거가 정해져 있음.
- Shopify의 DRAFT는 "온라인 미공개"일 뿐 매장 판매와 무관하다. 에곤의 재고 있는 28건이 지금 모두 DRAFT이므로, **Shopify 상태를 POSTIC 판매 여부에 쓰지 않는다.** 예외: Shopify ARCHIVED는 POSTIC에서도 `archived`.
- 가져올 때 새 상품은 가격 > 0, 재고 > 0이면 `active`, 아니면 `hidden`.
- 재고가 0이 되면 행거 화면에서 빠진다(상품 페이지 직접 링크는 "판매 완료"로 표시).

### 6.3 1단계: Shopify CSV 가져오기

**화면 (ERP 상품, 매니저 이상)**
1. "Shopify CSV 가져오기"에서 파일을 고른다.
2. 브라우저에서 파싱하고 미리보기를 보여준다: 새 상품 N / 바뀜 N(무엇이 바뀌는지) / 그대로 N / 건너뜀 N(이유).
3. "적용"을 누르면 서버 함수 하나가 한 트랜잭션으로 반영한다. 같은 파일을 두 번 올려도 결과가 같다.

**"바로 반영" 요건 (Shopify 가져오기와 같은 수준)**
- 언제든 몇 번이든 다시 올릴 수 있다. 상품이 바뀔 때마다 쓰는 일상 기능이다.
- "템플릿 내려받기": Shopify 새 형식 머리글에 POSTIC 전용 `보관위치` 열을 붙인 CSV. 에곤 대장처럼 다른 형식을 쓰는 매장은 이 템플릿으로 옮겨 올린다.
- 오류는 줄 번호와 이유로 보여주고, 오류 줄만 빼고 나머지를 적용할 수 있다.
- 적용 후 **열려 있는 손님 화면에 몇 초 안에** 새 상품·가격·재고가 보인다. 지금 손님 앱은 상품을 처음 열 때와 화면이 다시 켜질 때만 읽는다(`src/live.tsx`). `settings`에 `catalog_version`을 두고 가져오기·상품 저장·웹훅이 올리면, 손님 앱이 이미 6초마다 읽는 설정에서 바뀐 걸 보고 상품을 다시 읽는다.

**지원 형식**
- Shopify 새 내보내기 형식(`product_template.csv`와 같은 머리글: `Title`, `URL handle`, `Vendor`, `Type`, `Status`, `SKU`, `Option1 value`, `Price`, `Inventory quantity`, `Product image URL` …).
- 예전 형식(`Handle`, `Title`, `Variant SKU`, `Option1 Value`, `Variant Price`, `Variant Inventory Qty`, `Image Src` …).
- 머리글로 형식을 알아낸다. 한 상품이 여러 줄이면(사이즈별 줄, 이미지 줄) `URL handle`/`Handle`이 같은 줄을 묶는다. `Title`이 빈 줄은 앞 상품의 줄이다.
- 메타필드 열은 `이름 (product.metafields.namespace.key)` 형태로 붙는다. `product.metafields.egon.location` 열이 있으면 6.5절 규칙으로 행거 위치에 쓴다.

**필드 대응**

| Shopify | POSTIC |
|---|---|
| Title | `products.name` |
| URL handle | `products.shopify_handle` |
| Vendor | `products.brand` |
| Type | `products.category` |
| Status | `products.shopify_status` (+ 6.2절 규칙) |
| Product image URL (첫 이미지) | `products.image_url` (Shopify CDN 주소 그대로) |
| Price (사이즈별, 상품 가격은 가장 낮은 값) | `products.price` |
| SKU | `skus.shopify_sku` |
| Option1 value (옵션 이름이 Size일 때) | `skus.size`. 옵션이 없거나 `Default Title`이면 `FREE` |
| Inventory quantity | `stock.on_hand` (`inventory_movements`로 맞춤, `source = shopify_import`) |

**건너뜀 / 경고**
- SKU가 없는 사이즈 줄, 가격 0 → 건너뛰고 이유 표시(에곤 No.33~44 등).
- 같은 SKU가 두 상품에 있음 → 둘 다 건너뛰고 표시.
- **판매 보호:** 그 SKU에 아직 Shopify에 반영되지 않은 매장 판매(outbox `pending`)가 있으면, CSV의 재고가 POSTIC보다 많아도 **올리지 않는다.** 미리보기에 "매장에서 팔렸는데 Shopify에 아직 반영 안 됨"으로 보여준다. (반목표: 팔린 옷이 되살아나는 것)
- CSV에 없는 기존 Shopify 연결 상품은 건드리지 않는다(삭제·숨김 안 함). 미리보기에 "파일에 없음"으로만 보여준다.
- POSTIC이 직접 관리하는 값(POSTIC status, 정렬)은 이미 있는 상품이면 덮어쓰지 않는다. 행거·자리는 위치 열에 값이 있을 때만 바꾸고(미리보기에 "위치 바뀜"), 비어 있으면 그대로 둔다(6.5절).

### 6.4 매장 판매 → Shopify

- 기존 흐름 그대로: 앱 구매 주문 생성 시 `sale` 이동(-1), 취소·환불 시 되돌림.
- 그 이동마다 outbox 행이 생긴다(6.1절).
- **1단계 (수동):** ERP에 "Shopify 반영 대기" 목록. 상품명, 사이즈, 변경(-1/+1), 주문, 시각. 직원이 Shopify 관리자에서 재고를 고치고 "반영함"을 누르면 `done`. 이 목록이 비어 있지 않으면 ERP 오늘 화면에 개수를 띄운다.
- **2단계 (자동):** outbox `pending`을 서버가 처리한다(6.6절). 목록은 실패·충돌만 보여주는 곳으로 남는다.
- Shopify에는 **재고 조정만** 보낸다(`inventoryAdjustQuantities`, `name: "available"`, `referenceDocumentUri: postic://order/<id>`). Shopify 주문을 만들지 않는 이유: 가짜 결제 기록이 생기지 않고, 주문 웹훅이 되돌아와 다시 처리되는 고리가 없다. 매장 매출은 POSTIC ERP 분석 화면이 원본이다.

### 6.5 행거 배치

- 행거 위치는 POSTIC이 관리한다(물리적인 매장 정보라서). ERP 상품 편집의 행거·자리 칸으로 바꾼다(`erp_product_save`가 이미 `hanger`, `zone`을 받음).
- CSV에 위치 열(POSTIC 템플릿의 `보관위치`, 또는 Shopify 메타필드 열 `product.metafields.egon.location`)이 있고 값이 있으면 그 값으로 정한다. 비어 있으면 기존 값을 둔다. `"행거 A-1"` → `hanger = HG-A`, `zone = A-1`. `"선반 B-2"` → `SH-B`, `"슈즈랙 C-1"` → `SR-C`. 접두어 대응표는 `hangers.name`으로 맞추고, 모르는 접두어는 오류 줄로 보여준다.
- ERP 태그 화면에 "행거 태그" 칸: 행거마다 비콘 MAC을 연결한다(매니저). 기존 상품별 태그 연결은 그대로 둔다.

### 6.6 2단계: Shopify API 연결

**준비 (사람 일)**
- EGONHAUS가 속한 조직의 Dev Dashboard에서 앱을 만들고 스토어에 설치한다. 스코프: `read_products`, `read_inventory`, `write_inventory`, `read_locations`.
- Client ID, Client secret, 스토어 서브도메인을 Supabase 시크릿 `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`, `SHOPIFY_SHOP`으로 넣는다. 레포에는 넣지 않는다.

**Edge Function `shopify-sync`**
- 토큰: client credentials로 받아 서버 전용 테이블(`private` 스키마)에 만료 시각과 함께 두고, 만료 1시간 전부터 새로 받는다.
- **웹훅 받기** (`POST /webhook`): `X-Shopify-Hmac-Sha256`를 원문 바이트와 Client secret으로 검증(상수 시간 비교). `X-Shopify-Webhook-Id`로 중복을 거른다(`shopify_webhook_log`, unique). 200을 바로 돌려준다.
  - `products/create`, `products/update`: 6.3절 필드 대응표와 같은 규칙으로 반영. POSTIC 관리 값은 건드리지 않는다.
  - `products/delete`: POSTIC 상품을 `archived`.
  - `inventory_levels/update` (`inventory_item_id`, `location_id`, `available`): POSTIC 재고를 **Shopify 값 + 아직 안 보낸 POSTIC 변경 합**으로 맞춘다. 즉 `목표 = available + sum(pending outbox delta)`. POSTIC이 보낸 조정이 되돌아오면 차이가 0이라 아무 일도 없다. 웹훅이 POSTIC 판매보다 늦게 와도 팔린 옷이 되살아나지 않는다.
- **outbox 보내기**: outbox 행이 생기면 바로 한 번 시도하고, 실패한 건 1분마다 다시 시도한다(최대 횟수 후 `failed`). 각 요청에 `@idempotent(key: outbox.idempotency_key)`.
  - 조정 결과 Shopify `available`이 0 아래로 내려가면 그 옷은 온라인에서도 팔린 것이다 → `conflict`로 표시하고 ERP 오늘 화면에 빨간 알림("온라인에서도 팔렸어요: 손님 연락 필요"). 그리고 Shopify 재고를 0으로 되돌리는 조정을 한 번 더 보낸다(온라인에 음수 재고를 남기지 않음). 이 조정이 웹훅으로 돌아와도 POSTIC 재고는 이미 0이라 바뀌는 게 없다. (빌더 점검 후 정함)
- **전체 맞추기**: ERP "Shopify에서 다시 불러오기" 버튼과 매일 새벽 1회. GraphQL로 상품·변형·재고(위치 1곳)를 읽어 6.3절과 같은 규칙으로 맞추고, 차이 목록을 남긴다. CSV 가져오기는 비상용으로 남긴다.
- 웹훅 등록은 `webhookSubscriptionCreate`로 이 함수 주소에. 등록·재등록 스크립트를 함께 둔다.

### 6.7 다른 채널(후르츠패밀리, 번개장터, 인스타그램) 판매

- 직원이 **Shopify에서 재고를 0으로** 바꾸는 것 하나로 통일한다.
- 1단계: 다음 CSV 가져오기 때 POSTIC에 반영. 2단계: 웹훅으로 몇 초 안에 반영.
- 그 사이 매장 앱에서 팔릴 수 있는 틈이 있다. 1단계 동안은 Shopify를 0으로 바꾼 뒤 ERP 상품 화면의 **"다른 채널에서 팔림"**을 누른다. POSTIC 재고만 0이 되고(`source = shopify_manual`) Shopify로는 아무것도 보내지 않는다. 2단계에서는 웹훅이 같은 일을 하므로 이 버튼은 숨긴다.

### 6.8 화면 변경 요약

- 손님: 홈의 "인식 행거"와 행거 화면을 `hangers` 기준으로 묶는다. 재고 0인 상품은 행거 목록에서 뺀다. 그 외 화면 구조는 그대로.
- ERP 상품: "Shopify CSV 가져오기", Shopify 연결 표시(handle, 상태), 행거·자리.
- ERP 태그: 행거 태그 칸.
- ERP 오늘: 입금 대기 주문, Shopify 반영 대기 개수(1단계), 충돌 알림(2단계).
- 손님 주문 화면: 입금 안내(계좌, 금액, 입금자명, 남은 시간)와 "입금 대기 → 결제 완료 → 픽업" 상태.
- ERP 설정: 입금 계좌(은행, 번호, 예금주), 입금 대기 시간.
- 새 화면 디자인은 `DESIGN.md` 규칙을 따른다.

### 6.9 매장 결제 (계좌이체, 토스 전까지)

계산대가 없으므로 매장 판매는 전부 앱 주문이고, 결제도 앱 안에서 받는다. 지금 앱의 결제는 시연용 가상 결제다(`src/pages/Product.tsx`).

**흐름**
1. 손님이 행거 앞에서 옷을 고르고 "구매"를 누른다. 주문이 생기고 그 순간 재고가 잡힌다(기존 `sale` 이동). 그사이 다른 손님, 온라인, 다른 채널에서 못 판다.
2. 손님 화면에 입금 안내: 에곤 계좌(은행, 번호, 예금주), 금액, **입금자명 = 픽업 코드**, 남은 시간. 은행 앱으로 넘어가 송금한다.
3. 직원이 ERP "입금 대기"에서 은행 입금 내역과 금액·입금자명을 맞춰 보고 **"입금 확인"**을 누른다. 손님 화면이 바로 "결제 완료"로 바뀐다(기존 `device:<기기>` Broadcast).
4. 손님이 들고 있는 옷과 픽업 코드를 직원이 확인하고 건넨다 → 기존 "수령 완료".
5. 정해진 시간(기본 15분, 설정에서 변경) 안에 입금 확인이 안 되면 주문은 자동 취소되고 재고가 돌아온다(기존 취소 경로).

**데이터**
- `orders`에 `payment_status text`(`unpaid` / `paid` / `expired`)와 `paid_at`, `paid_by`를 추가한다. 기존 주문과 다른 결제 방식은 `paid`로 둔다. 손님 화면이 쓰는 `status`(preparing/ready/done)는 바꾸지 않는다.
- 입금 계좌와 대기 시간은 `settings`에 둔다(매장 정보라 레포에 넣지 않는다). 계좌는 손님 자기 주문 화면에서만 보인다.
- "입금 확인"은 직원 권한 이상, `audit_log`에 남긴다.
- 미입금 주문이 재고를 붙잡는 악용을 막기 위해 기기당 동시 미입금 주문은 1건으로 제한한다(기존 기기 토큰 사용).

**Shopify 반영과의 관계**
- 재고는 주문 순간 잡히므로 outbox도 주문 순간 생긴다. 2단계에서는 바로 Shopify에 -1이 나가 온라인에서도 잡힌다. 만료되면 +1이 나간다.
- 1단계 "Shopify 반영 대기" 목록은 입금 확인된 판매만 보여준다. 만료로 서로 상쇄된 -1/+1 쌍은 `skipped`로 닫는다.

**토스로 바꿀 때 (나중)**: 2번의 입금 안내 화면을 토스 결제위젯으로 바꾸고, 결제 승인 결과로 `payment_status = paid`를 서버가 정한다. 3번의 직원 확인이 사라진다. 나머지 흐름과 데이터는 그대로다.

## 7. 실증 전 준비 (사람 일, 12/10까지)

- **Shopify 중복 정리**: ACTIVE 6건이 DRAFT 대장 상품과 같은 옷이다. 상세정보는 ACTIVE 쪽, 재고·SKU는 DRAFT 쪽에 있다. 하나로 합친다.
  - 거의 확실: 앤더슨벨 블루패치 맨투맨(`EGON-VTG-01` / `EGON-001`), 챔피언 보스턴백(`EGON-VTG-02` / `EGON-002`), 페라가모 구두(`EGON-VTG-03` / `EGON-003`), 타미힐피거 체크 셔츠(`TH-CHECK-SHIRT-XL` / `EGON-011`).
  - 확인 필요: ETCE 데미지 자켓(`ETC-CORD-DMG-JKT-M` 130,000원 M / `EGON-012` 150,000원 L), 칼하트 반바지(`EGON-VTG-05` 네이비 / `EGON-005` 베이지).
- **가격 0인 상품**: `EGON-011`, `EGON-033`~`044` (13건). 가격을 넣거나 실증에서 뺀다.
- **행거 위치**: 대장의 보관위치 30건을 SKU(`EGON-` + No.)로 맞춰 첫 가져오기 전에 넣는다(Shopify 메타필드 `egon.location`을 정의하고 채우거나, 가져온 뒤 ERP에서 입력).
- **비콘**: 행거 묶음 5곳(행거 A·B·C, 선반 B, 슈즈랙 C)에 3개뿐이다. 2개를 더 사거나 첫 주는 행거 3곳만 한다.
- **입금 계좌**: 에곤 명의 계좌(은행, 번호, 예금주)를 ERP 설정에 입력. 직원이 입금 내역을 바로 볼 수 있는 방법(은행 앱 알림 등) 정하기.
- **INGEST_KEY 시크릿 설정**, G1 게이트웨이 설치 위치 확인.
- **데모 상품 정리**: 비콘 3개는 지금 데모 상품 3벌(`A7-32F1`, `B2-19C7`, `C4-77A0`)의 `products.mac`에 연결돼 있다. 비콘을 에곤 행거로 옮길 때 이 3벌은 `hidden`으로 바꾸고 MAC 연결을 푼 다음 `hangers.mac`에 연결한다. 같은 MAC이 두 테이블에 동시에 있으면 안 된다(마이그레이션에서 막는다). 데모 데이터는 지우지 않는다. (빌더 점검 후 정함)
- **시뮬레이터 키**: `src/lib.ts`가 `VITE_INGEST_KEY`를 공개 번들에 넣는다(`/admin` 시뮬레이터용). 실증 배포 빌드에서는 이 값을 넣지 않고 시뮬레이터는 개발 환경에서만 쓴다. 실물 비콘이 있으므로 매장에서는 필요 없다. (빌더 점검 후 정함)

## 8. 테스트

- SQL: 가져오기 함수(새 상품, 바뀜, 같은 파일 두 번, 판매 보호, 파일에 없는 상품 보존, POSTIC 관리 값 보존), outbox 생성(출처별), 웹훅 재고 반영(목표 = available + pending 합, 되돌아온 조정 무시).
- 단위(vitest): CSV 두 형식 파싱과 여러 줄 묶기(`product_template.csv`를 고정 입력으로), 위치 문자열 → 행거·자리 변환, 행거 태그로 "앞에 있음" 판단, HMAC 검증.
- SQL: 매장 결제(미입금 주문 생성 시 재고 잡힘, 입금 확인, 시간 초과 시 자동 취소와 재고 복구, 기기당 미입금 1건 제한, 상쇄된 outbox 쌍 `skipped`), `catalog_version` 증가(가져오기·상품 저장).
- 실제 Shopify 쓰기 테스트 위치는 10절 질문 1에 따른다.
- 실기기: 행거 태그 1개로 그 행거 상품 전부가 뜨는지(사용자가 매장에서 확인).

## 9. 빌더에게 맡기는 것

- CSV 파서 라이브러리, 새 상품 ID 형식, 미리보기 화면 세부.
- outbox 즉시 시도 방식(트리거 + `pg_net`, 또는 함수 호출), 재시도 간격과 최대 횟수.
- 행거 ID 명명(위 `HG-A` 등은 예시).

## 10. 열린 질문 (사용자 답 필요)

1. **2단계의 실제 Shopify 쓰기 테스트를 어디서 하나?** EGONHAUS 실재고에 테스트 상품을 만들어 할지, 같은 조직에 개발 스토어를 따로 만들어 할지. client credentials 방식이라 어느 쪽이든 앱과 같은 조직이어야 한다.

## 11. 빌더 점검에서 나와 정한 것

- Shopify와 연결된 SKU는 ERP에서 재고를 못 고친다. 예외는 "다른 채널에서 팔림"(POSTIC만 0, Shopify로 안 보냄). (6.1절, 6.7절)
- 동시 판매 충돌 때 Shopify 재고를 0으로 되돌린다. (6.6절)
- 비콘을 옮길 때 데모 상품 3벌은 숨기고 MAC 연결을 푼다. 같은 MAC이 두 테이블에 있으면 막는다. (7절)
- 실증 배포 빌드에서는 시뮬레이터 키를 빼고, 시뮬레이터는 개발 환경에서만 쓴다. (7절)
