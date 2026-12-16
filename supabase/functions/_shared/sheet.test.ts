import { describe, expect, it } from 'vitest'
import type { Feed, FeedRow } from './inventory.ts'
import type { Sales, SaleRow } from './sales.ts'
import {
  addTabRequest,
  INVENTORY_TAB,
  inventoryStatus,
  kstStamp,
  newSpreadsheetBody,
  SALES_HEADER,
  SALES_TAB,
  salesStatus,
  setupRequests,
  salesTabRequests,
  staleFormula,
} from './sheet.ts'

const NOW = new Date('2026-12-15T10:00:00Z') // KST 12/15 19:00:00
const IDS = { inventory: 11, sales: 22 }

function item(over: Partial<FeedRow> = {}): FeedRow {
  return {
    id: 'A7-32F1', name: '자켓', brand: 'X', location: 'HG-01 · A-01', price: 129000, on_hand: 1,
    status: '판매중', presence: '●', last_seen: null, seen_text: '방금', alert: '', ...over,
  }
}
function feed(rows: FeedRow[], alive = true): Feed {
  return { generated_at: NOW.toISOString(), gateway: { alive, last_seen: null, text: alive ? '게이트웨이 정상' : '게이트웨이 신호 없음' }, rows }
}
function sale(over: Partial<SaleRow> = {}): SaleRow {
  return {
    ordered_at: '2026-12-15 18:00', pickup_code: 'B-41', product_id: 'A7-32F1', product_name: '자켓', size: 'M',
    amount: 89000, pay_method: '카드', state: '완료', staff: '민욱', closed_at: '', ...over,
  }
}
const SALES: Sales = { summary: { today: { net: 13000, count: 2 }, month: { net: 413000, count: 9 } }, rows: [sale()] }

type Cell = { userEnteredValue?: { stringValue?: string; numberValue?: number; formulaValue?: string }; userEnteredFormat?: { backgroundColor?: unknown } }
type UpdateCells = { updateCells: { range: { sheetId: number; startRowIndex: number; endRowIndex: number }; rows: { values: Cell[] }[] } }
const cellsFor = (requests: object[], sheetId: number) =>
  (requests as UpdateCells[]).find((r) => r.updateCells?.range.sheetId === sheetId)!.updateCells
const text = (c: Cell) => c.userEnteredValue?.stringValue ?? c.userEnteredValue?.numberValue

describe('status lines', () => {
  it('stamps in KST', () => {
    expect(kstStamp(NOW)).toBe('12/15 19:00:00')
  })

  it('summarises inventory', () => {
    const f = feed([item(), item({ presence: '○', alert: '⚠ 판매 안 됐는데 3시간째 안 보임' }), item({ status: '판매됨', presence: '–' })])
    expect(inventoryStatus(f, '12/15 19:00:00')).toBe(
      '마지막 갱신 12/15 19:00:00 · 게이트웨이 정상 · 판매중 2벌 · 매장 감지 1벌 · 확인 필요 1건',
    )
    expect(inventoryStatus(feed([item()]), '12/15 19:00:00')).toBe(
      '마지막 갱신 12/15 19:00:00 · 게이트웨이 정상 · 판매중 1벌 · 매장 감지 1벌',
    )
  })

  it('summarises sales with net revenue', () => {
    expect(salesStatus(SALES, '12/15 19:00:00')).toBe(
      '마지막 갱신 12/15 19:00:00 · 오늘 순매출 ₩13,000 (2건) · 이번 달 순매출 ₩413,000 (9건)',
    )
    const refunded: Sales = { summary: { today: { net: -20000, count: 0 }, month: { net: -20000, count: 0 } }, rows: [] }
    expect(salesStatus(refunded, '12/15 19:00:00')).toBe(
      '마지막 갱신 12/15 19:00:00 · 오늘 순매출 -₩20,000 (0건) · 이번 달 순매출 -₩20,000 (0건)',
    )
  })
})

describe('salesTabRequests', () => {
  it('writes status, header and sale rows and reports the new count', () => {
    const { requests, count } = salesTabRequests({ sheetId: IDS.sales, sales: SALES, now: NOW, prev: 0 })
    const sal = cellsFor(requests, IDS.sales)
    expect(sal.rows[1].values.map(text)).toEqual(SALES_HEADER)
    expect(sal.rows[2].values[5].userEnteredValue).toEqual({ numberValue: 89000 })
    expect(count).toBe(3)
  })

  it('blanks rows left over from a longer previous write', () => {
    const { requests, count } = salesTabRequests({ sheetId: IDS.sales, sales: SALES, now: NOW, prev: 9 })
    const sal = cellsFor(requests, IDS.sales)
    expect(sal.range.endRowIndex).toBe(9)
    for (const r of sal.rows.slice(3)) expect(r.values.every((c) => c.userEnteredValue === undefined)).toBe(true)
    expect(count).toBe(3)
  })

  it('grows the tab to fit 2,000 sales', () => {
    const many: Sales = { ...SALES, rows: Array.from({ length: 2000 }, () => sale()) }
    const { requests } = salesTabRequests({ sheetId: IDS.sales, sales: many, now: NOW, prev: 0 })
    const grow = (requests as { updateSheetProperties?: { properties: { gridProperties: { rowCount: number } } } }[]).find((r) => r.updateSheetProperties)
    expect(grow?.updateSheetProperties?.properties.gridProperties.rowCount).toBe(2002)
  })
})

describe('spreadsheet setup', () => {
  it('creates two frozen tabs', () => {
    const body = newSpreadsheetBody('EGONHAUS 재고·판매') as {
      properties: { title: string }
      sheets: { properties: { title: string; gridProperties: { frozenRowCount: number } } }[]
    }
    expect(body.properties.title).toBe('EGONHAUS 재고·판매')
    expect(body.sheets.map((s) => [s.properties.title, s.properties.gridProperties.frozenRowCount])).toEqual([
      [INVENTORY_TAB, 2],
      [SALES_TAB, 2],
    ])
  })

  it('protects both tabs with a warning only', () => {
    const reqs = setupRequests(IDS) as { addProtectedRange: { protectedRange: { range: { sheetId: number }; warningOnly: boolean } } }[]
    expect(reqs.map((r) => [r.addProtectedRange.protectedRange.range.sheetId, r.addProtectedRange.protectedRange.warningOnly])).toEqual([
      [11, true],
      [22, true],
    ])
  })

  it('re-adds a deleted tab with frozen rows', () => {
    expect(addTabRequest(SALES_TAB)).toEqual({
      addSheet: { properties: { title: SALES_TAB, gridProperties: { frozenRowCount: 2 } } },
    })
  })
})

describe('stale status line', () => {
  it('flags the line inside the sheet once 5 minutes pass without a sync', () => {
    expect(staleFormula('마지막 갱신 12/15 19:00:00 · "x"', NOW)).toBe(
      '=IF(NOW()-46371.791667>5/1440,"⚠ 갱신이 멈췄어요 · ERP 설정에서 확인해 주세요 · ","")&"마지막 갱신 12/15 19:00:00 · ""x"""',
    )
  })

  it('writes the sales status cell as that formula', () => {
    const { requests } = salesTabRequests({ sheetId: IDS.sales, sales: SALES, now: NOW, prev: 0 })
    const f = cellsFor(requests, IDS.sales).rows[0].values[0].userEnteredValue?.formulaValue ?? ''
    expect(f.startsWith('=IF(NOW()-46371.791667>5/1440,')).toBe(true)
  })

  it('recalculates NOW() every minute', () => {
    const body = newSpreadsheetBody('t') as { properties: { autoRecalc: string; timeZone: string } }
    expect(body.properties).toMatchObject({ autoRecalc: 'MINUTE', timeZone: 'Asia/Seoul' })
  })
})
