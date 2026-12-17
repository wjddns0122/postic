// 게이트가 올린 목록에서 '등록 안 된' 태그를 골라낸다 (ERP 태그 등록용, tag_sightings에 쓴다).
// 새로 산 태그는 공장 기본 iBeacon ID가 모두 같아서 MAC으로만 구분된다.

export const normMac = (m: unknown) => String(m ?? "").replace(/[^0-9a-f]/gi, "").toUpperCase();

export type Sighting = { mac: string; rssi: number; kind: string | null };

/** MAC마다 가장 센 신호 하나. 등록된 MAC(known), 게이트 자신, 이상한 MAC, 너무 약한 신호는 뺀다 */
export function unknownSightings(list: unknown[], known: Set<string>, minRssi = -95): Sighting[] {
  const best = new Map<string, Sighting>();
  for (const raw of list) {
    const it = (raw ?? {}) as Record<string, unknown>;
    const kind = typeof it.type === "string" ? it.type : typeof it.Type === "string" ? (it.Type as string) : null;
    if (kind && /gateway/i.test(kind)) continue;
    const mac = normMac(it.mac ?? it.MAC);
    if (!/^[0-9A-F]{12}$/.test(mac) || known.has(mac)) continue;
    const rssi = Number(it.rssi ?? it.RSSI);
    if (!Number.isFinite(rssi) || rssi < minRssi) continue;
    const prev = best.get(mac);
    if (!prev || rssi > prev.rssi) best.set(mac, { mac, rssi, kind });
  }
  return [...best.values()];
}
