// 옷 한 벌을 쇠 옷걸이에 거는 3D 부품 (행거 화면·편집 화면 공용)
// 단위: three.js 1 = 1m, 여기 숫자는 cm (CM 곱해서 쓴다)
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const CM = 0.01;
export const WIRE = 0.14;           // 철사 반지름 (cm)
export const CURVE = 4.5;           // 옷 몸통이 뒤로 휘는 정도 (가장자리에서 cm)
export const LAYER = 0.4;           // 앞판·뒤판 사이 반 간격 (cm). 옷걸이는 이 사이에 들어간다 (넓으면 옆에서 볼 때 갈라져 보인다)
export const HOOK_X = 1.6;          // 고리 꼭대기가 고리 기둥에서 왼쪽으로 떨어진 거리 (cm)

export function wireMaterial(env) {
  return new THREE.MeshPhysicalMaterial({ color: 0xb4b8bd, metalness: 1, roughness: 0.3, envMap: env ?? null, envMapIntensity: 0.7 });   // 차분한 철사 색
}

function mesh(geo, mat, cast = true) { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; return m; }
const arc = (cx, cy, r, a0, a1, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
function tube(pts, mat, r = WIRE, closed = false) {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z = 0]) => new THREE.Vector3(x * CM, y * CM, z * CM)), closed, 'centripetal');
  return mesh(new THREE.TubeGeometry(curve, pts.length * 6, r * CM, 10, closed), mat);
}
export const BAR_R = 1.25;             // 봉 반지름 (cm)
const HOOK_R = BAR_R + WIRE + 0.12;    // 고리가 봉을 감싸는 반지름
const STEM = 3.0;                      // 봉 중심에서 고리 기둥 아래 끝까지 (cm)

/**
 * 봉에 걸린 고리. 원점 = 봉 중심. 고리 기둥은 봉 앞쪽(z = HOOK_R)으로 내려오고,
 * 그 위에서 봉을 앞→위→뒤로 감싼다. 옷은 이 기둥을 축으로 돈다(회전 고리).
 */
export function barHook(mat, stem = STEM) {
  const pts = [[0, -stem, HOOK_R], [0, -stem * 0.5, HOOK_R]];
  for (let i = 0; i <= 24; i++) { const t = (i / 24) * 215 * Math.PI / 180; pts.push([0, HOOK_R * Math.sin(t), HOOK_R * Math.cos(t)]); }
  return tube(pts, mat);
}

/** 상의 몸통: 원점 = 고리 기둥 아래 끝. 꼬임 2.8cm 아래가 어깨 꼭짓점(목). zAt(x) = 그 x에서 옷 뒤쪽 z */
function wireBody(mat, zAt, half, drop = 11.25) {
  const g = new THREE.Group();
  for (const ph of [0, Math.PI]) {                                  // 꼬인 목: 철사 두 가닥이 3바퀴 감긴다
    const pts = []; for (let i = 0; i <= 48; i++) { const t = i / 48, a = ph + t * Math.PI * 6; pts.push([0.16 * Math.cos(a), -2.8 * t, 0.16 * Math.sin(a)]); }
    g.add(tube(pts, mat, 0.12));
  }
  const k = half / 21, apex = -2.8;
  // 어깨 철사: 꼬임 아래에서 왼쪽 어깨 → 아래 바 → 오른쪽 어깨 → 다시 꼬임으로 (열린 선, 매듭 없이)
  const side = [[0.5, -0.5], [5, -2.4], [11, -5.2], [17, -8.2], [20.4, -9.9], [21.1, -10.7], [20.2, -11.2], [12, -11.25], [0, -11.25]].map(([x, y]) => [x * k, apex + y * (drop / 11.25)]);
  const path = [[-0.14, apex], ...side.slice().map(([x, y]) => [-x, y]), ...side.slice(0, -1).reverse(), [0.14, apex]].map(([x, y]) => [x, y, zAt(x)]);
  g.add(tube(path, mat, WIRE, false));
  g.userData.apex = apex;
  return g;
}

/** 하의 몸통: 원점 = 고리 기둥 아래 끝. 그 아래 1.2cm에 바, 바에 집게 두 개 */
function clipBody(mat, barW, clipX, zAt) {
  const g = new THREE.Group(), by = -1.2;
  g.add(tube([[0, 0], [0, by]], mat));
  const bar = mesh(new THREE.CylinderGeometry(0.28 * CM, 0.28 * CM, barW * CM, 16), mat); bar.rotation.z = Math.PI / 2; bar.position.y = by * CM; g.add(bar);
  for (const s of [-1, 1]) { const end = mesh(new THREE.SphereGeometry(0.42 * CM, 16, 10), mat); end.position.set(s * barW / 2 * CM, by * CM, 0); g.add(end); }
  for (const x of clipX) {
    const ring = mesh(new THREE.TorusGeometry(0.5 * CM, 0.12 * CM, 8, 20), mat); ring.rotation.y = Math.PI / 2; ring.position.set(x * CM, by * CM, 0); g.add(ring);
    const body = mesh(new RoundedBoxGeometry(2.6 * CM, 4.4 * CM, 0.9 * CM, 3, 0.35 * CM), mat);
    body.position.set(x * CM, (by - 2.9) * CM, (zAt(x) + 0.75) * CM); g.add(body);
  }
  g.userData.bar = by;
  return g;
}

/**
 * 다듬은 사진 → 옷 (그룹: 뒤판 = 사진 전체, 앞판 = 목 구멍을 뚫은 사진). 옷걸이는 둘 사이에 들어간다.
 * anchor는 0~1 비율 {x, y, l, r, sw}. 실제 크기: 상의 폭 54cm·하의 폭 44cm·길이 105cm 안에서 사진 비율대로.
 */

export const PUFF = 2.6;            // 옷 두께: 앞판은 앞으로, 등판은 뒤로 최대 이만큼 부푼다 (cm)
export const PUFF_R = 9;            // 옷 가장자리에서 이만큼(cm) 들어오면 최대 두께. 소매처럼 좁은 곳은 덜 부푼다
export const PUFF_TOP = 10;         // 목 꼭짓점에서 이만큼(cm) 내려와야 다 부푼다. 모자·깃·목 구멍 둘레는 납작하게 둬야 뒤판과 어긋나 깨져 보이지 않는다
export const HOOD_BACK = 1.4;        // 목 꼭짓점 위(모자·뒷깃)는 이만큼(cm) 뒤로 젖힌다. 모자는 뒷목에 붙어 있어서 옷걸이 목(철사)보다 뒤에 선다
export const HOOD_R = 4;            // 꼭짓점에서 이만큼(cm) 올라가며 다 젖힌다
export const DEPTH_CM = 6;          // 사진 깊이 지도(편집에서 저장)로 앞판에 주는 굴곡 (cm): 밝을수록 앞. 모자 테두리는 앞으로, 안쪽은 들어간다

/** 옷 모양(알파)을 격자 (cols+1)×(rows+1)로 줄여 가장자리까지 거리를 재고, 둥근 단면의 두께(cm)로 바꾼다. 격자 = PlaneGeometry 꼭짓점 순서 */
function puffField(src, cols, rows, cw, ch, topY) {
  const nx = cols + 1, ny = rows + 1, c = document.createElement('canvas'); c.width = nx; c.height = ny;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, nx, ny);
  const a = x.getImageData(0, 0, nx, ny).data, d = new Float32Array(nx * ny), dg = Math.hypot(cw, ch);
  for (let i = 0; i < d.length; i++) d[i] = a[i * 4 + 3] > 127 ? 1e9 : 0;
  const at = (X, Y) => (X < 0 || Y < 0 || X >= nx || Y >= ny ? 0 : d[Y * nx + X]);
  for (let Y = 0; Y < ny; Y++) for (let X = 0; X < nx; X++) { const i = Y * nx + X; if (d[i]) d[i] = Math.min(d[i], at(X - 1, Y) + cw, at(X, Y - 1) + ch, at(X - 1, Y - 1) + dg, at(X + 1, Y - 1) + dg); }
  for (let Y = ny - 1; Y >= 0; Y--) for (let X = nx - 1; X >= 0; X--) { const i = Y * nx + X; if (d[i]) d[i] = Math.min(d[i], at(X + 1, Y) + cw, at(X, Y + 1) + ch, at(X + 1, Y + 1) + dg, at(X - 1, Y + 1) + dg); }
  for (let i = 0; i < d.length; i++) {
    const t = Math.min(1, d[i] / PUFF_R), u = Math.max(0, Math.min(1, ((((i / nx) | 0) * ch) - topY) / PUFF_TOP));   // 목 꼭짓점 위(모자·깃)는 납작하게, 그 아래로 PUFF_TOP cm에 걸쳐 부푼다
    d[i] = PUFF * (1 - (1 - t) * (1 - t)) * u * u * (3 - 2 * u);
  }
  // 격자 계단(가장자리 톱니)을 펴려고 두 번 흐린다. 윤곽 밖으로 조금 번져도 그 픽셀은 투명이라 안 보인다
  const tmp = new Float32Array(d.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let Y = 0; Y < ny; Y++) for (let X = 0; X < nx; X++) { let s = 0, n = 0; for (let k = -2; k <= 2; k++) { const q = X + k; if (q >= 0 && q < nx) { s += d[Y * nx + q]; n++; } } tmp[Y * nx + X] = s / n; }
    for (let Y = 0; Y < ny; Y++) for (let X = 0; X < nx; X++) { let s = 0, n = 0; for (let k = -2; k <= 2; k++) { const q = Y + k; if (q >= 0 && q < ny) { s += tmp[q * nx + X]; n++; } } d[Y * nx + X] = s / n; }
  }
  return d;
}

/** 깊이 지도 → 앞판 굴곡(cm). 옷 안쪽 값으로 0~1 정규화하고, 가장자리로 갈수록 둥근 단면(puffField)을 따라 0으로 모은다 */
function depthField(depth, src, cols, rows, cw, ch) {
  const nx = cols + 1, ny = rows + 1, c = document.createElement('canvas'); c.width = nx; c.height = ny;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(depth, 0, 0, nx, ny);
  const dd = x.getImageData(0, 0, nx, ny).data, prof = puffField(src, cols, rows, cw, ch, -1e9), vals = [];
  for (let i = 0; i < prof.length; i++) if (prof[i] > 0.3) vals.push(dd[i * 4]);
  if (vals.length < 16) return null;
  vals.sort((p, q) => p - q);
  const lo = vals[(vals.length * 0.03) | 0], hi = vals[(vals.length * 0.97) | 0];
  for (let i = 0; i < prof.length; i++) prof[i] = (prof[i] / PUFF) * (0.8 + DEPTH_CM * Math.max(0, Math.min(1, (dd[i * 4] - lo) / Math.max(1, hi - lo))));
  return prof;
}

/** 등판 무늬: 사진을 흐리고 어둡게 (단추·로고가 뒤에 비치지 않게, 옷 색만). 윤곽은 사진 그대로 */
function rearOf(src) {
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d'), b = Math.max(4, Math.round(src.width / 60));
  x.filter = `blur(${b}px) brightness(.86)`; x.drawImage(src, 0, 0); x.filter = 'none';
  x.globalCompositeOperation = 'destination-in'; x.drawImage(src, 0, 0);
  return c;
}

export function garmentMesh(canvas, anchor, type, { front, back, depth } = {}) {
  const iw = canvas.width, ih = canvas.height;
  const maxW = type === 'bottom' ? 44 : 54, maxH = 105;
  const s = Math.min(maxW / iw, maxH / ih), w = iw * s, h = ih * s;
  const cols = Math.max(24, Math.min(96, Math.round(w / 0.45))), rows = Math.max(24, Math.min(200, Math.round(h / 0.45))), cw = w / cols, ch = h / rows;
  const topY = (anchor.y ?? 0) * h;                                     // 옷 맨 위에서 목 꼭짓점까지 (cm)
  const frontSrc = front ?? canvas;
  const dField = depth ? depthField(depth, frontSrc, cols, rows, cw, ch) : null;   // 깊이 지도가 있으면 모자 굴곡이 사진에서 나온다 (뒤로 젖히지 않는다)
  const bend = (fromTop) => {                                           // 상의: 꼭짓점 위는 뒤로 젖힘 (봉에 잘라 숨기지 않고 봉 뒤에 서 있게)
    const a = type === 'bottom' || dField ? 0 : Math.min(1, Math.max(0, (topY - fromTop) / HOOD_R));
    return -HOOD_BACK * a * a * (3 - 2 * a);
  };
  const plane = (src, dz, field = null, dir = 1) => {
    const tex = new THREE.CanvasTexture(src); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const geo = new THREE.PlaneGeometry(w * CM, h * CM, cols, rows), pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) / (w * CM / 2), fromTop = h / 2 - pos.getY(i) / CM;
      pos.setZ(i, (dz + (field ? dir * field[i] : 0) + bend(fromTop) - CURVE * x * x) * CM);
    }
    geo.computeVertexNormals();
    const m = mesh(geo, new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, roughness: 1, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.14 }));
    return m;
  };
  const g = new THREE.Group();
  const frontField = dField ?? puffField(frontSrc, cols, rows, cw, ch, topY);   // 목 구멍 둘레도 가장자리라 깃처럼 안쪽으로 말린다
  const fr = plane(frontSrc, LAYER, frontField, 1);
  g.add(fr);
  const rearSrc = rearOf(canvas), rear = plane(rearSrc, -LAYER, puffField(canvas, cols, rows, cw, ch, topY), -1);   // 등판: 뒤로 부푼 몸통 (옆·뒤에서 두께가 보이게)
  rear.receiveShadow = false; g.add(rear);
  let bk = null;
  if (back) {                                                           // 뒤판은 목 구멍 둘레만 (위치·크기는 전체 사진 기준으로 맞춘다)
    bk = plane(canvas, -LAYER); bk.material.map.image = back; bk.material.map.needsUpdate = true;
    bk.receiveShadow = false; g.add(bk);
  }
  g.userData.size = { w, h };
  g.userData.shoulder = (anchor.shoulder ?? []).map(([dx, dy]) => [dx * w, dy * h]);   // cm
  g.userData.anchor = { x: (anchor.x - 0.5) * w, y: (0.5 - anchor.y) * h, l: (anchor.l - 0.5) * w, r: (anchor.r - 0.5) * w, sw: (anchor.sw ?? 1) * w };
  g.userData.zAt = (xcm) => { const t = Math.max(-1, Math.min(1, xcm / (w / 2))); return -CURVE * t * t; };   // 두 판 사이 가운데 면
  g.userData.puffAt = (xcm, ycm) => {                                   // 앞판이 그 자리(옷 가운데 기준 cm, 위가 +)에서 앞으로 부푼 정도
    const X = Math.round((xcm + w / 2) / cw), Y = Math.round((h / 2 - ycm) / ch);
    return X < 0 || Y < 0 || X > cols || Y > rows ? 0 : frontField[Y * (cols + 1) + X];
  };
  g.userData.layers = { back: bk, front: fr, rear };
  g.userData.rearSrc = rearSrc;
  return g;
}

/**
 * 옷 메시 g를 쇠 옷걸이에 걸어 봉에 단다. 반환 root의 원점 = 봉 중심(봉은 x축 방향).
 * root.userData.swivel.rotation.y 를 바꾸면 고리는 봉에 걸린 채 옷만 돈다.
 */
export function hangOnBar(g, type, mat) {
  const root = new THREE.Group(), an = g.userData.anchor, zAt = g.userData.zAt;
  // 상의 꼭짓점 위로 올라온 부분(모자·뒷깃)이 봉에 닿으면 옷걸이 목을 그만큼 늘린다: 옷 맨 위가 봉 아래에 오게 (봉이 옷을 뚫고 지나가 보이지 않게)
  const drop = type === 'bottom' ? 0 : Math.max(0, g.userData.size.h / 2 - an.y - (STEM + 2.8) + BAR_R + 0.6), stem = STEM + drop;
  root.add(barHook(mat, stem));
  const swivel = new THREE.Group(); swivel.position.set(0, -stem * CM, HOOK_R * CM); root.add(swivel);
  let body;
  if (type === 'bottom') {
    const cx = (an.l + an.r) / 2, waist = Math.max(8, an.r - an.l);
    const puff = g.userData.puffAt ?? (() => 0);
    body = clipBody(mat, Math.max(30, waist + 5), [-(waist / 2 - 2), waist / 2 - 2], (x) => zAt(cx + x) + LAYER + puff(cx + x, an.y - 2.2));   // 집게는 (부푼) 앞판 앞에서 문다
    g.position.set(-cx * CM, (body.userData.bar - 2.9 - an.y) * CM, 0);   // 허리선이 집게 아래쪽에 물리게
  } else {
    const half = Math.max(11, Math.min(21, an.sw * 0.44));          // 어깨가 좁은 옷이면 옷걸이도 작게
    // 옷걸이 어깨가 옷 윗선보다 1.2cm 안쪽으로 지나가게 기울기를 맞춘다 (철사가 옷 밖으로 안 보이게)
    let drop = 0.6 * 11.25 + 0.4 * 11.25 * (half / 21);
    for (const [dx, dy] of g.userData.shoulder) if (dx >= half * 0.2 && dx <= half) drop = Math.max(drop, ((dy + 1.2) * half) / dx);
    drop = Math.min(drop, 24);
    body = wireBody(mat, (x) => zAt(an.x + x), half, drop);           // 앞판과 뒤판 사이
    g.position.set(-an.x * CM, (body.userData.apex - an.y) * CM, 0);         // 편집에서 찍은 목 꼭짓점 = 옷걸이 꼭짓점
  }
  swivel.add(body, g);
  root.userData = { swivel, garment: g, drop };
  return root;
}
