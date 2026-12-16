# EGON HAUS 웹사이트 (운영용)

빈티지 매장 행거의 옷을 실시간으로 보여주는 정적 웹사이트입니다. 빌드 과정 없이 `index.html` 하나와 `images`, `fonts` 폴더로 동작합니다.

## 배포 (Vercel)

1. 이 폴더를 GitHub 저장소에 올립니다.
2. Vercel에서 **Add New → Project**로 그 저장소를 가져옵니다.
3. Framework는 **Other**, Build Command와 Output Directory는 비워 두고 Deploy를 누릅니다.

## 데이터 연결

`index.html` 안의 `CONFIG`에서 설정합니다.

| 항목 | 설명 |
|---|---|
| `supabaseUrl`, `supabaseKey` | 지금은 기존 사이트와 같은 Supabase(postic-prototype)를 씁니다. 다른 Supabase로 옮길 때는 이 두 줄만 바꾸면 됩니다. 새 프로젝트에는 같은 테이블(products, tag_presence, settings, orders)과 함수(place_order, track_event)가 있어야 합니다. |
| `assetBase` | DB의 `image_url`이 `/products/...`처럼 상대 주소일 때 앞에 붙는 주소입니다. |
| `staffDashboard` | '직원용 상품 관리'에서 여는 기존 직원용 대시보드 주소입니다. |

사이트가 쓰는 데이터는 다음과 같습니다.

- **상품:** `products` 중 `status = 'active'`인 것. 행거(`hanger`)와 순서(`sort`)대로 걸립니다.
- **BLE 인식:** `tag_presence`를 2초마다 읽습니다. 상품의 major/minor와 같은 태그가 최근 `settings.online_seconds`초 안에 `settings.rssi_threshold` 이상의 신호로 잡히면 '인식됨'으로 표시됩니다. 게이트웨이가 `tag_presence`에 쓰고 있으면 따로 코딩할 필요가 없습니다.
- **피팅 · 구매:** `place_order` 함수로 주문을 만들고, 픽업 번호(`pickup_code`)와 준비 상태를 4초마다 확인합니다. 피팅 대기 순번은 최근 2시간 안의 '준비 중' 피팅 요청 수로 셉니다.
- **사이즈:** `products.sizes`의 키(S, M / 95, 100 / 30 / FREE)를 보고 단위를 자동으로 정합니다. 수량이 1 이상인 사이즈가 검은 칸으로 표시됩니다. 빈티지는 사이즈를 하나만 넣으면 됩니다.

매장 데이터를 불러오지 못하면 코드 안의 예시 상품으로 화면을 보여줍니다.

## 직접 BLE 코드를 붙일 때

브라우저에서 아래 함수를 부르면 화면이 바로 바뀝니다.

```js
EGON.setDetected('A7-32F1', true)
EGON.setDetectedMany({ 'A7-32F1': true, 'C4-77A0': false })
EGON.setHangerDetected('HG-01', ['A7-32F1'])
EGON.setScanning(true)
EGON.onChange(list => console.log(list))
```

## 행거용 사진

배경을 지운 사진일수록 행거에 자연스럽게 걸려 보입니다. `images` 폴더에 `태그ID.webp`처럼 넣고 `CUTOUTS`에 한 줄 추가하면 DB 사진 대신 그 사진을 씁니다. 없으면 DB의 `image_url` 사진을 그대로 씁니다.
