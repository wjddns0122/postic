/* EGON HAUS — 3D 행거 (three.js)
   레일 화면의 행거마다 3D 장면 하나: 천장 와이어에 매단 스테인리스 봉에 회전 고리 쇠 옷걸이로 옷을 빽빽하게 건다.
   평소엔 옷이 옆으로 서 있고, 마우스를 대면(폰은 탭) 그 옷이 앞으로 돈다. 한 번 더 누르면 상품 화면.
   ERP 사진 편집에서 저장한 사진(앞판·뒤판 + 걸 자리)을 쓰고, 없으면 상품 사진을 그 자리에서 다듬는다.
   index.html의 일반 스크립트가 window.EGON3D.mount()로 붙인다. WebGL이 안 되면 ok:false → 2D 행거 그대로. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CM, wireMaterial, garmentMesh, hangOnBar } from './hang3d.js';
import { toCanvas, isTransparent, keyWhite, prepare } from './garment.js';

const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SMALL = matchMedia('(max-width: 600px)').matches;
const PITCH = 0.13;      // 옆으로 걸린 옷 간격 (m)
const YAW = -0.7;        // 평소 옷이 옆으로 돌아간 각도 (약 40°). 사진은 정면 한 장뿐이라 더 돌리면 지어낸 옆면이 보인다
const SPREAD = 0.12;     // 앞으로 돈 옷 오른쪽(뒤에 걸린 옷들)이 비켜나는 거리 (m)
const SPREAD_L = 0.25;   // 왼쪽(앞에 걸린 옷들)은 소매가 앞으로 돈 옷을 가리지 않게 더 비켜난다. 봉 끝(옷 너머 35cm) 안쪽
const NO_ANCHOR = { x: 0.5, y: 0, l: 0.3, r: 0.7, sw: 0.8 };

function webglOK() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
}

/* ---------- 사진 → 앞판·뒤판·걸 자리 (주소별로 한 번만) ---------- */
const prepCache = new Map();
function loadImage(url) {
  return new Promise((ok, no) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = no; im.src = url; });
}
function pale(src) {   // 감지 안 된 옷: 거의 흑백 + 살짝 흐리게 (무슨 옷인지는 보이게)
  if (!src) return null;
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d'); x.filter = 'grayscale(.6) contrast(.95)'; x.drawImage(src, 0, 0); x.filter = 'none';
  x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(246,245,242,.24)'; x.fillRect(0, 0, c.width, c.height);
  return c;
}
/** 사진이 없는 옷: 네모 카드 대신 옷 모양 실루엣 (상의 = 자켓, 하의 = 바지) + '사진 준비 중' */
function silhouette(type) {
  const W = 600, H = 760, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#ecebe7'); g.addColorStop(1, '#e1ded9');
  x.beginPath();
  if (type === 'bottom') {
    x.moveTo(170, 20); x.lineTo(430, 20); x.lineTo(470, 740); x.lineTo(330, 740); x.lineTo(300, 260); x.lineTo(270, 740); x.lineTo(130, 740);
  } else {
    x.moveTo(240, 40); x.lineTo(150, 72); x.lineTo(72, 112); x.lineTo(40, 520); x.lineTo(110, 532); x.lineTo(142, 250); x.lineTo(150, 700);
    x.lineTo(450, 700); x.lineTo(458, 250); x.lineTo(490, 532); x.lineTo(560, 520); x.lineTo(528, 112); x.lineTo(450, 72); x.lineTo(360, 40);
    x.quadraticCurveTo(300, 86, 240, 40);
  }
  x.closePath(); x.fillStyle = g; x.fill(); x.lineWidth = 3; x.strokeStyle = '#d3cfc8'; x.stroke();
  x.fillStyle = '#aaa59d'; x.font = '500 34px -apple-system, "Noto Sans KR", sans-serif'; x.textAlign = 'center'; x.fillText('사진 준비 중', 300, type === 'bottom' ? 150 : 420);
  const anchor = type === 'bottom' ? { x: 0.5, y: 20 / H, l: 170 / W, r: 430 / W, sw: 0.45 } : { x: 0.5, y: 46 / H, l: 0.25, r: 0.75, sw: 0.66 };
  return { canvas: c, front: c, back: null, anchor };
}
function prepFor(item) {
  const key = item.photo ? `p|${item.photo.front}` : `i|${item.img}|${item.type}|${item.placeholder ? 1 : 0}`;
  if (!prepCache.has(key)) prepCache.set(key, (async () => {
    if (item.photo) {   // ERP에서 편집해 둔 사진
      const [front, back, depth] = await Promise.all([
        loadImage(item.photo.front).then(toCanvas),
        item.photo.back ? loadImage(item.photo.back).then(toCanvas).catch(() => null) : null,
        item.photo.depth ? loadImage(item.photo.depth).catch(() => null) : null,   // 깊이 지도 (없으면 테두리만 부푼 옷)
      ]);
      return { canvas: front, front, back, depth, anchor: { ...NO_ANCHOR, ...item.photo.anchor } };
    }
    if (item.placeholder) return silhouette(item.type);
    const c = toCanvas(await loadImage(item.img));
    try {   // 편집 안 한 상품 사진: 흰 배경 지우기 → 고리 자르기 → 걸 자리 찾기 (AI 누끼는 ERP 편집에서)
      if (!isTransparent(c)) keyWhite(c);
      const p = prepare(c, item.type);
      if (p) return p;
    } catch (e) { /* 다른 도메인 사진(CORS 없음)이면 그대로 */ }
    return { canvas: c, front: c, back: null, anchor: NO_ANCHOR };
  })().catch(() => null));
  return prepCache.get(key);
}

/* ---------- 행거 하나 ---------- */
class Rail {
  constructor(opts = {}) {
    this.solo = !!opts.solo;   // 상품 화면: 한 벌을 정면으로, 이름표·안내 없이
    this.canvas = document.createElement('canvas'); this.canvas.className = 'r3c';
    this.labels = document.createElement('div'); this.labels.className = 'r3l';
    this.hint = document.createElement('p'); this.hint.className = 'r3h';
    this.hint.textContent = SMALL ? '옷을 누르면 앞으로 돌아요 · 한 번 더 누르면 자세히' : '옷에 마우스를 대면 앞으로 돌아요 · 누르면 자세히';
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, SMALL ? 1.75 : 2));
    r.setClearColor(0x000000, 0);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    const env = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;   // 금속 반사에만
    this.steel = new THREE.MeshPhysicalMaterial({ color: 0x9a9ea3, metalness: 1, roughness: 0.34, anisotropy: 0.6, envMap: env, envMapIntensity: 0.55 });
    this.wire = wireMaterial(env);
    const sc = this.scene = new THREE.Scene();
    sc.add(new THREE.HemisphereLight(0xffffff, 0xe6dfd4, 1.55));
    const sun = new THREE.DirectionalLight(0xf6f8ff, 2.4);            // 왼쪽 앞 창문빛
    sun.position.set(-1.3, 1.32, 1.8); sun.castShadow = true;   // 높이 1.5 → 1.32: 벽(30cm 뒤)의 봉 그림자가 약 3cm(데스크톱 화면 약 20px) 위로
    sun.shadow.mapSize.set(SMALL ? 1024 : 2048, SMALL ? 1024 : 2048);
    sun.shadow.radius = 7; sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.002;
    Object.assign(sun.shadow.camera, { near: 0.5, far: 6 });
    this.sun = sun; sc.add(sun); sc.add(sun.target);
    const fill = new THREE.DirectionalLight(0xfff1df, 0.25); fill.position.set(1.4, 0.4, 1.4); sc.add(fill);
    // 벽: 그림자만 그리는 투명 면 → 사이트의 흰 배경이 그대로 보인다 (옆으로 걸린 옷 바로 뒤 30cm, 연하게)
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(12, 8), new THREE.ShadowMaterial({ color: 0x2c241c, opacity: 0.2 }));
    wall.position.set(0, -1, -0.3); wall.receiveShadow = true; sc.add(wall);
    this.camera = new THREE.PerspectiveCamera(24, 1, 0.1, 30);
    this.bar = null; this.rigs = []; this.key = null; this.BAR = 1.2; this.maxH = 60;   // key null: 옷 0벌인 행거도 첫 번엔 봉을 만든다
    this.visible = false; this.focus = null; this.leaveT = 0; this.last = 0;
    this.io = new IntersectionObserver(es => { this.visible = es.some(e => e.isIntersecting); }, { rootMargin: '100px' });
    this.io.observe(this.canvas);
    this.ro = new ResizeObserver(() => this.resize());
    this.ray = new THREE.Raycaster(); this.ptr = new THREE.Vector2();
    // 마우스: 대면 앞으로 돌고, 누르면 상품 화면. 손가락: 첫 탭은 돌리기, 같은 옷 한 번 더 누르면 상품 화면
    const cv = this.canvas;
    cv.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const g = this.pick(e); clearTimeout(this.leaveT);
      if (g) this.setFocus(g); else this.leaveT = setTimeout(() => this.setFocus(null), 350);
      cv.style.cursor = g ? 'pointer' : '';
    });
    cv.addEventListener('pointerleave', () => { clearTimeout(this.leaveT); this.leaveT = setTimeout(() => this.setFocus(null), 350); });
    cv.addEventListener('pointerdown', e => { this.down = [e.clientX, e.clientY]; });
    cv.addEventListener('pointerup', e => {
      if (!this.down || Math.hypot(e.clientX - this.down[0], e.clientY - this.down[1]) > 8) return;   // 끌기(옆 행거로 넘기기)는 무시
      const g = this.pick(e);
      if (this.solo) { if (g) this.kick(g, 0.09); return; }
      if (e.pointerType === 'mouse') { if (g) { this.kick(g, 0.09); location.hash = g.item.href; } return; }
      if (!g) return this.setFocus(null);
      if (this.focus === g) location.hash = g.item.href; else { this.setFocus(g); this.kick(g, 0.06); }
    });
    // 키보드: 이름표 링크에 초점이 가면 그 옷이 앞으로
    this.labels.addEventListener('focusin', e => { const g = this.rigs.find(x => x.label === e.target); if (g) this.setFocus(g); });
    this.labels.addEventListener('focusout', () => { this.leaveT = setTimeout(() => this.setFocus(null), 350); });
  }
  attach(box) {
    if (this.box !== box) {
      if (this.box) this.ro.unobserve(this.box);
      this.box = box; box.append(this.canvas, this.labels); if (!this.solo) box.append(this.hint); this.ro.observe(box);
    }
    this.resize();
  }
  pick(e) {
    const r = this.canvas.getBoundingClientRect();
    this.ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ptr, this.camera);
    const hit = this.ray.intersectObjects(this.rigs.filter(g => g.garment).map(g => g.garment), true)[0];
    if (!hit) return null;
    let o = hit.object; while (o && !o.userData.rigOf) o = o.parent;
    return o ? o.userData.rigOf : null;
  }
  setFocus(g) {
    if (this.solo) { if (g && g !== this.hoverKick) this.kick(g, 0.04); this.hoverKick = g; return; }   // 한 벌 모드: 늘 정면, 마우스를 대면 살짝 흔들림
    if (g !== this.focus) { this.focus = g; if (g) this.kick(g, 0.05); }
  }
  kick(g, a) { g.kick = a; g.kickAt = performance.now() / 1000; }
  buildBar() {
    if (this.bar) { this.scene.remove(this.bar); this.bar.traverse(o => o.geometry && o.geometry.dispose()); }
    const g = this.bar = new THREE.Group(), B = this.BAR;
    const mesh = (geo) => { const m = new THREE.Mesh(geo, this.steel); m.castShadow = true; m.receiveShadow = true; return m; };
    const t = mesh(new THREE.CylinderGeometry(1.25 * CM, 1.25 * CM, B, 72)); t.rotation.z = Math.PI / 2; g.add(t);
    for (const s of [-1, 1]) {
      const x = s * (B / 2 - 3 * CM);
      const w = mesh(new THREE.CylinderGeometry(0.07 * CM, 0.07 * CM, 3, 8)); w.position.set(x, 1.5, 0); g.add(w);
      const b = mesh(new THREE.SphereGeometry(0.55 * CM, 32, 16)); b.position.set(x, -1.7 * CM, 0); g.add(b);
    }
    this.scene.add(g);
    const sc = this.sun.shadow.camera; Object.assign(sc, { left: -B / 2 - 0.6, right: B / 2 + 0.6, top: 0.5, bottom: -1.6 }); sc.updateProjectionMatrix();
  }
  /* items: [{ id, nameHtml, priceText, img, placeholder, type, photo: {front, back, anchor} | null, lit, state, href }] */
  setItems(items) {
    const key = items.map(i => `${i.id}|${i.photo ? i.photo.front : i.img}|${i.type}`).join(',');
    if (key !== this.key) {
      this.key = key; this.focus = null;
      this.rigs.forEach(g => { this.scene.remove(g.rig); g.label.remove(); });
      this.rigs = [];
      const n = items.length, span = Math.max(0, n - 1) * PITCH;
      this.BAR = this.solo ? 0.8 : Math.max(1.2, span + 0.7);
      this.buildBar();
      items.forEach((item, i) => {
        const rig = new THREE.Group(), baseX = -span / 2 + PITCH * i; rig.position.x = baseX; this.scene.add(rig);
        const label = document.createElement('a'); label.className = 'r3g'; this.labels.append(label);
        const g = { item, rig, label, baseX, i, swing: null, swivel: null, garment: null, size: { w: 46, h: 60 }, yaw: YAW, dx: 0, phase: Math.random() * 6.28, kick: 0, kickAt: 0 };
        this.rigs.push(g);
        prepFor(item).then(p => {
          if (!p || !this.rigs.includes(g)) return;
          const gm = garmentMesh(p.canvas, p.anchor, item.type, { front: p.front, back: p.back, depth: p.depth });
          gm.userData.rigOf = g;
          const L = gm.userData.layers;
          g.tex = { front: { on: L.front.material.map, off: null, src: p.front }, back: L.back ? { on: L.back.material.map, off: null, src: p.back } : null, rear: L.rear ? { on: L.rear.material.map, off: null, src: gm.userData.rearSrc } : null };
          const swing = hangOnBar(gm, item.type, this.wire);   // 고리는 봉에 걸리고, 흔들림 축도 봉
          g.swing = swing; g.swivel = swing.userData.swivel; g.swivel.rotation.y = g.yaw;   // (한 벌 모드는 yaw 0 = 정면)
          g.garment = gm; g.size = gm.userData.size; g.drop = swing.userData.drop; rig.add(swing);
          this.maxH = Math.max(...this.rigs.map(r => r.size.h + (r.drop ?? 0))); this.resize();   // 옷걸이 목이 길어진 옷(모자)은 그만큼 아래로
          this.applyLit(g);
        });
        this.applyLit(g);
      });
      if (this.solo) { this.focus = this.rigs[0] ?? null; if (this.focus) { this.focus.yaw = 0; } }
      this.maxH = 60; this.resize();
    } else {
      items.forEach((item, i) => { const g = this.rigs[i]; g.item = item; this.applyLit(g); });
    }
  }
  applyLit(g) {
    const it = g.item;
    g.label.href = it.href; g.label.className = 'r3g' + (it.lit ? '' : ' off') + (this.focus === g ? ' on' : '');
    g.label.setAttribute('aria-label', `${it.name || ''} · ${it.state}`);
    g.label.innerHTML = `${it.brandHtml ? `<span class="br en">${it.brandHtml}</span>` : ''}<b>${it.nameHtml}</b>${it.priceText ? `<span class="p">${it.priceText}</span>` : ''}<span class="s"><i></i>${it.state}</span>`;
    if (!g.garment || !g.tex) return;
    for (const k of ['front', 'back', 'rear']) {
      const t = g.tex[k]; if (!t) continue;
      if (!it.lit && !t.off) { t.off = new THREE.CanvasTexture(pale(t.src)); t.off.colorSpace = THREE.SRGBColorSpace; t.off.anisotropy = 8; }
      const map = it.lit ? t.on : t.off, m = g.garment.userData.layers[k].material;
      if (m.map !== map) { m.map = map; m.emissiveMap = map; m.needsUpdate = true; }
    }
    g.garment.traverse(o => { if (o.isMesh) o.castShadow = !!it.lit; });   // 감지 안 된 옷: 흐리게, 그림자 없이
  }
  resize() {
    if (!this.box) return;
    const w = this.box.clientWidth, h = this.box.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    const cam = this.camera; cam.aspect = w / h;
    const v = THREE.MathUtils.degToRad(cam.fov) / 2, hf = Math.atan(Math.tan(v) * cam.aspect);
    const top = 0.07, bottom = -(0.08 + this.maxH * CM + (this.solo ? 0.06 : SMALL ? 0.22 : 0.18));   // 아래는 이름표 자리 (한 벌 모드는 없음)
    if (SMALL && !this.solo) {
      const want = Math.round(Math.min(innerHeight * 0.72, Math.max(320, w * (top - bottom + 0.06) / (this.BAR + 0.16))));
      // 높이는 상자마다 다음 프레임에 (레일을 다시 그리면 상자가 새로 생김 / ResizeObserver 안에서 바로 바꾸면 경고)
      if (this.box.style.height !== want + 'px') { const box = this.box; requestAnimationFrame(() => { box.style.height = want + 'px'; }); }
      if (Math.abs(this.box.clientHeight - want) > 2) return;
    }
    const dist = Math.max((this.BAR / 2 + 0.1) / Math.tan(hf), ((top - bottom) / 2) / Math.tan(v));
    const ty = (top + bottom) / 2;
    cam.position.set(-0.045 * dist, ty + 0.075 * dist, dist); cam.lookAt(0, ty, 0); cam.updateProjectionMatrix();
  }
  frame(t) {
    if (!this.visible || !this.canvas.isConnected) return;
    const dt = Math.min(0.05, t - (this.last || t)); this.last = t;
    const k8 = REDUCE ? 1 : 1 - Math.exp(-dt * 9);
    const v3 = this.v3 || (this.v3 = new THREE.Vector3()), W = this.box.clientWidth, H = this.box.clientHeight;
    const f = this.focus;
    for (const g of this.rigs) {
      // 앞으로 돈 옷은 정면, 양옆은 비켜난다
      const tYaw = f === g ? 0 : YAW, tDx = !f || f === g ? 0 : g.i < f.i ? -SPREAD_L : SPREAD;
      g.yaw += (tYaw - g.yaw) * k8; g.dx += (tDx - g.dx) * k8;
      g.rig.position.x = g.baseX + g.dx;
      const on = f === g;
      if (g.label.classList.contains('on') !== on) g.label.classList.toggle('on', on);
      if (!g.swing) continue;
      const idle = REDUCE || !g.item.lit ? 0 : 0.006 * Math.sin(t * 1.7 + g.phase);
      const kt = t - g.kickAt, k = REDUCE ? 0 : g.kick * Math.exp(-kt * 1.4) * Math.sin(kt * 5.2);
      g.swivel.rotation.y = g.yaw; g.swivel.rotation.z = 0.5 * (idle + k);
      g.swing.rotation.x = 0.6 * (idle + k);                 // 봉을 축으로 앞뒤로 흔들림
      v3.set(0, -g.size.h * CM / 2, 0); g.garment.localToWorld(v3); v3.project(this.camera);   // 이름표: 옷 밑단 아래
      g.label.style.left = ((v3.x + 1) / 2 * W) + 'px';
      g.label.style.top = ((1 - v3.y) / 2 * H + 10) + 'px';
    }
    this.hint.classList.toggle('gone', !!f || !this.rigs.length);
    this.renderer.render(this.scene, this.camera);
  }
  dispose() {
    this.io.disconnect(); this.ro.disconnect();
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.renderer.dispose(); this.renderer.forceContextLoss();
    this.canvas.remove(); this.labels.remove(); this.hint.remove();
  }
}

/* ---------- 레일 화면과 연결 ---------- */
const rails = new Map();
let loop = false;
function tick() {
  const t = performance.now() / 1000;
  rails.forEach(r => r.frame(t));
  requestAnimationFrame(tick);
}
window.EGON3D = webglOK() ? {
  ok: true,
  mount(box, hangerId, items, opts = {}) {
    let r = rails.get(hangerId); if (!r) { r = new Rail(opts); rails.set(hangerId, r); }
    r.attach(box); r.setItems(items);
    if (!loop) { loop = true; requestAnimationFrame(tick); }
  },
  sweep(ids) { rails.forEach((r, id) => { if (!ids.includes(id)) { r.dispose(); rails.delete(id); } }); }
} : { ok: false };
window.dispatchEvent(new Event('egon3d-ready'));
