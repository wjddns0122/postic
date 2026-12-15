// 구글 Sheets API(v4) 요청 본문을 만든다. 순수 함수 (vitest로 테스트)
// 탭마다 1행은 상태 줄, 2행은 제목, 3행부터 데이터. POSTIC이 쓰는 탭은 이 두 개뿐이다
import type { Feed } from './inventory.ts'
import type { Sales } from './sales.ts'

export const INVENTORY_TAB = '실시간 재고'
export const SALES_TAB = '판매 내역'
export const INVENTORY_HEADER = ['No.', '상품코드', '상품명', '브랜드', '위치', '가격', '재고', '상태', '매장', '마지막 감지', '알림']
export const SALES_HEADER = ['주문 시각', '픽업 코드', '상품코드', '상품명', '사이즈', '금액', '결제수단', '상태', '처리 직원', '마감 시각']

const MIN_ROWS = 1000 // 새 탭의 기본 행 수
const ALERT_BG = { red: 0xfd / 255, green: 0xec / 255, blue: 0xea / 255 } // #FDECEA
const WARN_TEXT = { red: 0xb3 / 255, green: 0x26 / 255, blue: 0x1e / 255 } // #B3261E
const MONEY = { type: 'NUMBER', pattern: '#,##0' }
const FIELDS = 'userEnteredValue,userEnteredFormat(backgroundColor,numberFormat,textFormat)'

type Value = string | number
type Cell = {
  userEnteredValue?: { stringValue: string } | { numberValue: number } | { formulaValue: string }
  userEnteredFormat?: Record<string, unknown>
}

const pad = (n: number) => String(n).padStart(2, '0')

/** KST "M/D HH:mm:ss" */
export function kstStamp(now: Date): string {
  const w = new Date(now.getTime() + 9 * 60 * 60 * 1000)
  return `${w.getUTCMonth() + 1}/${w.getUTCDate()} ${pad(w.getUTCHours())}:${pad(w.getUTCMinutes())}:${pad(w.getUTCSeconds())}`
}

const STALE_DAYS = '5/1440' // 5분

/**
 * 상태 줄을 수식으로 쓴다. 동기화가 멈추면 POSTIC이 더 쓰지 못하므로, 시트가 스스로 NOW()로 확인해서
 * 마지막 갱신 뒤 5분이 지나면 맨 앞에 경고를 붙인다 (시트 시간대 Asia/Seoul, 1분마다 다시 계산)
 */
export function staleFormula(text: string, now: Date): string {
  const serial = (now.getTime() + 9 * 60 * 60 * 1000) / 86_400_000 + 25569 // KST 시각의 시트 날짜 값
  const quoted = `"${text.replace(/"/g, '""')}"`
  return `=IF(NOW()-${serial.toFixed(6)}>${STALE_DAYS},"⚠ 갱신이 멈췄어요 · ERP 설정에서 확인해 주세요 · ","")&${quoted}`
}

const won = (n: number) => `${n < 0 ? '-' : ''}₩${String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`

export function inventoryStatus(feed: Feed, stamp: string): string {
  const onSale = feed.rows.filter((r) => r.status === '판매중').length
  const inStore = feed.rows.filter((r) => r.presence === '●').length
  const alerts = feed.rows.filter((r) => r.alert).length
  return (
    `마지막 갱신 ${stamp} · ${feed.gateway.text} · 판매중 ${onSale}벌 · 매장 감지 ${inStore}벌` +
    (alerts ? ` · 확인 필요 ${alerts}건` : '')
  )
}

export function salesStatus(s: Sales, stamp: string): string {
  const { today, month } = s.summary
  return `마지막 갱신 ${stamp} · 오늘 순매출 ${won(today.net)} (${today.count}건) · 이번 달 순매출 ${won(month.net)} (${month.count}건)`
}

function cell(v: Value, format?: Record<string, unknown>): Cell {
  const c: Cell = { userEnteredValue: typeof v === 'number' ? { numberValue: v } : { stringValue: v } }
  if (format) c.userEnteredFormat = format
  return c
}

/** 상태 줄 + 제목 + 데이터, 그리고 지난번보다 짧아진 만큼 빈 행 */
function tabRows(p: {
  status: string
  now: Date
  warn: boolean
  header: string[]
  data: { values: Value[]; money: number[]; alert?: boolean }[]
  prev: number
}) {
  const width = p.header.length
  const rows: { values: Cell[] }[] = [
    {
      values: [
        {
          userEnteredValue: { formulaValue: staleFormula(p.status, p.now) },
          ...(p.warn ? { userEnteredFormat: { textFormat: { foregroundColor: WARN_TEXT } } } : {}),
        },
      ],
    },
    { values: p.header.map((h) => cell(h, { textFormat: { bold: true } })) },
    ...p.data.map((d) => ({
      values: d.values.map((v, i) => {
        const format: Record<string, unknown> = {}
        if (d.money.includes(i) && typeof v === 'number') format.numberFormat = MONEY
        if (d.alert) format.backgroundColor = ALERT_BG
        return cell(v, Object.keys(format).length ? format : undefined)
      }),
    })),
  ]
  const count = rows.length
  while (rows.length < p.prev) rows.push({ values: Array.from({ length: width }, () => ({})) })
  return { rows, count, width }
}

function writeTab(sheetId: number, t: ReturnType<typeof tabRows>) {
  return {
    grow: {
      updateSheetProperties: {
        properties: { sheetId, gridProperties: { rowCount: Math.max(t.rows.length, MIN_ROWS) } },
        fields: 'gridProperties.rowCount',
      },
    },
    write: {
      updateCells: {
        range: { sheetId, startRowIndex: 0, endRowIndex: t.rows.length, startColumnIndex: 0, endColumnIndex: t.width },
        rows: t.rows,
        fields: FIELDS,
      },
    },
  }
}

export function syncRequests(p: {
  ids: { inventory: number; sales: number }
  feed: Feed
  sales: Sales
  now: Date
  prev: { inventory: number; sales: number }
}): { requests: object[]; counts: { inventory: number; sales: number } } {
  const stamp = kstStamp(p.now)
  const alerts = p.feed.rows.some((r) => r.alert)

  const inventory = tabRows({
    status: inventoryStatus(p.feed, stamp),
    now: p.now,
    warn: !p.feed.gateway.alive || alerts,
    header: INVENTORY_HEADER,
    prev: p.prev.inventory,
    data: p.feed.rows.map((r, i) => ({
      values: [i + 1, r.id, r.name, r.brand ?? '', r.location, r.price, r.on_hand ?? '', r.status, r.presence, r.seen_text, r.alert],
      money: [5],
      alert: Boolean(r.alert),
    })),
  })
  const sales = tabRows({
    status: salesStatus(p.sales, stamp),
    now: p.now,
    warn: false,
    header: SALES_HEADER,
    prev: p.prev.sales,
    data: p.sales.rows.map((r) => ({
      values: [r.ordered_at, r.pickup_code, r.product_id, r.product_name, r.size, r.amount, r.pay_method, r.state, r.staff, r.closed_at],
      money: [5],
    })),
  })

  const inv = writeTab(p.ids.inventory, inventory)
  const sal = writeTab(p.ids.sales, sales)
  return {
    requests: [inv.grow, sal.grow, inv.write, sal.write],
    counts: { inventory: inventory.count, sales: sales.count },
  }
}

export function newSpreadsheetBody(title: string): object {
  const tab = (t: string) => ({ properties: { title: t, gridProperties: { frozenRowCount: 2 } } })
  return {
    properties: { title, locale: 'ko_KR', timeZone: 'Asia/Seoul', autoRecalc: 'MINUTE' },
    sheets: [tab(INVENTORY_TAB), tab(SALES_TAB)],
  }
}

/** 두 탭에 "경고만" 보호: 고치려 하면 EGONHAUS가 덮어쓴다는 경고가 뜬다 */
export function setupRequests(ids: { inventory: number; sales: number }): object[] {
  return [ids.inventory, ids.sales].map((sheetId) => ({
    addProtectedRange: {
      protectedRange: { range: { sheetId }, description: 'EGONHAUS가 30초마다 덮어써요', warningOnly: true },
    },
  }))
}

export function addTabRequest(title: string): object {
  return { addSheet: { properties: { title, gridProperties: { frozenRowCount: 2 } } } }
}
