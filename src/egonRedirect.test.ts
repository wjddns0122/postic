import { describe, expect, it } from 'vitest'
import { egonTarget } from './egonRedirect'

describe('egonTarget', () => {
  it('sends old customer addresses (printed QR codes) to the EGON HAUS page', () => {
    expect(egonTarget('/hanger/HG-02', '')).toBe('/#rail-2')
    expect(egonTarget('/hanger/hg-01', '')).toBe('/#rail-1')
    expect(egonTarget('/p/A7-32F1', '')).toBe('/#product-a7-32f1')
    expect(egonTarget('/order/0b1c', '')).toBe('/#pickup')
    expect(egonTarget('/fitting', '')).toBe('/#fitting')
    expect(egonTarget('/pickup', '')).toBe('/#pickup')
  })

  it('serves the page itself at / (dev server only; production rewrites / to it)', () => {
    expect(egonTarget('/', '')).toBe('/egon/index.html')
    expect(egonTarget('/', '#product-b2-19c7')).toBe('/egon/index.html#product-b2-19c7')
  })

  it('leaves staff and policy pages alone', () => {
    for (const p of ['/erp', '/erp/settings', '/admin', '/privacy']) expect(egonTarget(p, '')).toBeNull()
  })
})
