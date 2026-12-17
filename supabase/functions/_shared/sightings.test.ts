import { describe, expect, it } from 'vitest'
import { normMac, unknownSightings } from './sightings.ts'

describe('normMac', () => {
  it('upper-cases and strips separators', () => {
    expect(normMac('aa:bb:cc:dd:ee:01')).toBe('AABBCCDDEE01')
    expect(normMac('001901a2b35d')).toBe('001901A2B35D')
    expect(normMac(undefined)).toBe('')
  })
})

describe('unknownSightings', () => {
  const known = new Set(['789F380FF5AF'])
  it('keeps the strongest reading per unregistered tag and skips registered ones', () => {
    const out = unknownSightings(
      [
        { type: 'ib', mac: '001901a2b35d', rssi: -70 },
        { type: 'ib', mac: '001901a2b35d', rssi: -48 },
        { type: 'url', mac: '78:9f:38:0f:f5:af', rssi: -40 },
        { type: 'ib', mac: '001901a2b360', rssi: -66 },
      ],
      known,
    )
    expect(out).toEqual([
      { mac: '001901A2B35D', rssi: -48, kind: 'ib' },
      { mac: '001901A2B360', rssi: -66, kind: 'ib' },
    ])
  })
  it('ignores the gateway itself, bad MACs, missing or very weak signals', () => {
    expect(
      unknownSightings(
        [
          { type: 'Gateway', mac: 'AC233FC06F84' },
          { type: 'ib', mac: 'nope', rssi: -40 },
          { type: 'ib', mac: '001901A2B35D' },
          { type: 'ib', mac: '001901A2B361', rssi: -99 },
        ],
        known,
      ),
    ).toEqual([])
  })
})
