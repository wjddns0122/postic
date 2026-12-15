import { describe, expect, it } from 'vitest'
import { authUrl, hashState, newState, nextRefreshToken, returnUrl, safeReturnTo, SCOPES } from './oauth.ts'

describe('safeReturnTo', () => {
  it('keeps allowed origins', () => {
    for (const o of ['https://egonhaus.kr', 'https://postic-three.vercel.app', 'http://localhost:5173']) {
      expect(safeReturnTo(o)).toBe(o)
    }
    expect(safeReturnTo('https://egonhaus.kr/')).toBe('https://egonhaus.kr')
  })

  it('falls back to egonhaus.kr for anything else', () => {
    for (const bad of ['https://evil.example', 'javascript:alert(1)', 'https://egonhaus.kr.evil.example', '', null, undefined]) {
      expect(safeReturnTo(bad)).toBe('https://egonhaus.kr')
    }
  })
})

describe('authUrl', () => {
  it('asks Google for an offline drive.file grant', () => {
    const u = new URL(authUrl({ clientId: 'cid', redirectUri: 'https://egonhaus.kr/oauth/google/callback', state: 'st' }))
    expect(u.origin + u.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(Object.fromEntries(u.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'cid',
      redirect_uri: 'https://egonhaus.kr/oauth/google/callback',
      scope: 'https://www.googleapis.com/auth/drive.file openid email',
      access_type: 'offline',
      prompt: 'consent',
      state: 'st',
    })
    expect(SCOPES).toBe('https://www.googleapis.com/auth/drive.file openid email')
  })
})

describe('state', () => {
  it('makes 32-byte base64url states that differ', () => {
    const a = newState()
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(newState()).not.toBe(a)
  })

  it('hashes with SHA-256 hex', async () => {
    expect(await hashState('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})

describe('nextRefreshToken', () => {
  it('prefers the token Google just sent', () => {
    expect(nextRefreshToken({ received: 'new', sameAccount: true, stored: 'old' })).toBe('new')
    expect(nextRefreshToken({ received: 'new', sameAccount: false, stored: 'old' })).toBe('new')
  })

  it('keeps the stored token when the same account reconnects without one', () => {
    expect(nextRefreshToken({ sameAccount: true, stored: 'old' })).toBe('old')
  })

  it('has nothing to use for a new account without a token', () => {
    expect(nextRefreshToken({ sameAccount: false, stored: 'old' })).toBeNull()
    expect(nextRefreshToken({ sameAccount: true, stored: null })).toBeNull()
  })
})

describe('returnUrl', () => {
  it('lands on ERP settings with the result in the query', () => {
    expect(returnUrl('https://egonhaus.kr', { google: 'ok', sheet: 'new' })).toBe(
      'https://egonhaus.kr/erp/settings?google=ok&sheet=new',
    )
  })
})
