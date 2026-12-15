// 구글 OAuth 보조 함수. Web Crypto만 써서 Deno(Edge Function)와 Node(vitest) 둘 다에서 돈다

export const SCOPES = 'https://www.googleapis.com/auth/drive.file openid email'
export const RETURN_TO = ['https://egonhaus.kr', 'https://postic-three.vercel.app', 'http://localhost:5173'] as const
const DEFAULT_RETURN = RETURN_TO[0]

/** 허용 목록에 있는 origin만 돌려준다. 그 밖의 값(다른 도메인, javascript:, 빈 값)은 egonhaus.kr */
export function safeReturnTo(raw: string | null | undefined): string {
  if (!raw) return DEFAULT_RETURN
  let origin: string
  try {
    origin = new URL(raw).origin
  } catch {
    return DEFAULT_RETURN
  }
  return (RETURN_TO as readonly string[]).includes(origin) ? origin : DEFAULT_RETURN
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** 32바이트 무작위 state (base64url 43자) */
export function newState(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)))
}

/** DB에는 state 원문 대신 SHA-256 hex만 저장한다 */
export async function hashState(state: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function authUrl(p: { clientId: string; redirectUri: string; state: string }): string {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    scope: SCOPES,
    access_type: 'offline',
    prompt: 'consent',
    state: p.state,
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`
}

/**
 * 다시 연결할 때 저장할 refresh token.
 * 구글이 새 토큰을 안 주는 경우가 있어서, 같은 계정이면 저장된 토큰을 계속 쓰고 null로 덮어쓰지 않는다.
 */
export function nextRefreshToken(p: { received?: string; sameAccount: boolean; stored: string | null }): string | null {
  if (p.received) return p.received
  return p.sameAccount ? p.stored : null
}

export function returnUrl(returnTo: string, q: Record<string, string>): string {
  return `${returnTo}/erp/settings?${new URLSearchParams(q)}`
}

const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file'

/** 구글 동의 화면에서 Drive 권한 체크를 풀면 시트를 만들 수 없다. scope가 안 오면 막지 않는다 */
export function hasDriveScope(scope: string | undefined): boolean {
  return scope === undefined || scope.split(/\s+/).includes(DRIVE_FILE)
}

/** 첫 동기화에서 연결을 잃었으면(휴지통·권한 취소·시트 없음) "연결했어요"라고 하지 않는다 */
export function callbackResult(sync: { ok?: true; error?: string; skipped?: string }, reused: boolean): Record<string, string> {
  if (sync.error === 'trashed' || sync.error === 'invalid_grant' || sync.error === 'not_found') {
    return { google: 'error', reason: 'google' }
  }
  return { google: 'ok', sheet: reused ? 'reused' : 'new' }
}
