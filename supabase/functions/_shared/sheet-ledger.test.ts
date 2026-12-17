import { describe, expect, it } from 'vitest'
import { LEDGER_HEADER } from './ledger.ts'
import {
  ledgerAppendRequest,
  ledgerCellRequests,
  ledgerDeleteRowsRequests,
  ledgerLayoutRequests,
  ledgerSystemRequest,
  salesTabRequests,
  statusLineRequest,
} from './sheet.ts'
import type { Sales } from './sales.ts'

const NOW = new Date('2026-12-15T10:00:00Z')
type Cell = { userEnteredValue?: Record<string, unknown>; userEnteredFormat?: Record<string, unknown> }
type UC = { updateCells: { range: Record<string, number>; rows: { values: Cell[] }[]; fields: string } }
const ucs = (reqs: object[]) => reqs.filter((r) => 'updateCells' in r) as UC[]
const val = (c: Cell) => (c.userEnteredValue ? Object.values(c.userEnteredValue)[0] : undefined)

const dataRow = (name: string) => [1, 46357, '행거 A-1', 'Levis', '자켓', name, '블루', 'M', '', '', '', '', '', '', 30000, 89000, '판매중', '', '', 1, 'HG-01', 'AB-0001/M', '●', '방금', '']

describe('ledgerLayoutRequests', () => {
  const reqs = ledgerLayoutRequests({ sheetId: 7, rows: [dataRow('자켓'), dataRow('코트')], statusLine: '마지막 갱신', now: NOW, prevRows: 9, oldProtectedIds: [101, 102] })

  it('removes the old protection first', () => {
    expect(reqs.slice(0, 2)).toEqual([{ deleteProtectedRange: { protectedRangeId: 101 } }, { deleteProtectedRange: { protectedRangeId: 102 } }])
  })

  it('writes status, header and all rows, blanking what the old layout left', () => {
    const [w] = ucs(reqs)
    expect(w.updateCells.range).toMatchObject({ sheetId: 7, startRowIndex: 0, endRowIndex: 9, startColumnIndex: 0, endColumnIndex: 25 })
    expect(String(val(w.updateCells.rows[0].values[0]))).toMatch(/^=IF\(NOW\(\)-/)
    expect(w.updateCells.rows[1].values.map(val)).toEqual(LEDGER_HEADER)
    expect(w.updateCells.rows[2].values.map(val)).toEqual(dataRow('자켓').map((v) => (v === '' ? undefined : v)))
    expect(w.updateCells.rows[8].values.every((c) => c.userEnteredValue === undefined)).toBe(true)
  })

  it('adds the hanger dropdown on column U (any HG-xx still accepted)', () => {
    const dv = reqs.filter((r) => 'setDataValidation' in r)[1] as { setDataValidation: { range: Record<string, number>; rule: { condition: { values: { userEnteredValue: string }[] }; strict: boolean } } }
    expect(dv.setDataValidation.range).toMatchObject({ sheetId: 7, startRowIndex: 2, startColumnIndex: 20, endColumnIndex: 21 })
    expect(dv.setDataValidation.rule.condition.values.map((v) => v.userEnteredValue)).toEqual(['HG-01', 'HG-02', 'HG-03', 'HG-04'])
    expect(dv.setDataValidation.rule.strict).toBe(false)
  })

  it('adds the sale-state dropdown on column Q', () => {
    const dv = reqs.find((r) => 'setDataValidation' in r) as { setDataValidation: { range: Record<string, number>; rule: { condition: { type: string; values: { userEnteredValue: string }[] } } } }
    expect(dv.setDataValidation.range).toMatchObject({ sheetId: 7, startRowIndex: 2, startColumnIndex: 16, endColumnIndex: 17 })
    expect(dv.setDataValidation.rule.condition.type).toBe('ONE_OF_LIST')
    expect(dv.setDataValidation.rule.condition.values.map((v) => v.userEnteredValue)).toEqual(['판매중', '판매완료', '숨김', '보관'])
  })

  it('protects only the system columns and the top two rows', () => {
    const prot = reqs.filter((r) => 'addProtectedRange' in r).map((r) => (r as { addProtectedRange: { protectedRange: { range: Record<string, number>; warningOnly: boolean } } }).addProtectedRange.protectedRange)
    expect(prot.map((p) => [p.range, p.warningOnly])).toEqual([
      [{ sheetId: 7, startColumnIndex: 21, endColumnIndex: 25 }, true],
      [{ sheetId: 7, startRowIndex: 0, endRowIndex: 2 }, true],
    ])
  })

  it('formats dates in B and money in O and P', () => {
    const rc = reqs.filter((r) => 'repeatCell' in r).map((r) => (r as { repeatCell: { range: Record<string, number>; cell: { userEnteredFormat: { numberFormat: { type: string } } } } }).repeatCell)
    expect(rc.map((x) => [x.range.startColumnIndex, x.range.endColumnIndex, x.cell.userEnteredFormat.numberFormat.type])).toEqual([
      [1, 2, 'DATE'],
      [14, 16, 'NUMBER'],
    ])
  })
})

describe('incremental ledger writes', () => {
  it('writes the system columns V..X for every data row from row 3', () => {
    const r = ledgerSystemRequest({ sheetId: 7, system: [['●', '방금', ''], ['○', '5분 전', '⚠ 확인']] }) as UC
    expect(r.updateCells.range).toEqual({ sheetId: 7, startRowIndex: 2, endRowIndex: 4, startColumnIndex: 22, endColumnIndex: 25 })
    expect(r.updateCells.rows[1].values.map(val)).toEqual(['○', '5분 전', '⚠ 확인'])
    expect(r.updateCells.rows[1].values[2].userEnteredFormat?.backgroundColor).toBeDefined()
    expect(r.updateCells.rows[0].values[2].userEnteredFormat?.backgroundColor).toBeUndefined()
  })

  it('writes single owner cells without touching their format', () => {
    const [r] = ledgerCellRequests({ sheetId: 7, cells: [{ row: 4, col: 19, value: 0 }] }) as UC[]
    expect(r.updateCells.range).toEqual({ sheetId: 7, startRowIndex: 6, endRowIndex: 7, startColumnIndex: 19, endColumnIndex: 20 })
    expect(r.updateCells.fields).toBe('userEnteredValue')
    expect(val(r.updateCells.rows[0].values[0])).toBe(0)
  })

  it('clears a cell when the value is empty', () => {
    const [r] = ledgerCellRequests({ sheetId: 7, cells: [{ row: 0, col: 11, value: null }] }) as UC[]
    expect(r.updateCells.rows[0].values[0]).toEqual({})
  })

  it('appends restored rows after the last data row', () => {
    const r = ledgerAppendRequest({ sheetId: 7, startRow: 5, rows: [dataRow('되살린 옷')] }) as UC
    expect(r.updateCells.range).toMatchObject({ startRowIndex: 7, endRowIndex: 8, startColumnIndex: 0, endColumnIndex: 25 })
  })

  it('deletes archived rows from the bottom up', () => {
    expect(ledgerDeleteRowsRequests({ sheetId: 7, rows: [1, 4] })).toEqual([
      { deleteDimension: { range: { sheetId: 7, dimension: 'ROWS', startIndex: 6, endIndex: 7 } } },
      { deleteDimension: { range: { sheetId: 7, dimension: 'ROWS', startIndex: 3, endIndex: 4 } } },
    ])
  })

  it('writes the status line as the stale-aware formula', () => {
    const r = statusLineRequest({ sheetId: 7, text: '마지막 갱신 x', now: NOW, warn: true }) as UC
    expect(r.updateCells.range).toEqual({ sheetId: 7, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 })
    expect(String(val(r.updateCells.rows[0].values[0]))).toContain('마지막 갱신 x')
  })
})

describe('salesTabRequests', () => {
  const SALES: Sales = { summary: { today: { net: 0, count: 0 }, month: { net: 0, count: 0 } }, rows: [] }
  it('keeps writing the sales tab on its own', () => {
    const { requests, count } = salesTabRequests({ sheetId: 22, sales: SALES, now: NOW, prev: 5 })
    expect(count).toBe(2)
    expect(ucs(requests)[0].updateCells.range).toMatchObject({ sheetId: 22, startRowIndex: 0, endRowIndex: 5 })
  })
})
