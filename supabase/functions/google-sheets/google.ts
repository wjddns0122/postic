// 구글 OAuth·Sheets·Drive HTTP 호출. 라이브러리 없이 fetch만 쓴다
// 실패는 GoogleError로 던진다: invalid_grant(권한 취소 등), not_found(시트 없음), rate(429), server(5xx), other

export type GoogleReason = "invalid_grant" | "not_found" | "rate" | "server" | "other";

export class GoogleError extends Error {
  constructor(public status: number, public reason: GoogleReason, detail: string) {
    super(`google ${status} ${reason}: ${detail.slice(0, 200)}`);
  }
}

const CLIENT_ID = () => Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
const CLIENT_SECRET = () => Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
export const REDIRECT_URI = Deno.env.get("GOOGLE_REDIRECT_URI") ?? "https://egonhaus.kr/oauth/google/callback";
export const configured = () => CLIENT_ID() !== "" && CLIENT_SECRET() !== "";
export const clientId = CLIENT_ID;

async function fail(res: Response): Promise<never> {
  const body = await res.text();
  let reason: GoogleReason = "other";
  if (res.status === 404) reason = "not_found";
  else if (res.status === 429) reason = "rate";
  else if (res.status >= 500) reason = "server";
  else if (body.includes("invalid_grant")) reason = "invalid_grant";
  throw new GoogleError(res.status, reason, body);
}

async function call<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) await fail(res);
  const text = await res.text();
  return (text ? JSON.parse(text) : {}) as T;
}

const form = (o: Record<string, string>) => ({
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(o),
});
const bearer = (token: string, method = "GET", body?: unknown): RequestInit => ({
  method,
  headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});

export function exchangeCode(code: string) {
  return call<{ refresh_token?: string; access_token: string; id_token: string; scope?: string }>(
    "https://oauth2.googleapis.com/token",
    form({ code, client_id: CLIENT_ID(), client_secret: CLIENT_SECRET(), redirect_uri: REDIRECT_URI, grant_type: "authorization_code" }),
  );
}

export async function refreshAccess(refreshToken: string): Promise<string> {
  const r = await call<{ access_token: string }>(
    "https://oauth2.googleapis.com/token",
    form({ refresh_token: refreshToken, client_id: CLIENT_ID(), client_secret: CLIENT_SECRET(), grant_type: "refresh_token" }),
  );
  return r.access_token;
}

/** id_token은 방금 TLS로 구글에서 직접 받은 것이라 서명 검증 없이 내용만 읽는다 */
export function idClaims(idToken: string): { sub: string; email: string } {
  const part = idToken.split(".")[1] ?? "";
  const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
  const c = JSON.parse(json);
  return { sub: String(c.sub ?? ""), email: String(c.email ?? "") };
}

export type SheetMeta = {
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheets: { properties: { sheetId: number; title: string } }[];
};

export const createSpreadsheet = (token: string, body: object) =>
  call<SheetMeta>("https://sheets.googleapis.com/v4/spreadsheets", bearer(token, "POST", body));

export const getSpreadsheet = (token: string, id: string) =>
  call<SheetMeta>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}?fields=spreadsheetId,spreadsheetUrl,sheets.properties(sheetId,title)`,
    bearer(token),
  );

export const batchUpdate = (token: string, id: string, requests: object[]) =>
  call<{ replies?: { addSheet?: { properties: { sheetId: number; title: string } } }[] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}:batchUpdate`,
    bearer(token, "POST", { requests }),
  );

export async function isTrashed(token: string, id: string): Promise<boolean> {
  const r = await call<{ trashed?: boolean }>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=trashed`,
    bearer(token),
  );
  return r.trashed === true;
}

/** 실패해도 던지지 않는다 (이미 취소된 토큰 등) */
export async function revoke(token: string): Promise<void> {
  try {
    await fetch("https://oauth2.googleapis.com/revoke", { ...form({ token }), signal: AbortSignal.timeout(10_000) });
  } catch {
    /* best effort */
  }
}

/** sheetId 기준으로 값 읽기 (탭 이름이 바뀌어도 된다). 날짜는 시트 날짜 값(숫자)로 */
export async function valuesByFilter(token: string, id: string, gridRanges: object[]): Promise<unknown[][][]> {
  const r = await call<{ valueRanges?: { valueRange?: { values?: unknown[][] } }[] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values:batchGetByDataFilter`,
    bearer(token, "POST", {
      dataFilters: gridRanges.map((gridRange) => ({ gridRange })),
      majorDimension: "ROWS",
      valueRenderOption: "UNFORMATTED_VALUE",
      dateTimeRenderOption: "SERIAL_NUMBER",
    }),
  );
  return (r.valueRanges ?? []).map((v) => v.valueRange?.values ?? []);
}

/** 한 탭에 걸린 보호 범위 id들 (원장 배치로 바꿀 때 옛 보호를 지우려고) */
export async function protectedRangeIds(token: string, id: string, sheetId: number): Promise<number[]> {
  const r = await call<{ sheets?: { properties: { sheetId: number }; protectedRanges?: { protectedRangeId: number }[] }[] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}?fields=sheets(properties.sheetId,protectedRanges.protectedRangeId)`,
    bearer(token),
  );
  const tab = (r.sheets ?? []).find((s) => s.properties.sheetId === sheetId);
  return (tab?.protectedRanges ?? []).map((p) => p.protectedRangeId);
}
