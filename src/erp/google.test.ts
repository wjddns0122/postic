import { describe, expect, it } from 'vitest'
import { errorMessage, googleReturnMessage, googleSheetView, sheetLocked, type GoogleSheetStatus } from './model'

const NOW = new Date('2026-12-15T10:00:00Z')
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
const linked = (over: Partial<Extract<GoogleSheetStatus, { connected: true }>> = {}): GoogleSheetStatus => ({
  connected: true,
  email: 'owner@example.com',
  url: 'https://docs.google.com/spreadsheets/d/x',
  status: 'ok',
  last_synced_at: ago(12_000),
  last_error: null,
  last_error_at: null,
  ...over,
})

describe('googleSheetView', () => {
  it('offers the connect button to the owner only', () => {
    const owner = googleSheetView({ connected: false }, 'owner', NOW)
    expect(owner).toMatchObject({ tone: 'idle', title: '구글시트', action: 'connect', canDisconnect: false, ownerOnlyNote: false })
    expect(owner.lines).toEqual([
      '재고와 판매 내역을 내 구글시트에서 실시간으로 봐요.',
      'EGONHAUS가 만든 시트 파일 하나만 다뤄요. 다른 파일은 못 봐요.',
    ])
    expect(googleSheetView({ connected: false }, 'manager', NOW)).toMatchObject({ action: null, ownerOnlyNote: true })
  })

  it('shows a healthy link with the last sync time', () => {
    const v = googleSheetView(linked(), 'owner', NOW)
    expect(v).toMatchObject({ tone: 'ok', title: '구글시트 · 연결됨', action: null, canDisconnect: true, ownerOnlyNote: false })
    expect(v.lines).toEqual(['계정 owner@example.com', '마지막 갱신 12초 전'])
    expect(googleSheetView(linked(), 'manager', NOW)).toMatchObject({ canDisconnect: false, ownerOnlyNote: true })
  })

  it('warns when syncing has stopped for more than 5 minutes', () => {
    const v = googleSheetView(linked({ last_synced_at: ago(6 * 60_000), last_error: 'rate', last_error_at: ago(30_000) }), 'owner', NOW)
    expect(v.tone).toBe('warn')
    expect(v.lines).toContain('갱신이 멈췄어요 · 마지막 갱신 6분 전')
    expect(v.lines).toContain('마지막 오류: 구글 요청 한도')
  })

  it('warns when the first sync has not landed yet', () => {
    const v = googleSheetView(linked({ last_synced_at: null }), 'owner', NOW)
    expect(v.tone).toBe('warn')
    expect(v.lines).toContain('아직 갱신되지 않았어요')
  })

  it('asks the owner to reconnect when the link broke', () => {
    const v = googleSheetView(linked({ status: 'needs_reconnect', last_error: 'invalid_grant' }), 'owner', NOW)
    expect(v).toMatchObject({ tone: 'bad', title: '구글시트 · 연결이 끊겼어요', action: 'reconnect', canDisconnect: true })
    expect(v.lines).toContain('구글에서 권한을 취소했거나 시트가 삭제됐어요. 시트 숫자가 멈춰 있어요.')
    expect(googleSheetView(linked({ status: 'needs_reconnect' }), 'manager', NOW)).toMatchObject({ action: null, ownerOnlyNote: true })
  })
})

describe('googleReturnMessage', () => {
  const msg = (q: string) => googleReturnMessage(new URLSearchParams(q))
  it('reads the callback result', () => {
    expect(msg('google=ok&sheet=new')).toEqual({ tone: 'ok', text: '연결했어요. 새 시트를 만들었어요.' })
    expect(msg('google=ok&sheet=reused')).toEqual({ tone: 'ok', text: '다시 연결했어요. 원래 시트를 계속 써요.' })
    expect(msg('google=error&reason=denied')).toEqual({ tone: 'bad', text: '구글에서 허용하지 않아 연결하지 않았어요.' })
    expect(msg('google=error&reason=bad_state')).toEqual({ tone: 'bad', text: '연결 시간이 지났어요. 다시 눌러 주세요.' })
    expect(msg('google=error&reason=no_refresh_token')).toEqual({
      tone: 'bad',
      text: '구글이 연결 권한을 주지 않았어요. 구글 계정 → 서드 파티 앱에서 EGONHAUS를 지우고 다시 연결해 주세요.',
    })
    expect(msg('google=error&reason=google')).toEqual({ tone: 'bad', text: '구글 연결 중 문제가 생겼어요. 잠시 뒤 다시 해 주세요.' })
    expect(msg('google=error&reason=scope')).toEqual({
      tone: 'bad',
      text: '구글 화면에서 "Google Drive 파일" 권한에 체크해야 연결돼요. 다시 연결하면서 체크해 주세요.',
    })
    expect(msg('tab=orders')).toBeNull()
  })
})

describe('sheetLocked', () => {
  it('locks ERP product and stock edits only while a healthy sheet link exists', () => {
    expect(sheetLocked(linked())).toBe(true)
    expect(sheetLocked(linked({ status: 'needs_reconnect' }))).toBe(false)
    expect(sheetLocked({ connected: false })).toBe(false)
    expect(sheetLocked(null)).toBe(false)
  })

  it('explains the lock when the server refuses an edit', () => {
    expect(errorMessage('sheet_managed')).toBe('구글시트에서 관리 중이에요. 시트에서 고쳐 주세요.')
  })
})
