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
export function barHook(mat) {
  const pts = [[0, -STEM, HOOK_R], [0, -STEM * 0.5, HOOK_R]];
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
/** 봉 위로 올라가는 부분(모자 등)은 봉 뒤로 넘어간 것처럼 숨긴다. renderer.localClippingEnabled = true 필요 */
export const RAIL_CLIP = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);

export function garmentMesh(canvas, anchor, type, { front, back } = {}) {
  const iw = canvas.width, ih = canvas.height;
  const maxW = type === 'bottom' ? 44 : 54, maxH = 105;
  const s = Math.min(maxW / iw, maxH / ih), w = iw * s, h = ih * s;
  const plane = (src, dz) => {
    const tex = new THREE.CanvasTexture(src); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const geo = new THREE.PlaneGeometry(w * CM, h * CM, 40, 1), pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i) / (w * CM / 2); pos.setZ(i, (dz - CURVE * x * x) * CM); }
    geo.computeVertexNormals();
    const m = mesh(geo, new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, roughness: 1, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.14, clippingPlanes: [RAIL_CLIP] }));
    return m;
  };
  const g = new THREE.Group();
  const fr = plane(front ?? canvas, LAYER);
  g.add(fr);
  let bk = null;
  if (back) {                                                           // 뒤판은 목 구멍 둘레만 (위치·크기는 전체 사진 기준으로 맞춘다)
    bk = plane(canvas, -LAYER); bk.material.map.image = back; bk.material.map.needsUpdate = true;
    bk.receiveShadow = false; g.add(bk);
  }
  g.userData.size = { w, h };
  g.userData.shoulder = (anchor.shoulder ?? []).map(([dx, dy]) => [dx * w, dy * h]);   // cm
  g.userData.anchor = { x: (anchor.x - 0.5) * w, y: (0.5 - anchor.y) * h, l: (anchor.l - 0.5) * w, r: (anchor.r - 0.5) * w, sw: (anchor.sw ?? 1) * w };
  g.userData.zAt = (xcm) => { const t = Math.max(-1, Math.min(1, xcm / (w / 2))); return -CURVE * t * t; };   // 두 판 사이 가운데 면
  g.userData.layers = { back: bk, front: fr };
  return g;
}

/**
 * 옷 메시 g를 쇠 옷걸이에 걸어 봉에 단다. 반환 root의 원점 = 봉 중심(봉은 x축 방향).
 * root.userData.swivel.rotation.y 를 바꾸면 고리는 봉에 걸린 채 옷만 돈다.
 */
export function hangOnBar(g, type, mat) {
  const root = new THREE.Group();
  root.add(barHook(mat));
  const swivel = new THREE.Group(); swivel.position.set(0, -STEM * CM, HOOK_R * CM); root.add(swivel);
  const an = g.userData.anchor, zAt = g.userData.zAt;
  let body;
  if (type === 'bottom') {
    const cx = (an.l + an.r) / 2, waist = Math.max(8, an.r - an.l);
    body = clipBody(mat, Math.max(30, waist + 5), [-(waist / 2 - 2), waist / 2 - 2], (x) => zAt(cx + x) + LAYER);   // 집게는 앞판 앞에서 문다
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
  root.userData = { swivel, garment: g };
  return root;
}
