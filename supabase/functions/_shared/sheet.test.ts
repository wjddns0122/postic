import { describe, expect, it } from 'vitest'
import type { Feed, FeedRow } from './inventory.ts'
import type { Sales, SaleRow } from './sales.ts'
import {
  addTabRequest,
  INVENTORY_HEADER,
  INVENTORY_TAB,
  inventoryStatus,
  kstStamp,
  newSpreadsheetBody,
  SALES_HEADER,
  SALES_TAB,
  salesStatus,
  setupRequests,
  staleFormula,
  syncRequests,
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

describe('syncRequests', () => {
  it('writes status, header and data rows and reports the new counts', () => {
    const { requests, counts } = syncRequests({ ids: IDS, feed: feed([item(), item(), item()]), sales: SALES, now: NOW, prev: { inventory: 0, sales: 0 } })
    const inv = cellsFor(requests, IDS.inventory)
    expect(inv.range).toMatchObject({ startRowIndex: 0, endRowIndex: 5 })
    expect(inv.rows).toHaveLength(5)
    expect(inv.rows[1].values.map(text)).toEqual(INVENTORY_HEADER)
    expect(inv.rows[2].values.map(text)).toEqual([1, 'A7-32F1', '자켓', 'X', 'HG-01 · A-01', 129000, 1, '판매중', '●', '방금', ''])
    expect(counts).toEqual({ inventory: 5, sales: 3 })
    const sal = cellsFor(requests, IDS.sales)
    expect(sal.rows[1].values.map(text)).toEqual(SALES_HEADER)
    expect(sal.rows[2].values[5].userEnteredValue).toEqual({ numberValue: 89000 })
  })

  it('blanks rows left over from a longer previous write', () => {
    const { requests, counts } = syncRequests({ ids: IDS, feed: feed([item(), item(), item()]), sales: SALES, now: NOW, prev: { inventory: 9, sales: 3 } })
    const inv = cellsFor(requests, IDS.inventory)
    expect(inv.range.endRowIndex).toBe(9)
    expect(inv.rows).toHaveLength(9)
    for (const r of inv.rows.slice(5)) {
      expect(r.values).toHaveLength(INVENTORY_HEADER.length)
      expect(r.values.every((c) => c.userEnteredValue === undefined)).toBe(true)
    }
    expect(counts.inventory).toBe(5)
  })

  it('colours alert rows only', () => {
    const { requests } = syncRequests({
      ids: IDS, feed: feed([item({ alert: '⚠ 태그 신호가 한 번도 안 잡힘' }), item()]), sales: SALES, now: NOW, prev: { inventory: 0, sales: 0 },
    })
    const inv = cellsFor(requests, IDS.inventory)
    expect(inv.rows[2].values[0].userEnteredFormat?.backgroundColor).toBeDefined()
    expect(inv.rows[3].values[0].userEnteredFormat?.backgroundColor).toBeUndefined()
  })

  it('grows each tab to fit the rows it writes', () => {
    const many: Sales = { ...SALES, rows: Array.from({ length: 2000 }, () => sale()) }
    const { requests } = syncRequests({ ids: IDS, feed: feed([item()]), sales: many, now: NOW, prev: { inventory: 0, sales: 0 } })
    const grow = (requests as { updateSheetProperties?: { properties: { sheetId: number; gridProperties: { rowCount: number } } } }[])
      .filter((r) => r.updateSheetProperties)
      .map((r) => [r.updateSheetProperties!.properties.sheetId, r.updateSheetProperties!.properties.gridProperties.rowCount])
    expect(grow).toEqual([[IDS.inventory, 1000], [IDS.sales, 2002]])
    expect(requests.findIndex((r) => 'updateSheetProperties' in r)).toBeLessThan(requests.findIndex((r) => 'updateCells' in r))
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

  it('writes both status cells as that formula', () => {
    const { requests } = syncRequests({ ids: IDS, feed: feed([item()]), sales: SALES, now: NOW, prev: { inventory: 0, sales: 0 } })
    for (const id of [IDS.inventory, IDS.sales]) {
      const f = cellsFor(requests, id).rows[0].values[0].userEnteredValue?.formulaValue ?? ''
      expect(f.startsWith('=IF(NOW()-46371.791667>5/1440,')).toBe(true)
    }
  })

  it('recalculates NOW() every minute', () => {
    const body = newSpreadsheetBody('t') as { properties: { autoRecalc: string; timeZone: string } }
    expect(body.properties).toMatchObject({ autoRecalc: 'MINUTE', timeZone: 'Asia/Seoul' })
  })
})
