// ERP 옷 사진 편집: 자동 누끼 → 사람이 손보기 → 저장하면 손님 사이트 3D 행거에 쇠 옷걸이로 걸린다
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { cutout } from './cutout.js';
import { autoAnchor, applyEdits, finish } from './garment.js';
import { depthOf, cropDepth } from './depth.js';
import { CM, wireMaterial, garmentMesh, hangOnBar } from './hang3d.js';
import { erp } from '../erp/client';

const BUCKET = 'garments';

const $ = (s) => document.querySelector(s);
const ed = $('#ed'), ex = ed.getContext('2d');
const st = { src: null, type: 'top', anchor: null, erase: [], mode: 'move', id: null, shown: null, eh: true, depth: null, depthJob: null };
const status = (t) => { $('#status').textContent = t; window.__status = t; };
window.__st = st;

/* ---------- 사진 넣기 ---------- */
// 깊이 지도: 누끼가 나오면 뒤에서 한 번 만든다 (옷 모양 편집과 상관없이 같은 사진이면 그대로). 다 되면 3D 미리보기에 굴곡이 생긴다
function startDepth() {
  const src = st.src; st.depth = null;
  st.depthJob = depthOf(src).then((d) => { if (st.src === src) { st.depth = d; schedule3d(); } return d; })
    .catch((e) => { console.warn('depth', e); return null; });   // 깊이가 없어도 저장은 된다 (테두리만 부푼 옷)
}
async function loadImage(blobOrUrl, opts = {}) {
  try {
    status('사진 여는 중…');
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.src = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
    await img.decode();
    status('누끼 따는 중… (처음 한 번은 모델을 받느라 30초쯤 걸려요)');
    const c = await cutout(img, (p, m) => status(`${m} ${(p * 100) | 0}%`));
    st.orig = document.createElement('canvas'); st.orig.width = c.width; st.orig.height = c.height;   // 되살리기용 원본 (누끼와 같은 크기, 흰 바탕)
    { const ox = st.orig.getContext('2d'); ox.fillStyle = '#fff'; ox.fillRect(0, 0, c.width, c.height); ox.drawImage(img, 0, 0, c.width, c.height); }
    st.src = c; zoom2d = 1; st.id = null; st.erase = []; clearHistory(); startDepth();
    if (opts.type) setType(opts.type, false);
    st.anchor = autoAnchor(c, st.type);
    status('누끼 완료. 손볼 곳을 고치고 ‘저장’을 눌러요.');
    $('#auto').disabled = false; $('#save').disabled = !canSave;
    redraw(true);
  } catch (e) {
    console.error(e); status('이 사진은 열 수 없어요. 사진을 저장한 뒤 파일로 올려 주세요.');
  }
}
const drop = $('#drop');
drop.addEventListener('click', () => $('#file').click());
$('#file').addEventListener('change', (e) => e.target.files[0] && loadImage(e.target.files[0]));
addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
addEventListener('dragleave', () => drop.classList.remove('over'));
addEventListener('drop', async (e) => {
  e.preventDefault(); drop.classList.remove('over');
  const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
  if (f) return loadImage(f);
  const url = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
  if (url) { try { const r = await fetch(url); if (!r.ok) throw 0; loadImage(await r.blob()); } catch { status('이 사이트 사진은 바로 못 가져와요. 사진을 저장하거나 복사(⌘C)해서 붙여 넣어 주세요.'); } }
});
addEventListener('paste', (e) => {
  const it = [...(e.clipboardData?.items ?? [])].find((x) => x.type.startsWith('image/'));
  if (it) { e.preventDefault(); loadImage(it.getAsFile()); }
});
$('#fromProduct').addEventListener('click', async () => {   // 시트·ERP에 적힌 상품 사진 주소로
  if (!product?.image_url) return;
  try { const r = await fetch(product.image_url); if (!r.ok) throw 0; loadImage(await r.blob()); }
  catch { status('이 주소의 사진은 바로 못 가져와요. 사진을 저장하거나 복사(⌘C)해서 붙여 넣어 주세요.'); }
});

/* ---------- 종류·모드 ---------- */
function seg(el, v) { el.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v))); }
function setType(t, re = true) {
  st.type = t; seg($('#type'), t);
  if (re && st.src) { st.anchor = autoAnchor(st.src, t); redraw(true); }
}
$('#type').addEventListener('click', (e) => { const v = e.target.dataset.v; if (v && v !== st.type) { remember(); setType(v); } });
$('#mode').addEventListener('click', (e) => {
  if (!e.target.dataset.v) return; st.mode = e.target.dataset.v; seg($('#mode'), st.mode);
  $('#modehint').textContent = st.mode === 'restore' ? 'AI가 잘못 지운 곳(소매·단추 등)을 문지르면 원본 사진에서 되살아나요. 흐리게 보이는 원본을 보고 칠해요.' : st.mode === 'fill' ? '남은 옷걸이 조각을 한 번 누르면 비슷한 색으로 이어진 덩어리가 지워져요.' : st.mode === 'erase' ? '남은 옷걸이 조각이나 그림자를 문질러 지워요.' : '빨간 점선 위는 지워져요. 빨간 점 = 옷걸이 목, 파란 점 = 목 구멍 폭·깊이 (옷걸이는 이 구멍으로만 보여요).';
  ed.style.cursor = st.mode === 'move' ? 'default' : 'crosshair';
});
$('#eh').addEventListener('change', () => { if (!st.src) return; remember(); st.eh = $('#eh').checked; redraw(true); });
$('#auto').addEventListener('click', () => { if (st.src) { remember(); st.anchor = autoAnchor(st.src, st.type); st.erase = []; redraw(true); } });

/* ---------- 되돌리기 / 다시하기 (⌘Z · ⇧⌘Z · Ctrl+Z · Ctrl+Y) ---------- */
const past = [], future = [];
const snap = () => JSON.stringify({ anchor: st.anchor, erase: st.erase, type: st.type, eh: st.eh });
function remember() { if (!st.src) return; past.push(snap()); if (past.length > 300) past.shift(); future.length = 0; undoButtons(); }
function forgetIfSame() { if (past.length && past[past.length - 1] === snap()) { past.pop(); undoButtons(); } }   // 아무것도 안 바뀐 동작은 기록하지 않는다
function restore(json) { const o = JSON.parse(json); st.anchor = o.anchor; st.erase = o.erase; st.type = o.type; seg($('#type'), o.type); st.eh = o.eh; $('#eh').checked = o.eh; redraw(true); }
function undo() { if (!past.length) return; future.push(snap()); restore(past.pop()); undoButtons(); status('되돌렸어요'); }
function redo() { if (!future.length) return; past.push(snap()); restore(future.pop()); undoButtons(); status('다시 했어요'); }
function clearHistory() { past.length = 0; future.length = 0; undoButtons(); }
function undoButtons() { $('#undo').disabled = !past.length; $('#redo').disabled = !future.length; }
$('#undo').addEventListener('click', undo);
$('#redo').addEventListener('click', redo);
addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) && e.target.type !== 'checkbox' && e.target.type !== 'range') return;   // 이름·가격 칸에서는 글자 되돌리기
  const k = e.key.toLowerCase();
  if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
});
window.__undo = { undo, redo, past, future };

/* ---------- 편집 캔버스 ---------- */
const edit = () => ({ ...st.anchor, erase: st.erase, eraseHanger: st.eh });
let scale = 1;
function firstRow(c) {
  const W = c.width, a = c.getContext('2d').getImageData(0, 0, W, c.height).data;
  for (let y = 0; y < c.height; y++) for (let X = 0; X < W; X++) if (a[(y * W + X) * 4 + 3] > 128) return y;
  return 0;
}
function redraw(full) {
  if (!st.src) return;
  $('#empty').style.display = 'none';
  const W = st.src.width, H = st.src.height;
  if (ed.width !== W || ed.height !== H) { ed.width = W; ed.height = H; }
  if (full || !st.shown) { st.anchor.hookRows = st.anchor.cut - firstRow(st.src); st.shown = applyEdits(st.src, edit(), st.type, st.orig); schedule3d(); }
  fit();
  scale = ed.getBoundingClientRect().width / W || 1;
  ex.clearRect(0, 0, W, H);
  if ($('#showorig').checked) { ex.globalAlpha = 0.28; ex.drawImage(st.orig ?? st.src, 0, 0); ex.globalAlpha = 1; }   // 원본을 흐리게 깔아 지워진 곳이 보이게
  ex.drawImage(st.shown, 0, 0);
  const A = st.anchor, u = 1 / scale;                                     // 화면 1px = 이미지 u px
  // 자르는 선
  ex.save(); ex.strokeStyle = '#e5322d'; ex.lineWidth = 2 * u; ex.setLineDash([8 * u, 6 * u]);
  ex.beginPath(); ex.moveTo(0, A.cut); ex.lineTo(W, A.cut); ex.stroke(); ex.restore();
  ex.fillStyle = '#e5322d'; ex.font = `${12 * u}px -apple-system,sans-serif`; ex.fillText('이 선 위는 지워요', 8 * u, A.cut - 6 * u);
  // 옷걸이 그림 (cm → 이미지 px)
  const bb = bbox(st.shown), pxcm = Math.max(bb.w / (st.type === 'bottom' ? 44 : 54), bb.h / 105) || 1;
  ex.save(); ex.strokeStyle = 'rgba(90,96,104,.95)'; ex.lineWidth = 2.2 * u; ex.lineCap = 'round';
  if (st.type === 'bottom') {
    const y = A.cut - 2.9 * pxcm + 1.6 * pxcm, cx = (A.l + A.r) / 2, bw = Math.max(30 * pxcm, A.r - A.l + 5 * pxcm);
    ex.beginPath(); ex.moveTo(cx - bw / 2, y - 1.6 * pxcm); ex.lineTo(cx + bw / 2, y - 1.6 * pxcm); ex.stroke();
    const rail = y - 1.6 * pxcm - 4.2 * pxcm;                                  // 집게 바 → 고리 기둥 → 봉
    ex.beginPath(); ex.moveTo(cx, y - 1.6 * pxcm); ex.lineTo(cx, rail); ex.stroke();
    ex.lineWidth = 2.5 * pxcm; ex.strokeStyle = 'rgba(120,126,132,.55)'; ex.beginPath(); ex.moveTo(cx - 9 * pxcm, rail); ex.lineTo(cx + 9 * pxcm, rail); ex.stroke();
    for (const x of [A.l + 2 * pxcm, A.r - 2 * pxcm]) { ex.strokeRect(x - 1.3 * pxcm, y - 1.6 * pxcm, 2.6 * pxcm, 4.4 * pxcm); }
  } else {
    const sw = (window.__prep?.anchor?.sw ?? 0.8) * bb.w / pxcm, half = Math.max(11, Math.min(21, sw * 0.44)) * pxcm, ax = A.x, ay = A.y ?? A.cut;
    // 목 구멍: 이 안에서만 옷걸이가 보이고, 밖은 앞판이 옷걸이를 가린다
    if (A.hw > 0) {
      ex.save(); ex.beginPath(); ex.moveTo(ax - A.hw, A.cut);
      for (let i = 0; i <= 24; i++) { const t = -1 + (2 * i) / 24; ex.lineTo(ax + t * A.hw, ay + A.hd * (1 - t * t)); }
      ex.lineTo(ax + A.hw, A.cut); ex.closePath();
      ex.fillStyle = 'rgba(16,152,209,.13)'; ex.fill(); ex.strokeStyle = '#1098d1'; ex.lineWidth = 1.6 * u; ex.setLineDash([4 * u, 3 * u]); ex.stroke(); ex.restore();
      ex.save(); ex.fillStyle = '#1098d1'; ex.font = `${12 * u}px -apple-system,sans-serif`; ex.fillText('목 구멍', ax + A.hw + 8 * u, ay + A.hd * 0.6); ex.restore();
    }
    ex.setLineDash([5 * u, 4 * u]);
    ex.beginPath(); ex.moveTo(ax - half, ay + 10.7 * pxcm); ex.lineTo(ax, ay); ex.lineTo(ax + half, ay + 10.7 * pxcm); ex.lineTo(ax - half, ay + 10.7 * pxcm); ex.stroke();
    ex.setLineDash([]);
    const rail = ay - (2.8 + 3.0) * pxcm;                                      // 꼭짓점 → 꼬임 → 고리 기둥 → 봉
    ex.beginPath(); ex.moveTo(ax, ay); ex.lineTo(ax, rail); ex.stroke();
    ex.lineWidth = 2.5 * pxcm; ex.strokeStyle = 'rgba(120,126,132,.55)'; ex.beginPath(); ex.moveTo(ax - 9 * pxcm, rail); ex.lineTo(ax + 9 * pxcm, rail); ex.stroke();
  }
  ex.restore();
  // 지우개·되살리기 붓 크기
  if (brushAt && (st.mode === 'erase' || st.mode === 'restore')) {
    ex.save(); ex.beginPath(); ex.arc(brushAt.x, brushAt.y, Number($('#brush').value) * u, 0, 7);
    ex.lineWidth = 1.5 * u; ex.strokeStyle = st.mode === 'restore' ? '#1a8f3c' : '#e5322d'; ex.setLineDash([4 * u, 3 * u]); ex.stroke(); ex.restore();
  }
  // 손잡이
  for (const h of handles()) { ex.beginPath(); ex.arc(h.x, h.y, (h.k === 'neck' || !h.c ? 8 : 6.5) * u, 0, 7); ex.fillStyle = '#fff'; ex.fill(); ex.lineWidth = 3 * u; ex.strokeStyle = h.c ?? '#e5322d'; ex.stroke(); }
}
function same(c1, c2) {   // 덩어리 지우기가 아무것도 안 지웠는지
  if (!c1 || !c2 || c1.width !== c2.width) return false;
  const a = c1.getContext('2d').getImageData(0, 0, c1.width, c1.height).data, b = c2.getContext('2d').getImageData(0, 0, c2.width, c2.height).data;
  for (let i = 3; i < a.length; i += 4) if (a[i] !== b[i]) return false;
  return true;
}
function bbox(c) {
  const W = c.width, H = c.height, a = c.getContext('2d').getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let y = 0; y < H; y += 2) for (let X = 0; X < W; X += 2) if (a[(y * W + X) * 4 + 3] > 128) { if (X < x0) x0 = X; if (X > x1) x1 = X; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}
const handles = () => {
  const A = st.anchor;
  if (st.type === 'bottom') return [{ k: 'l', x: A.l, y: A.cut }, { k: 'r', x: A.r, y: A.cut }];
  const ny = A.y ?? A.cut;
  return [{ k: 'neck', x: A.x, y: ny, c: '#e5322d' }, { k: 'hw', x: A.x + (A.hw ?? 0), y: ny, c: '#1098d1' }, { k: 'hd', x: A.x, y: ny + (A.hd ?? 0), c: '#1098d1' }];
};
function toImg(e) { const r = ed.getBoundingClientRect(); scale = r.width / ed.width; return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale }; }
let drag = null;
ed.addEventListener('pointerdown', (e) => {
  if (!st.src) return; ed.setPointerCapture(e.pointerId);
  const p = toImg(e), u = 1 / scale;
  if (st.mode === 'fill') {
    remember(); const before = st.shown; st.erase.push({ fill: 1, x: Math.round(p.x), y: Math.round(p.y), tol: 42 }); redraw(true);
    if (same(before, st.shown)) { st.erase.pop(); past.pop(); undoButtons(); redraw(true); status('이 부분은 옷과 이어져 있어서 덩어리로는 못 지워요. 지우개로 문질러 주세요.'); }
    return;
  }
  if (st.mode === 'erase' || st.mode === 'restore') { remember(); drag = { erase: true, n: 0 }; paint(p); return; }
  const h = handles().find((h) => Math.hypot(h.x - p.x, h.y - p.y) < 16 * u);
  if (h) { remember(); drag = { k: h.k }; }
  else if (Math.abs(p.y - st.anchor.cut) < 12 * u) { remember(); drag = { k: 'cut' }; }
});
ed.addEventListener('pointermove', (e) => {
  if (!st.src) return;
  const p = toImg(e), u = 1 / scale;
  brushAt = p; if (!drag && (st.mode === 'erase' || st.mode === 'restore')) redraw(false);
  if (!drag) { if (st.mode === 'move') ed.style.cursor = handles().some((h) => Math.hypot(h.x - p.x, h.y - p.y) < 16 * u) ? 'grab' : Math.abs(p.y - st.anchor.cut) < 12 * u ? 'ns-resize' : 'default'; return; }
  if (drag.erase) return paint(p);
  const A = st.anchor, W = st.src.width, H = st.src.height;
  const clampY = (y) => Math.round(Math.max(0, Math.min(H - 10, y)));
  if (drag.k === 'cut') { A.cut = clampY(p.y); if (A.y != null && A.y < A.cut) A.y = A.cut; }
  else if (drag.k === 'neck') { A.x = Math.max(0, Math.min(W, p.x)); A.y = Math.max(A.cut, clampY(p.y)); }   // 옷걸이 꼭짓점 (모자 아래 목까지 내릴 수 있다)
  else if (drag.k === 'hw') A.hw = Math.round(Math.max(4, Math.abs(p.x - A.x)));
  else if (drag.k === 'hd') A.hd = Math.round(Math.max(2, p.y - (A.y ?? A.cut)));
  else { A[drag.k] = Math.max(0, Math.min(W, p.x)); A.cut = clampY(p.y); }
  redraw(false);
});
ed.addEventListener('pointerup', () => { if (!drag) return; drag = null; forgetIfSame(); redraw(true); });
function paint(p) {
  const r = Number($('#brush').value) / scale;
  const last = st.erase[st.erase.length - 1];
  if (drag.n && last && Math.hypot(last.x - p.x, last.y - p.y) < r * 0.4) return;
  st.erase.push({ x: Math.round(p.x), y: Math.round(p.y), r: Math.round(r), ...(st.mode === 'restore' ? { restore: 1 } : {}) }); drag.n++;
  st.shown = applyEdits(st.src, edit(), st.type, st.orig); redraw(false);
}
addEventListener('resize', () => redraw(false));
ed.addEventListener('pointerleave', () => { brushAt = null; redraw(false); });

/* ---------- 확대·축소 (세밀하게 고칠 때) ---------- */
let zoom2d = 1, brushAt = null;
function fit() {   // 화면에 맞춘 크기 × 확대 배율
  if (!st.src) return;
  const box = $('#stage2d'), W = st.src.width, H = st.src.height;
  const base = Math.min((box.clientWidth - 40) / W, (box.clientHeight - 80) / H);
  ed.style.width = `${Math.round(W * base * zoom2d)}px`; ed.style.height = `${Math.round(H * base * zoom2d)}px`;
  $('#zv').textContent = zoom2d === 1 ? '맞춤' : `${Math.round(zoom2d * 100)}%`;
}
const setZoom = (z) => { zoom2d = Math.max(0.5, Math.min(6, z)); redraw(false); };
$('#zin').addEventListener('click', () => setZoom(zoom2d * 1.5));
$('#zout').addEventListener('click', () => setZoom(zoom2d / 1.5));
$('#zfit').addEventListener('click', () => setZoom(1));
$('#showorig').addEventListener('change', () => redraw(false));
$('#stage2d').addEventListener('wheel', (e) => { if (!(e.ctrlKey || e.metaKey) || !st.src) return; e.preventDefault(); setZoom(zoom2d * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); }, { passive: false });   // ⌘/Ctrl + 휠, 트랙패드 핀치

/* ---------- 3D 미리보기 ---------- */
const box = $('#prev');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
box.append(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xf3f1ee);
const ENV = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.add(new THREE.HemisphereLight(0xffffff, 0xe6dfd4, 1.55));
const sun = new THREE.DirectionalLight(0xf6f8ff, 2.2); sun.position.set(-1.3, 1.5, 1.8); scene.add(sun);
const wire = wireMaterial(ENV);
const bar = new THREE.Mesh(new THREE.CylinderGeometry(1.25 * CM, 1.25 * CM, 0.5, 48), new THREE.MeshPhysicalMaterial({ color: 0x9a9ea3, metalness: 1, roughness: 0.34, envMap: ENV, envMapIntensity: 0.55 }));
bar.rotation.z = Math.PI / 2; scene.add(bar);   // 봉 중심 = 원점
const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 20);
let rig = null, yaw = 0.35, timer = 0, zoom = false;
function size() { const w = box.clientWidth, h = box.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', size); size();
function schedule3d() { clearTimeout(timer); timer = setTimeout(build3d, 120); }
function build3d() {
  if (!st.src) return;
  const prep = finish(st.src, edit(), st.type, st.orig); if (!prep) return;
  if (rig) { scene.remove(rig); rig.traverse((o) => { o.geometry?.dispose(); }); }
  const g = garmentMesh(prep.canvas, prep.anchor, st.type, { front: prep.front, back: prep.back, depth: st.depth ? cropDepth(st.depth, prep.box, st.src.width) : null });
  rig = hangOnBar(g, st.type, wire); scene.add(rig); rig.userData.swivel.rotation.y = yaw; rig.updateMatrixWorld(true);
  const { h } = g.userData.size, foot = g.localToWorld(new THREE.Vector3(0, -h * CM / 2, 0));
  const top = 0.03, bottom = foot.y;   // 봉 위 ~ 옷 밑단
  const neck = rig.userData.swivel.localToWorld(new THREE.Vector3(0, -2.8 * CM, 0));
  const cy = zoom ? neck.y + 0.02 : (top + bottom) / 2, half = zoom ? 0.13 : (top - bottom) / 2 + 0.06;   // 더블클릭: 목 부분 확대
  const dist = Math.max(half / Math.tan(THREE.MathUtils.degToRad(15)), (half * 0.9) / (Math.tan(THREE.MathUtils.degToRad(15)) * camera.aspect));
  camera.position.set(0, cy + 0.04, dist); camera.lookAt(0, cy, 0);
  window.__prep = { w: prep.canvas.width, h: prep.canvas.height, anchor: prep.anchor };
}
let spin = null;
box.addEventListener('pointerdown', (e) => { spin = e.clientX; box.setPointerCapture(e.pointerId); });
box.addEventListener('pointermove', (e) => { if (spin !== null) { yaw += (e.clientX - spin) / 160; spin = e.clientX; } });
box.addEventListener('pointerup', () => (spin = null));
box.addEventListener('dblclick', () => { zoom = !zoom; build3d(); });
window.__zoom = (v) => { zoom = v; build3d(); };
(function frame() { if (rig) rig.userData.swivel.rotation.y = yaw; renderer.render(scene, camera); requestAnimationFrame(frame); })();   // 고리는 봉에 걸린 채 옷만 돈다

/* ---------- 저장: Supabase 저장소(garments) + 상품 사진 묶음 ---------- */
const toBlob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q));
async function blobToCanvas(b) {
  const bmp = await createImageBitmap(b);
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0);
  return c;
}
const publicUrl = (path) => erp.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
async function fetchCanvas(path) { const r = await fetch(publicUrl(path), { cache: 'no-store' }); if (!r.ok) throw new Error('저장된 사진을 못 불러왔어요'); return blobToCanvas(await r.blob()); }
function scaled(c, max) {   // 손님 사이트용은 긴 쪽 max px로
  const k = Math.min(1, max / Math.max(c.width, c.height)); if (k === 1) return c;
  const o = document.createElement('canvas'); o.width = Math.round(c.width * k); o.height = Math.round(c.height * k);
  const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, o.width, o.height); return o;
}

$('#save').addEventListener('click', async () => {
  if (!st.src || !product) return;
  $('#save').disabled = true; status('저장하는 중…');
  try {
    const prep = finish(st.src, edit(), st.type, st.orig);
    if (!prep) throw new Error('남은 옷이 없어요. 지운 부분을 되돌려 주세요.');
    if (!st.depth && st.depthJob) { status('입체(깊이) 만드는 중… (처음 한 번은 모델을 받느라 조금 걸려요)'); await st.depthJob; status('저장하는 중…'); }
    const depth = st.depth ? cropDepth(st.depth, prep.box, st.src.width) : null;
    const v = Date.now(), photo = { v, anchor: prep.anchor, edit: edit(), back: null };
    const files = { full: [scaled(prep.canvas, 1400), 'image/webp'], front: [scaled(prep.front, 1400), 'image/webp'], back: prep.back ? [scaled(prep.back, 1400), 'image/webp'] : null, depth: depth ? [depth, 'image/webp'] : null, cut: [st.src, 'image/webp'], orig: st.orig ? [st.orig, 'image/jpeg'] : null };
    for (const [k, f] of Object.entries(files)) {
      if (!f) continue;
      const blob = await toBlob(f[0], f[1], f[1] === 'image/jpeg' ? 0.9 : 0.92);
      const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/jpeg' ? 'jpg' : 'png';   // webp를 못 만드는 브라우저는 png
      const path = `${product.id}/${v}-${k}.${ext}`;
      const { error } = await erp.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: false, cacheControl: '31536000' });   // 매번 새 이름이라 덮어쓰기 없음
      if (error) throw error;
      photo[k] = path;
    }
    const { error } = await erp.rpc('erp_set_photo', { p_product: product.id, p_type: st.type, p_photo: photo });
    if (error) throw error;
    const old = product.photo; product.photo = photo; product.garment_type = st.type;
    const stale = old ? ['full', 'front', 'back', 'depth', 'cut', 'orig'].map((k) => old[k]).filter((x) => x && !Object.values(photo).includes(x)) : [];
    if (stale.length) await erp.storage.from(BUCKET).remove(stale);   // 예전 사진 정리 (실패해도 저장은 된 것)
    status('저장했어요. 손님 사이트 행거에 바로 걸려요.');
  } catch (e) {
    console.error(e);
    const m = String(e?.message || e);
    status(!canSave || m.includes('forbidden') ? '사진 저장 권한이 없어요. owner에게 직원 화면에서 \u2018사진 편집\u2019을 켜 달라고 해 주세요.' : `저장하지 못했어요: ${m}`);   // 권한이 있는데 실패하면 실제 이유를 보여 준다
  } finally { $('#save').disabled = !st.src || !canSave; }
});

/* ---------- 상품 불러오기 ---------- */
const pid = new URLSearchParams(location.search).get('product');
let product = null, canSave = true;
async function boot() {
  const { data: { session } } = await erp.auth.getSession();
  if (!session) { $('#pname').textContent = 'ERP 로그인이 필요해요'; status(''); $('#need-login').hidden = false; return; }
  if (!pid) { $('#pname').textContent = '상품을 고르지 않았어요'; status('ERP 상품 화면에서 ‘사진 편집’을 눌러 들어와 주세요.'); return; }
  const me = (await erp.rpc('erp_me')).data;
  canSave = !!me?.can_photo;
  if (!canSave) $('#no-perm').hidden = false;
  const { data, error } = await erp.from('products').select('id, name, image_url, garment_type, photo').eq('id', pid).maybeSingle();
  if (error || !data) { $('#pname').textContent = '상품을 찾지 못했어요'; status(error ? error.message : ''); return; }
  product = data; $('#pname').textContent = `${data.name} · ${data.id}`; document.title = `${data.name} · 옷 사진 편집`;
  setType(data.garment_type === 'bottom' ? 'bottom' : 'top', false);
  $('#fromProduct').hidden = !data.image_url;
  if (data.photo?.cut) {   // 저장해 둔 편집을 이어서
    try {
      status('저장된 사진 불러오는 중…');
      st.src = await fetchCanvas(data.photo.cut);
      st.orig = data.photo.orig ? await fetchCanvas(data.photo.orig) : null;
      if (st.orig && (st.orig.width !== st.src.width || st.orig.height !== st.src.height)) st.orig = null;
      startDepth();
      const ed = data.photo.edit ?? {};
      st.anchor = { ...autoAnchor(st.src, st.type), ...ed }; st.erase = ed.erase ?? []; st.eh = ed.eraseHanger !== false; $('#eh').checked = st.eh;
      zoom2d = 1; clearHistory(); $('#auto').disabled = false; $('#save').disabled = !canSave; redraw(true);
      status('저장된 사진이에요. 고친 뒤 ‘저장’을 눌러요. 새 사진을 넣으면 바꿀 수 있어요.');
    } catch (e) { status(String(e.message || e)); }
  } else status('사진을 넣어 주세요. 인터넷 사진을 복사(⌘C)해서 붙여 넣으면 돼요.');
}
boot();
window.__ready = true;
