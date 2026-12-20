// 옷 사진 다듬기: 흰 배경 지우기 → 사진 속 옷걸이 고리 잘라내기 → 빈 여백 자르기 → 걸 자리(앵커) 찾기
// 상의(top)는 목 한가운데에 와이어 옷걸이가, 하의(bottom)는 허리선 양 끝에 집게가 물린다.

export function toCanvas(img) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width; c.height = img.naturalHeight || img.height;
  c.getContext('2d').drawImage(img, 0, 0);
  return c;
}

/** 이미 배경이 투명한 사진인지 (테두리 픽셀 대부분이 투명) */
export function isTransparent(c) {
  const { width: W, height: H } = c, a = c.getContext('2d').getImageData(0, 0, W, H).data;
  let t = 0, n = 0;
  for (let x = 0; x < W; x += 4) { n += 2; if (a[x * 4 + 3] < 20) t++; if (a[((H - 1) * W + x) * 4 + 3] < 20) t++; }
  return t / n > 0.6;
}

/** 가장자리부터 이어진 흰 배경을 투명하게 (흰 배경 쇼핑몰 사진용) */
export function keyWhite(c) {
  const x = c.getContext('2d'), W = c.width, H = c.height;
  const d = x.getImageData(0, 0, W, H), a = d.data;
  const white = (i) => a[i + 3] < 40 || (a[i] > 222 && a[i + 1] > 222 && a[i + 2] > 222);
  const seen = new Uint8Array(W * H), q = [];
  for (let X = 0; X < W; X++) q.push(X, (H - 1) * W + X);
  for (let Y = 0; Y < H; Y++) q.push(Y * W, Y * W + W - 1);
  while (q.length) {
    const p = q.pop(); if (seen[p]) continue; seen[p] = 1;
    const i = p * 4; if (!white(i)) continue;
    a[i + 3] = 0; const X = p % W, Y = (p / W) | 0;
    if (X > 0) q.push(p - 1); if (X < W - 1) q.push(p + 1); if (Y > 0) q.push(p - W); if (Y < H - 1) q.push(p + W);
  }
  x.putImageData(d, 0, 0);
  return c;
}

/** 줄마다 불투명한 픽셀의 왼쪽 끝·오른쪽 끝·개수 */
export function rowStats(c) {
  const W = c.width, H = c.height, a = c.getContext('2d').getImageData(0, 0, W, H).data;
  const rows = [];
  for (let y = 0; y < H; y++) {
    let l = -1, r = -1, n = 0;
    for (let X = 0; X < W; X++) if (a[(y * W + X) * 4 + 3] > 128) { if (l < 0) l = X; r = X; n++; }
    rows.push({ l, r, n, ext: l < 0 ? 0 : r - l + 1 });
  }
  return rows;
}

/**
 * 걸 자리 추정 (픽셀 좌표).
 * top: 위에서부터 '폭이 넓은 줄'이 몇 줄 이어지는 곳 = 옷의 맨 위(깃·모자). 그 위의 좁은 부분은 고리.
 * bottom: 넓고 꽉 찬 줄이 한참(8%) 이어지는 곳 = 허리선. 그 위의 바·집게(얇거나 듬성듬성)는 옷걸이.
 */
export function autoAnchor(c, type) {
  const rows = rowStats(c), H = rows.length;
  const maxExt = Math.max(1, ...rows.map((r) => r.ext));
  const first = Math.max(0, rows.findIndex((r) => r.n > 0));
  let cut = first;
  if (type === 'bottom') {
    const ok = (r) => r.ext >= 0.3 * maxExt && r.n / r.ext >= 0.7;
    const win = Math.max(4, Math.round(H * 0.08));
    for (let y = first; y < H - win; y++) {
      if (!ok(rows[y])) continue;
      let good = 0; for (let k = 0; k < win; k++) if (ok(rows[y + k])) good++;
      if (good >= win * 0.92) { cut = y; break; }
    }
  } else {
    const ok = (r) => r.ext >= 0.22 * maxExt;
    const run = Math.max(3, Math.round(H * 0.012));
    for (let y = first; y < H - run; y++) {
      let all = true; for (let k = 0; k < run; k++) if (!ok(rows[y + k])) { all = false; break; }
      if (all) { cut = y; break; }
    }
  }
  // 목 한가운데: 잘라낸 고리가 있으면 그 아래쪽 중심, 없으면 맨 윗줄의 가운데
  const look = rows.slice(Math.max(first, cut - Math.round(H * 0.05)), cut).filter((r) => r.n > 0);
  const top = rows[cut];
  const x = look.length ? look.reduce((s, r) => s + (r.l + r.r) / 2, 0) / look.length : (top.l + top.r) / 2;
  const waist = rows[Math.min(H - 1, cut + 2)];
  let last = H - 1; while (last > cut && rows[last].n === 0) last--;
  const bodyH = Math.max(1, last - cut);
  // 모자·높은 깃: 어깨선(폭이 처음 최대 폭의 55%가 되는 줄)이 맨 위에서 9% 넘게 아래면 옷걸이 목을 어깨선 바로 위로
  let ys = cut; while (ys < last && rows[ys].ext < 0.55 * maxExt) ys++;
  const ny = type === 'top' && ys - cut > bodyH * 0.09 ? Math.round(ys - bodyH * 0.03) : cut;
  // 목 구멍 기본값: 폭 = 어깨 폭의 14%, 깊이 = 옷 길이의 4.5%
  const sh = rows[Math.min(last, ny + Math.round(bodyH * 0.08))];
  const hw = Math.max(6, Math.round(sh.ext * 0.14)), hd = Math.max(4, Math.round(bodyH * 0.045));
  const nx = ny === cut ? x : (rows[ny].l + rows[ny].r) / 2;
  return { cut, x: nx, y: ny, hw, hd, l: waist.l, r: waist.r, hookRows: cut - first };
}

const lum = (a, i) => 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2];
const dist = (a, i, c) => Math.hypot(a[i] - c[0], a[i + 1] - c[1], a[i + 2] - c[2]);
function medianColor(a, W, y0, y1, x0 = 0, x1 = W) {
  const r = [], g = [], b = [];
  for (let y = y0; y < y1; y++) for (let X = x0; X < x1; X += 2) { const i = (y * W + X) * 4; if (a[i + 3] > 200) { r.push(a[i]); g.push(a[i + 1]); b.push(a[i + 2]); } }
  if (r.length < 20) return null;
  const m = (v) => v.sort((p, q) => p - q)[v.length >> 1];
  return [m(r), m(g), m(b)];
}

/**
 * 사진 속 옷걸이(고리와 같은 색) 지우기. 옷 윗부분에서 고리 색에 가깝고 옷 색과 먼 픽셀을
 * 양옆이 옷이면 옷 색으로 메우고(옷 안쪽에 보이던 옷걸이), 아니면 지운다(옷 밖으로 삐져나온 부분).
 */
function eraseHanger(a, W, H, anchor, type) {
  if (anchor.hookRows < 4) return;                                    // 고리가 안 찍힌 사진
  const top = Math.max(0, anchor.cut - anchor.hookRows);
  // 옷걸이 색: 고리 위쪽(고리)과 바로 위쪽(옷걸이 몸·어깨)을 따로 잰다. 은색 고리 + 검은 어깨 같은 옷걸이도 있다
  const colors = [medianColor(a, W, top, anchor.cut)].filter(Boolean);   // 고리 색 하나만 (넓히면 옷의 어두운 그늘까지 지워져서 구멍이 난다)
  const body = medianColor(a, W, Math.round(anchor.cut + H * 0.2), Math.round(anchor.cut + H * 0.55));
  if (!body) return;
  const far = (c) => Math.hypot(c[0] - body[0], c[1] - body[1], c[2] - body[2]) >= 45;   // 옷과 아주 비슷한 색의 옷걸이는 안 보이니 그대로
  const hangers = colors.filter(far).map((c) => ({ c, chroma: Math.max(...c) - Math.min(...c) }));
  if (!hangers.length) return;
  const chroma = (i) => Math.max(a[i], a[i + 1], a[i + 2]) - Math.min(a[i], a[i + 1], a[i + 2]);
  // 옷걸이 = 어느 옷걸이 색에 가깝고(70 이내), 옷 색보다 확실히 그쪽이며, 그 색만큼 무채색인 픽셀. 갈색 안감 같은 옷의 어두운 부분은 남긴다
  const near = (i, d) => hangers.some((h) => dist(a, i, h.c) < d && dist(a, i, h.c) + 25 < dist(a, i, body) && chroma(i) <= h.chroma + 16);
  const isHanger = (i) => a[i + 3] > 40 && near(i, 70);
  const y1 = Math.min(H, Math.round(anchor.cut + H * (type === 'bottom' ? 0.05 : 0.14)));
  const REACH = Math.round(W * 0.12), ny = anchor.y ?? anchor.cut, hw = anchor.hw ?? 0, hd = anchor.hd ?? 0;
  const inHole = (X, y) => { if (hw <= 0 || y < ny - 2) return false; const t = (X - anchor.x) / hw; return Math.abs(t) < 1 && y < ny + hd * (1 - t * t); };   // 옷걸이 목 아래 목 구멍 안쪽만
  const gone = [];
  for (let y = anchor.cut; y < y1; y++) {
    for (let X = 0; X < W; X++) {
      const i = (y * W + X) * 4; if (!isHanger(i)) continue;
      let L = -1, R = -1;
      for (let k = 1; k <= REACH && X - k >= 0; k++) { const j = i - k * 4; if (a[j + 3] < 40) break; if (!isHanger(j)) { L = j; break; } }
      for (let k = 1; k <= REACH && X + k < W; k++) { const j = i + k * 4; if (a[j + 3] < 40) break; if (!isHanger(j)) { R = j; break; } }
      gone.push(y * W + X);
      if (L >= 0 && R >= 0 && inHole(X, y)) { for (let ch = 0; ch < 3; ch++) a[i + ch] = (a[L + ch] + a[R + ch]) >> 1; a[i + 3] = 255; }   // 목 구멍 안(뒷깃 안쪽)은 옷 색으로
      else a[i + 3] = 0;                                                                                                              // 그 밖에 보이던 옷걸이는 지운다
    }
  }
  // 지운 자리 둘레 2px 안의 흐린 가장자리(옛 옷걸이 테두리)도 지운다
  for (const p of gone) {
    const X0 = p % W, Y0 = (p / W) | 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const X = X0 + dx, y = Y0 + dy; if (X < 0 || y < 0 || X >= W || y >= H) continue;
      const i = (y * W + X) * 4; if (a[i + 3] > 0 && !inHole(X, y) && dist(a, i, body) > 45 && near(i, 110)) a[i + 3] = 0;
    }
  }
}

/** 덩어리 지우기: (x, y)와 비슷한 색(tol 이내)으로 이어진 픽셀을 지운다.
 *  누른 곳에서 사진 크기의 12%보다 멀리 번지면 옷과 이어진 덩어리로 보고 아무것도 안 지운다 (옷이 길게 파이는 사고 방지) */
function fillErase(a, W, H, e) {
  const sx = Math.round(e.x), sy = Math.round(e.y);
  if (sx < 0 || sy < 0 || sx >= W || sy >= H) return;
  const s = (sy * W + sx) * 4; if (a[s + 3] < 40) return;
  const seed = [a[s], a[s + 1], a[s + 2]], tol = e.tol ?? 42, max = W * H * 0.2, reach = Math.max(W, H) * 0.12;
  const cr = (i) => Math.max(a[i], a[i + 1], a[i + 2]) - Math.min(a[i], a[i + 1], a[i + 2]), seedC = cr(s);
  const far = (i) => dist(a, i, seed) + 2 * Math.abs(cr(i) - seedC) > tol;   // 밝기가 비슷해도 색이 섞인 정도가 다르면 다른 덩어리 (회색 옷걸이 ↔ 갈색 니트)
  const seen = new Uint8Array(W * H), q = [sy * W + sx], hit = [];
  while (q.length && hit.length < max) {
    const p = q.pop(); if (seen[p]) continue; seen[p] = 1;
    const i = p * 4; if (a[i + 3] < 40 || far(i)) continue;
    const X = p % W, Y = (p / W) | 0;
    if (Math.hypot(X - sx, Y - sy) > reach) return;   // 너무 멀리 번짐 → 지우지 않음
    hit.push(i);
    if (X > 0) q.push(p - 1); if (X < W - 1) q.push(p + 1); if (Y > 0) q.push(p - W); if (Y < H - 1) q.push(p + W);
  }
  if (hit.length >= max) return;
  for (const i of hit) a[i + 3] = 0;
}

/** 편집 적용 (크기는 그대로): 옷걸이 색 지우기 → cut 줄 위 지우기 → 지우개 자국 */
export function applyEdits(c, anchor, type = 'top', orig = null) {
  const W = c.width, H = c.height;
  const src = c.getContext('2d').getImageData(0, 0, W, H), a = src.data;
  const o = orig && orig.width === W && orig.height === H && (anchor.erase ?? []).some((e) => e.restore) ? orig.getContext('2d').getImageData(0, 0, W, H).data : null;
  if (anchor.eraseHanger !== false) eraseHanger(a, W, H, anchor, type);
  for (let y = 0; y < Math.min(H, anchor.cut); y++) for (let X = 0; X < W; X++) a[(y * W + X) * 4 + 3] = 0;
  for (const e of anchor.erase ?? []) {   // 편집기에서 지운 부분: 원(지우개) 또는 덩어리(누른 곳과 비슷한 색으로 이어진 부분)
    if (e.fill) { fillErase(a, W, H, e); continue; }
    if (e.restore && !o) continue;
    const r2 = e.r * e.r;
    for (let y = Math.max(0, Math.floor(e.y - e.r)); y < Math.min(H, Math.ceil(e.y + e.r)); y++)
      for (let X = Math.max(0, Math.floor(e.x - e.r)); X < Math.min(W, Math.ceil(e.x + e.r)); X++)
        if ((X - e.x) ** 2 + (y - e.y) ** 2 <= r2) {
          const i = (y * W + X) * 4;
          if (e.restore) { a[i] = o[i]; a[i + 1] = o[i + 1]; a[i + 2] = o[i + 2]; a[i + 3] = 255; }   // 되살리기: 원본 사진 그대로
          else a[i + 3] = 0;
        }
  }
  const out = document.createElement('canvas'); out.width = W; out.height = H; out.getContext('2d').putImageData(src, 0, 0);
  return out;
}

/** 앞판: 목 구멍(꼭짓점 바로 위 ~ 앞 목선 U자 안쪽)을 투명하게. 옷걸이가 이 구멍으로만 보인다 */
export function carveNeck(c, A) {
  const W = c.width, H = c.height, out = document.createElement('canvas'); out.width = W; out.height = H;
  const x = out.getContext('2d'); x.drawImage(c, 0, 0);
  const d = x.getImageData(0, 0, W, H), a = d.data, ny = A.y ?? A.cut, hw = A.hw ?? 0, hd = A.hd ?? 0;
  if (hw <= 0) return out;
  for (let X = Math.max(0, Math.floor(A.x - hw)); X <= Math.min(W - 1, Math.ceil(A.x + hw)); X++) {
    const t = (X - A.x) / hw, bottom = ny + hd * (1 - t * t);
    for (let y = Math.max(0, Math.floor(ny - hd * 0.6)); y < Math.min(H, bottom); y++) a[(y * W + X) * 4 + 3] = 0;   // 꼭짓점 바로 위부터 (모자 전체를 뚫으면 3D에서 갈라져 보인다)
  }
  x.putImageData(d, 0, 0);
  return out;
}

/** 편집 적용 + 빈 여백 자르기 → { canvas(뒤판·전체), front(목 구멍 뚫린 앞판), anchor(0~1 비율) } */
export function finish(c, anchor, type = 'top', orig = null) {
  const done = applyEdits(c, anchor, type, orig), W = done.width, H = done.height;
  const a = done.getContext('2d').getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let X = 0; X < W; X++) if (a[(y * W + X) * 4 + 3] > 16) { if (X < x0) x0 = X; if (X > x1) x1 = X; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const crop = (src) => { const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1; o.getContext('2d').drawImage(src, -x0, -y0); return o; };
  const out = crop(done), front = type === 'bottom' ? out : crop(carveNeck(done, anchor));
  // 뒤판: 목 구멍 둘레만 (목 구멍 안을 채우는 용도). 다른 곳까지 있으면 옷이 옆으로 돌 때 가장자리가 삐져나와 보인다
  let back = null;
  if (type !== 'bottom' && (anchor.hw ?? 0) > 0) {
    const m = document.createElement('canvas'); m.width = W; m.height = H; const mx = m.getContext('2d');
    mx.drawImage(done, 0, 0); mx.globalCompositeOperation = 'destination-in';
    const ny0 = anchor.y ?? anchor.cut, top0 = Math.max(0, ny0 - anchor.hd * 1.2); mx.fillRect(anchor.x - anchor.hw * 1.8, top0, anchor.hw * 3.6, ny0 + anchor.hd * 1.8 - top0);
    back = crop(m);
  }
  const ow = out.width, oh = out.height, ny = anchor.y ?? anchor.cut;
  // 어깨 폭: 꼭짓점에서 8% 내려온 줄의 폭 (옷걸이 크기를 맞춘다)
  const sy = Math.min(y1, Math.round(Math.max(y0, ny) + oh * 0.08));
  let sl = -1, sr = -1; for (let X = x0; X <= x1; X++) if (a[(sy * W + X) * 4 + 3] > 128) { if (sl < 0) sl = X; sr = X; }
  // 어깨 윗선: 꼭짓점에서 좌우로 dx만큼 간 곳의 옷 맨 윗줄이 꼭짓점보다 얼마나 아래인지 (양쪽 중 더 깊은 쪽)
  const top = (X) => { if (X < 0 || X >= W) return null; for (let y = Math.max(0, anchor.cut); y < H; y++) if (a[(y * W + X) * 4 + 3] > 128) return y; return null; };
  const shoulder = [];
  for (let k = 1; k <= 16; k++) {
    const dx = (k / 16) * ow * 0.5, tl = top(Math.round(anchor.x - dx)), tr = top(Math.round(anchor.x + dx));
    if (tl == null && tr == null) break;
    shoulder.push([dx / ow, (Math.max(tl ?? 0, tr ?? 0) - ny) / oh]);
  }
  return {
    canvas: out, front, back, box: { x: x0, y: y0, w: ow, h: oh },   // box: 누끼에서 옷을 잘라 낸 자리 (깊이 지도도 똑같이 자른다)
    anchor: { shoulder, x: (anchor.x - x0) / ow, y: Math.max(0, (type === 'bottom' ? anchor.cut : ny) - y0) / oh, l: (anchor.l - x0) / ow, r: (anchor.r - x0) / ow, sw: sl < 0 ? 1 : (sr - sl + 1) / ow },
  };
}

/** 누끼 딴 캔버스 한 장을 행거용으로: 앵커 추정(+편집 값) → 옷걸이 지우기 → 자르기 */
export function prepare(cutCanvas, type, edit, orig = null) {
  const anchor = edit ? { ...autoAnchor(cutCanvas, type), ...edit } : autoAnchor(cutCanvas, type);
  return finish(cutCanvas, anchor, type, orig);
}
