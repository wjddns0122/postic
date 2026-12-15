import { describe, expect, it } from 'vitest'
import { pages } from './pages.ts'

describe('pages', () => {
  it('reads past the 1000-row API cap until a short page', async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => i)
    const calls: [number, number][] = []
    const out = await pages(async (from, to) => {
      calls.push([from, to])
      return { data: rows.slice(from, to + 1), error: null }
    }, 100_000)
    expect(out).toHaveLength(2500)
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })

  it('stops at max', async () => {
    const out = await pages(async (from, to) => ({ data: Array.from({ length: to - from + 1 }, () => 1), error: null }), 2000)
    expect(out).toHaveLength(2000)
  })

  it('throws on a query error', async () => {
    await expect(pages(async () => ({ data: null, error: { message: 'x' } }), 10)).rejects.toThrow('query_failed')
  })
})
