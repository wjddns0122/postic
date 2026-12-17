// 구글 Sheets API(v4) 요청 본문을 만든다. 순수 함수 (vitest로 테스트)
// 탭마다 1행은 상태 줄, 2행은 제목, 3행부터 데이터. POSTIC이 쓰는 탭은 이 두 개뿐이다
import type { Feed } from './inventory.ts'
import type { Sales } from './sales.ts'
import { COL, LEDGER_HEADER } from './ledger.ts'

const LEDGER_HEADER_ROW = LEDGER_HEADER

export const INVENTORY_TAB = '실시간 재고'
export const SALES_TAB = '판매 내역'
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

/** 판매 내역 탭: 통째로 다시 쓴다 (보기 전용) */
export function salesTabRequests(p: { sheetId: number; sales: Sales; now: Date; prev: number }): { requests: object[]; count: number } {
  const t = tabRows({
    status: salesStatus(p.sales, kstStamp(p.now)),
    now: p.now,
    warn: false,
    header: SALES_HEADER,
    prev: p.prev,
    data: p.sales.rows.map((r) => ({
      values: [r.ordered_at, r.pickup_code, r.product_id, r.product_name, r.size, r.amount, r.pay_method, r.state, r.staff, r.closed_at],
      money: [5],
    })),
  })
  const w = writeTab(p.sheetId, t)
  return { requests: [w.grow, w.write], count: t.count }
}

// ── 실시간 재고 탭 = 원장 (A~U 사장님 칸, U = 행거 / V~Y 시스템 칸). 데이터 행 r은 시트의 r+3행(0부터 r+2) ──

const DATA_START = 2
export const LEDGER_WIDTH = LEDGER_HEADER.length // 25 (A..Y)
const SYSTEM_FROM = COL.presence // W
const CODE_COL = COL.code // V
const SALE_STATES = ['판매중', '판매완료', '숨김', '보관']
const HANGERS = ['HG-01', 'HG-02', 'HG-03', 'HG-04']

const valueCell = (v: string | number | null | undefined): Cell =>
  v === null || v === undefined || v === '' ? {} : { userEnteredValue: typeof v === 'number' ? { numberValue: v } : { stringValue: v } }

export function statusLineRequest(p: { sheetId: number; text: string; now: Date; warn: boolean }): object {
  return {
    updateCells: {
      range: { sheetId: p.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 },
      rows: [{
        values: [{
          userEnteredValue: { formulaValue: staleFormula(p.text, p.now) },
          ...(p.warn ? { userEnteredFormat: { textFormat: { foregroundColor: WARN_TEXT } } } : {}),
        }],
      }],
      fields: 'userEnteredValue,userEnteredFormat.textFormat',
    },
  }
}

/** 원장 배치로 바꾸기: 옛 보호 지우기, 상태 줄·제목·모든 줄 쓰기, 날짜·금액 서식, 판매상태 드롭다운, 시스템 칸만 보호 */
export function ledgerLayoutRequests(p: {
  sheetId: number
  rows: (string | number)[][]
  statusLine: string
  now: Date
  prevRows: number
  oldProtectedIds: number[]
}): object[] {
  const { sheetId } = p
  const rows: { values: Cell[] }[] = [
    { values: [{ userEnteredValue: { formulaValue: staleFormula(p.statusLine, p.now) } }] },
    { values: LEDGER_HEADER_ROW.map((h) => cell(h, { textFormat: { bold: true } })) },
    ...p.rows.map((r) => ({ values: Array.from({ length: LEDGER_WIDTH }, (_, i) => valueCell(r[i])) })),
  ]
  while (rows.length < p.prevRows) rows.push({ values: Array.from({ length: LEDGER_WIDTH }, () => ({})) })
  const rowCount = Math.max(rows.length + 500, MIN_ROWS) // 붙여넣기할 자리를 넉넉히
  return [
    ...p.oldProtectedIds.map((id) => ({ deleteProtectedRange: { protectedRangeId: id } })),
    {
      updateSheetProperties: {
        properties: { sheetId, gridProperties: { rowCount, columnCount: 26, frozenRowCount: 2 } },
        fields: 'gridProperties.rowCount,gridProperties.columnCount,gridProperties.frozenRowCount',
      },
    },
    {
      updateCells: {
        range: { sheetId, startRowIndex: 0, endRowIndex: rows.length, startColumnIndex: 0, endColumnIndex: LEDGER_WIDTH },
        rows,
        fields: 'userEnteredValue,userEnteredFormat(backgroundColor,numberFormat,textFormat)',
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: DATA_START, endRowIndex: rowCount, startColumnIndex: 1, endColumnIndex: 2 },
        cell: { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'yyyy-mm-dd' } } },
        fields: 'userEnteredFormat.numberFormat',
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: DATA_START, endRowIndex: rowCount, startColumnIndex: 14, endColumnIndex: 16 },
        cell: { userEnteredFormat: { numberFormat: MONEY } },
        fields: 'userEnteredFormat.numberFormat',
      },
    },
    {
      setDataValidation: {
        range: { sheetId, startRowIndex: DATA_START, endRowIndex: rowCount, startColumnIndex: 16, endColumnIndex: 17 },
        rule: {
          condition: { type: 'ONE_OF_LIST', values: SALE_STATES.map((v) => ({ userEnteredValue: v })) },
          showCustomUi: true,
          strict: false, // 원장 붙여넣기의 비슷한 말(판매됨 등)도 받는다
        },
      },
    },
    {
      setDataValidation: {
        range: { sheetId, startRowIndex: DATA_START, endRowIndex: rowCount, startColumnIndex: COL.hanger, endColumnIndex: COL.hanger + 1 },
        rule: {
          condition: { type: 'ONE_OF_LIST', values: HANGERS.map((v) => ({ userEnteredValue: v })) },
          showCustomUi: true,
          strict: false, // '3', '행거 3'처럼 적어도 받는다 (동기화가 HG-03으로 맞춤)
        },
      },
    },
    {
      addProtectedRange: {
        protectedRange: {
          range: { sheetId, startColumnIndex: CODE_COL, endColumnIndex: LEDGER_WIDTH },
          description: 'EGONHAUS가 채우는 칸이에요',
          warningOnly: true,
        },
      },
    },
    {
      addProtectedRange: {
        protectedRange: { range: { sheetId, startRowIndex: 0, endRowIndex: 2 }, description: '제목 줄은 고치지 마세요', warningOnly: true },
      },
    },
  ]
}

/** V~X(매장·마지막 감지·알림)를 데이터 1행부터 한 번에. 알림이 있는 줄은 알림 칸을 옅은 빨강으로 */
export function ledgerSystemRequest(p: { sheetId: number; system: (string | number)[][] }): object {
  return {
    updateCells: {
      range: { sheetId: p.sheetId, startRowIndex: DATA_START, endRowIndex: DATA_START + p.system.length, startColumnIndex: SYSTEM_FROM, endColumnIndex: LEDGER_WIDTH },
      rows: p.system.map((r) => ({
        values: [0, 1, 2].map((i) => {
          const c = valueCell(r[i])
          if (i === 2 && r[2]) c.userEnteredFormat = { backgroundColor: ALERT_BG }
          return c
        }),
      })),
      fields: 'userEnteredValue,userEnteredFormat.backgroundColor',
    },
  }
}

/** 사장님 칸 하나씩 (판매로 바뀐 재고, 새 상품 코드 등). 서식은 건드리지 않는다 */
export function ledgerCellRequests(p: { sheetId: number; cells: { row: number; col: number; value: string | number | null }[] }): object[] {
  return p.cells.map((c) => ({
    updateCells: {
      range: { sheetId: p.sheetId, startRowIndex: DATA_START + c.row, endRowIndex: DATA_START + c.row + 1, startColumnIndex: c.col, endColumnIndex: c.col + 1 },
      rows: [{ values: [valueCell(c.value)] }],
      fields: 'userEnteredValue',
    },
  }))
}

/** 지운 줄 되살리기: 마지막 데이터 줄 다음에 붙인다 */
export function ledgerAppendRequest(p: { sheetId: number; startRow: number; rows: (string | number)[][] }): object {
  return {
    updateCells: {
      range: { sheetId: p.sheetId, startRowIndex: DATA_START + p.startRow, endRowIndex: DATA_START + p.startRow + p.rows.length, startColumnIndex: 0, endColumnIndex: LEDGER_WIDTH },
      rows: p.rows.map((r) => ({ values: Array.from({ length: LEDGER_WIDTH }, (_, i) => valueCell(r[i])) })),
      fields: 'userEnteredValue',
    },
  }
}

/** 보관된 상품의 줄 지우기. 아래 줄부터 지워야 위 줄 번호가 밀리지 않는다 */
export function ledgerDeleteRowsRequests(p: { sheetId: number; rows: number[] }): object[] {
  return [...p.rows].sort((a, b) => b - a).map((r) => ({
    deleteDimension: { range: { sheetId: p.sheetId, dimension: 'ROWS', startIndex: DATA_START + r, endIndex: DATA_START + r + 1 } },
  }))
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
