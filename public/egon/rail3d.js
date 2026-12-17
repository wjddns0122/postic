/* EGON HAUS — 3D 행거 (three.js)
   레일 화면의 행거마다 3D 장면 하나: 천장 와이어에 매단 스테인리스 봉, 크롬 S고리, 검은 옷걸이 갈고리,
   사진을 입힌 옷. 왼쪽 앞 창문빛이 벽(투명 캔버스 뒤 흰 페이지)에 그림자를 드리운다.
   index.html의 일반 스크립트가 window.EGON3D.mount()로 붙인다. WebGL이 안 되면 ok:false → 2D 행거 그대로. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const CM = 0.01;
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SMALL = matchMedia('(max-width: 600px)').matches;

function webglOK() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
}

/* ---------- 모양 (Blender 스크립트 tools/rack3d/render_rack.py와 같은 좌표, cm) ---------- */
const arc = (cx, cy, r, a0, a1, n = 40) => Array.from({ length: n + 1 }, (_, i) => { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
const bez = (p0, p1, p2, p3, n = 30) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0], u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1]]; });
const TOP = arc(0, 0, 1.62, -38, 200);
const S_UV = [...TOP, ...bez(TOP[TOP.length - 1], [-1.75, -1.6], [1.05, -2.2], [1.05, -3.6]).slice(1), ...arc(0, -3.6, 1.05, 0, -215).slice(1)];
const TILT = 52 * Math.PI / 180;
const S_BOT = -4.65;                                   // S고리 아래 고리 맨 밑 = 흔들림 축
const RH = 1.3, HOOK = [[0, -0.6], [0, 2.6], ...arc(-RH, 2.6, RH, 0, 180).slice(1), [-2 * RH, 1.9]];
const NECK = { x: RH, y: (S_BOT + 0.52) - (2.6 + RH) }; // 옷걸이 갈고리가 S고리에 걸리는 위치 → 옷걸이 목
const SPACING = 0.37, MAX_W = 46, MAX_H = 84;          // 옷 간격(m), 옷 사진 최대 폭·길이(cm)

/* ---------- 옷 사진: 테두리의 흰 배경 제거 + '감지 안 됨'용 흐린 버전 (주소별로 한 번만) ---------- */
const texCache = new Map();
function loadImage(url) {
  return new Promise((ok, no) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = no; im.src = url; });
}
function keyWhite(img) {
  const c = document.createElement('canvas'); c.width = img.naturalWidth || img.width; c.height = img.naturalHeight || img.height;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  try {
    const d = x.getImageData(0, 0, c.width, c.height), a = d.data, W = c.width, H = c.height;
    const clear = i => a[i + 3] < 40 || (a[i] > 222 && a[i + 1] > 222 && a[i + 2] > 222);
    const seen = new Uint8Array(W * H), q = [];
    for (let X = 0; X < W; X++) q.push(X, (H - 1) * W + X);
    for (let Y = 0; Y < H; Y++) q.push(Y * W, Y * W + W - 1);
    while (q.length) {
      const p = q.pop(); if (seen[p]) continue; seen[p] = 1;
      const i = p * 4; if (!clear(i)) continue;
      a[i + 3] = 0; const X = p % W, Y = (p / W) | 0;
      if (X > 0) q.push(p - 1); if (X < W - 1) q.push(p + 1); if (Y > 0) q.push(p - W); if (Y < H - 1) q.push(p + W);
    }
    x.putImageData(d, 0, 0);
  } catch (e) { /* 다른 도메인 사진(CORS 없음)이면 그대로 */ }
  return c;
}
function pale(src) {
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d'); x.filter = 'grayscale(1)'; x.drawImage(src, 0, 0); x.filter = 'none';
  x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(246,245,242,.66)'; x.fillRect(0, 0, c.width, c.height);
  return c;
}
function canvasTex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
function garmentTextures(url, placeholder) {
  if (!texCache.has(url)) texCache.set(url, loadImage(url).then(img => {
    const on = placeholder ? (() => { const c = document.createElement('canvas'); c.width = img.naturalWidth || 200; c.height = img.naturalHeight || 240; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c; })() : keyWhite(img);
    const mw = placeholder ? 30 : MAX_W;   // '사진 준비 중' 카드는 작게
    let w = mw, h = w * on.height / on.width; if (h > MAX_H) { h = MAX_H; w = h * on.width / on.height; }
    return { on: canvasTex(on), off: canvasTex(pale(on)), w, h };
  }).catch(() => null));
  return texCache.get(url);
}

/* ---------- 행거 하나 ---------- */
class Rail {
  constructor() {
    this.canvas = document.createElement('canvas'); this.canvas.className = 'r3c';
    this.labels = document.createElement('div'); this.labels.className = 'r3l';
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, SMALL ? 1.75 : 2));
    r.setClearColor(0x000000, 0);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    const env = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;   // 금속 반사에만
    this.mat = {
      steel: new THREE.MeshPhysicalMaterial({ color: 0x9a9ea3, metalness: 1, roughness: 0.34, anisotropy: 0.6, envMap: env, envMapIntensity: 0.55 }),
      chrome: new THREE.MeshPhysicalMaterial({ color: 0xd6d7d9, metalness: 1, roughness: 0.15, envMap: env, envMapIntensity: 0.85 }),
      plastic: new THREE.MeshPhysicalMaterial({ color: 0x0b0b0c, metalness: 0, roughness: 0.45, clearcoat: 0.25, clearcoatRoughness: 0.45, envMap: env, envMapIntensity: 0.5 })
    };
    const sc = this.scene = new THREE.Scene();
    sc.add(new THREE.HemisphereLight(0xffffff, 0xe6dfd4, 1.55));
    const sun = new THREE.DirectionalLight(0xf6f8ff, 2.4);            // 왼쪽 앞 창문빛
    sun.position.set(-1.3, 1.5, 1.8); sun.castShadow = true;
    sun.shadow.mapSize.set(SMALL ? 1024 : 2048, SMALL ? 1024 : 2048);
    sun.shadow.radius = 7; sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.002;
    Object.assign(sun.shadow.camera, { near: 0.5, far: 6 });
    this.sun = sun; sc.add(sun); sc.add(sun.target);
    const fill = new THREE.DirectionalLight(0xfff1df, 0.25); fill.position.set(1.4, 0.4, 1.4); sc.add(fill);
    // 벽: 그림자만 그리는 투명 면 → 사이트의 흰 배경이 그대로 보인다
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(12, 8), new THREE.ShadowMaterial({ color: 0x2c241c, opacity: 0.3 }));
    wall.position.set(0, -1, -0.16); wall.receiveShadow = true; sc.add(wall);
    this.camera = new THREE.PerspectiveCamera(24, 1, 0.1, 30);
    this.bar = null; this.rigs = []; this.key = null; this.BAR = 1.2; this.maxH = 60;   // key null: 옷 0벌인 행거도 첫 번엔 봉을 만든다
    this.visible = false; this.kickAt = 0;
    this.io = new IntersectionObserver(es => { this.visible = es.some(e => e.isIntersecting); }, { rootMargin: '100px' });
    this.io.observe(this.canvas);
    this.ro = new ResizeObserver(() => this.resize());
    // 마우스를 올리면 옷이 툭 흔들리고, 누르면 상품 화면으로
    this.ray = new THREE.Raycaster(); this.ptr = new THREE.Vector2(); this.hover = null;
    this.canvas.addEventListener('pointermove', e => { const g = this.pick(e); if (g && g !== this.hover) this.kick(g, 0.05); this.hover = g; this.canvas.style.cursor = g ? 'pointer' : ''; });
    this.canvas.addEventListener('pointerleave', () => { this.hover = null; });
    this.canvas.addEventListener('click', e => { const g = this.pick(e); if (g) { this.kick(g, 0.09); location.hash = g.item.href; } });
  }
  mesh(geo, mat, cast = true) { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; return m; }
  tube(pts2, r, mat, map) { const pts = pts2.map(map); return this.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), pts.length * 2, r, 12, false), mat); }
  attach(box) {
    if (this.box !== box) {
      if (this.box) this.ro.unobserve(this.box);
      this.box = box; box.append(this.canvas, this.labels); this.ro.observe(box);
    }
    this.resize();
  }
  pick(e) {
    const r = this.canvas.getBoundingClientRect();
    this.ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ptr, this.camera);
    const hit = this.ray.intersectObjects(this.rigs.filter(g => g.garment).map(g => g.garment))[0];
    return hit ? this.rigs.find(g => g.garment === hit.object) : null;
  }
  kick(g, a) { g.kick = a; g.kickAt = performance.now() / 1000; }
  buildBar() {
    if (this.bar) { this.scene.remove(this.bar); this.bar.traverse(o => o.geometry && o.geometry.dispose()); }
    const g = this.bar = new THREE.Group(), B = this.BAR;
    const t = this.mesh(new THREE.CylinderGeometry(1.25 * CM, 1.25 * CM, B, 72), this.mat.steel); t.rotation.z = Math.PI / 2; g.add(t);
    for (const s of [-1, 1]) {
      const x = s * (B / 2 - 3 * CM);
      const w = this.mesh(new THREE.CylinderGeometry(0.07 * CM, 0.07 * CM, 3, 8), this.mat.steel); w.position.set(x, 1.5, 0); g.add(w);
      const b = this.mesh(new THREE.SphereGeometry(0.55 * CM, 32, 16), this.mat.steel); b.position.set(x, -1.7 * CM, 0); g.add(b);
    }
    this.scene.add(g);
    const sc = this.sun.shadow.camera; Object.assign(sc, { left: -B / 2 - 0.4, right: B / 2 + 0.4, top: 0.5, bottom: -1.5 }); sc.updateProjectionMatrix();
  }
  /* items: [{ id, name, price, img, placeholder, hook, lit, state, href }] */
  setItems(items) {
    const key = items.map(i => `${i.id}|${i.img}|${i.hook}`).join(',');
    if (key !== this.key) {
      this.key = key;
      this.rigs.forEach(g => { this.scene.remove(g.rig); g.label.remove(); });
      this.rigs = [];
      this.BAR = Math.max(1.2, items.length * SPACING + 0.42);
      this.buildBar();
      const n = items.length, span = this.BAR - 0.42;
      items.forEach((item, i) => {
        const rig = new THREE.Group(); rig.position.x = n > 1 ? -span / 2 + span * i / (n - 1) : 0; this.scene.add(rig);
        rig.add(this.tube(S_UV, 0.22 * CM, this.mat.chrome, ([u, v]) => new THREE.Vector3(u * Math.cos(TILT) * CM, v * CM, u * Math.sin(TILT) * CM)));
        const swing = new THREE.Group(); swing.position.y = S_BOT * CM; rig.add(swing);
        const label = document.createElement('a'); label.className = 'r3g'; this.labels.append(label);
        const g = { item, rig, swing, label, garment: null, size: { w: 46, h: 60 }, phase: Math.random() * 6.28, kick: 0, kickAt: 0 };
        this.rigs.push(g);
        garmentTextures(item.img, item.placeholder).then(tx => {
          if (!tx || !this.rigs.includes(g)) return;
          g.tx = tx; g.size = { w: tx.w, h: tx.h };
          const geo = new THREE.PlaneGeometry(tx.w * CM, tx.h * CM, 40, 1), pos = geo.attributes.position;
          for (let k = 0; k < pos.count; k++) { const x = pos.getX(k) / (tx.w * CM / 2); pos.setZ(k, -0.045 * x * x); }   // 몸통처럼 살짝 둥글게
          geo.computeVertexNormals();
          const m = new THREE.MeshStandardMaterial({ alphaTest: 0.5, roughness: 1, side: THREE.DoubleSide, emissive: 0xffffff, emissiveIntensity: 0.14 });
          const mesh = this.mesh(geo, m);
          if (g.item.hook) {   // 사진에 옷걸이가 없으면 갈고리와 목만 (옷걸이 몸통은 옷 안에)
            const neck = new THREE.Group();
            neck.add(this.tube(HOOK, 0.3 * CM, this.mat.plastic, ([x, y]) => new THREE.Vector3(x * CM, y * CM, 0)));
            const blk = this.mesh(new RoundedBoxGeometry(3.8 * CM, 2.2 * CM, 0.9 * CM, 3, 0.4 * CM), this.mat.plastic); blk.position.y = -1.1 * CM; neck.add(blk);
            neck.position.set(NECK.x * CM, (NECK.y - S_BOT) * CM, 0); swing.add(neck);
            mesh.position.set(NECK.x * CM, (NECK.y - S_BOT - 0.4) * CM - tx.h * CM / 2, 0.6 * CM);
          } else {
            mesh.position.set(0, -0.2 * CM - tx.h * CM / 2, 0.3 * CM);
          }
          swing.add(mesh); g.garment = mesh;
          this.maxH = Math.max(...this.rigs.map(r => r.size.h)); this.resize();
          this.applyLit(g);
        });
        this.applyLit(g);
      });
      this.maxH = 60; this.resize();
    } else {
      items.forEach((item, i) => { const g = this.rigs[i]; g.item = item; this.applyLit(g); });
    }
  }
  applyLit(g) {
    const it = g.item;
    g.label.href = it.href; g.label.className = 'r3g' + (it.lit ? '' : ' off');
    g.label.setAttribute('aria-label', `${it.name} · ${it.state}`);
    g.label.innerHTML = `<b>${it.nameHtml}</b>${it.priceText ? `<span class="p">${it.priceText}</span>` : ''}<span class="s"><i></i>${it.state}</span>`;
    if (g.garment && g.tx) {
      const map = it.lit ? g.tx.on : g.tx.off, m = g.garment.material;
      if (m.map !== map) { m.map = map; m.emissiveMap = map; m.needsUpdate = true; }
      g.garment.castShadow = !!it.lit;   // 감지 안 된 옷: 흐리게, 그림자 없이
    }
  }
  resize() {
    if (!this.box) return;
    const w = this.box.clientWidth, h = this.box.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    const cam = this.camera; cam.aspect = w / h;
    const v = THREE.MathUtils.degToRad(cam.fov) / 2, hf = Math.atan(Math.tan(v) * cam.aspect);
    const top = 0.07, bottom = -(0.09 + this.maxH * CM + (SMALL ? 0.2 : 0.16));   // 아래는 이름표 자리
    if (SMALL) {
      const want = Math.round(Math.min(innerHeight * 0.72, Math.max(300, w * (top - bottom + 0.06) / (this.BAR + 0.16))));
      // 높이는 상자마다 다음 프레임에 (레일을 다시 그리면 상자가 새로 생김 / ResizeObserver 안에서 바로 바꾸면 경고)
      if (this.box.style.height !== want + 'px') { const box = this.box; requestAnimationFrame(() => { box.style.height = want + 'px'; }); }
      if (Math.abs(this.box.clientHeight - want) > 2) return;
    }
    const dist = Math.max((this.BAR / 2 + 0.08) / Math.tan(hf), ((top - bottom) / 2) / Math.tan(v));
    const ty = (top + bottom) / 2;
    cam.position.set(-0.045 * dist, ty + 0.075 * dist, dist); cam.lookAt(0, ty, 0); cam.updateProjectionMatrix();
    this.labelW = Math.max(70, Math.min(220, (SPACING / (2 * dist * Math.tan(hf))) * w - 10));
  }
  frame(t) {
    if (!this.visible || !this.canvas.isConnected) return;
    const v3 = this.v3 || (this.v3 = new THREE.Vector3()), W = this.box.clientWidth, H = this.box.clientHeight;
    for (const g of this.rigs) {
      const idle = REDUCE || !g.item.lit ? 0 : 0.006 * Math.sin(t * 1.7 + g.phase);
      const dt = t - g.kickAt, k = REDUCE ? 0 : g.kick * Math.exp(-dt * 1.4) * Math.sin(dt * 5.2);
      g.swing.rotation.z = idle + k; g.swing.rotation.x = 0.5 * (idle + k);
      const gy = g.garment ? g.garment.position.y - g.size.h * CM / 2 : -(0.09 + 0.6);
      const gx = g.garment ? g.garment.position.x : 0;
      v3.set(gx, gy, 0); g.swing.localToWorld(v3); v3.project(this.camera);
      g.label.style.left = ((v3.x + 1) / 2 * W) + 'px';
      g.label.style.top = ((1 - v3.y) / 2 * H + 10) + 'px';
      g.label.style.width = this.labelW + 'px';
    }
    this.renderer.render(this.scene, this.camera);
  }
  dispose() {
    this.io.disconnect(); this.ro.disconnect();
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.renderer.dispose(); this.renderer.forceContextLoss();
    this.canvas.remove(); this.labels.remove();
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
  mount(box, hangerId, items) {
    let r = rails.get(hangerId); if (!r) { r = new Rail(); rails.set(hangerId, r); }
    r.attach(box); r.setItems(items);
    if (!loop) { loop = true; requestAnimationFrame(tick); }
  },
  sweep(ids) { rails.forEach((r, id) => { if (!ids.includes(id)) { r.dispose(); rails.delete(id); } }); }
} : { ok: false };
window.dispatchEvent(new Event('egon3d-ready'));
