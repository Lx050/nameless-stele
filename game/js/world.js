// 天寿山陵寝工地：地形、神道、石像生、工坊、人物与余石。
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../vendor/meshopt/meshopt_decoder.module.js';
import { PEOPLE, ORDER } from './story.js';

export const STELE_POS = new THREE.Vector3(0, 0, 2);
export const START_POS = new THREE.Vector3(0, 0, 6.5);
export const BOUNDS = { minX: -21, maxX: 21, minZ: -90, maxZ: 12 };

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder); // 模型经 meshopt 压缩（tools/optimize_models.sh）
const cache = new Map();
export function loadModel(name) {
  if (!cache.has(name)) {
    cache.set(name, loader.loadAsync(`assets/models/${name}.glb`).catch(() => null));
  }
  return cache.get(name);
}

// 归一化：按目标高度（或最长边）缩放，底部落地、水平居中
function fit(obj, size, by = 'y') {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const s = box.getSize(new THREE.Vector3());
  const ref = by === 'max' ? Math.max(s.x, s.y, s.z) : s[by];
  const k = size / Math.max(ref, 1e-3);
  obj.scale.multiplyScalar(k);
  obj.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(obj);
  const c = b2.getCenter(new THREE.Vector3());
  obj.position.x -= c.x; obj.position.z -= c.z; obj.position.y -= b2.min.y;
  const wrap = new THREE.Group();
  wrap.add(obj);
  return wrap;
}

function prep(obj) {
  obj.traverse((m) => {
    if (m.isMesh) {
      m.castShadow = true; m.receiveShadow = true;
      const mat = m.material;
      if (mat && mat.isMeshStandardMaterial) { mat.envMapIntensity = 0.6; }
    }
  });
  return obj;
}

// 各生成模型的正面朝向修正（使正面朝 +Z）
const YAW = { horse: -Math.PI / 2 };

async function place(scene, name, { pos, size, by = 'y', rot = 0, fallback, site = false }) {
  const src = await loadModel(name);
  let obj;
  if (src) {
    const inner = prep(src.scene.clone(true));
    inner.rotation.y = YAW[name] || 0;
    obj = fit(inner, size, by);
  }
  else obj = fallback ? fallback() : new THREE.Group();
  obj.position.set(pos[0], 0, pos[1]);
  obj.rotation.y = rot;
  obj.userData.site = site;
  scene.add(obj);
  return obj;
}

// ---------- 程序化纹理 ----------
function canvasTex(w, h, draw, repeat = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function speckle(ctx, w, h, base, cols, n, rmax) {
  ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = cols[i % cols.length];
    ctx.globalAlpha = 0.08 + Math.random() * 0.25;
    const r = Math.random() * rmax;
    ctx.beginPath(); ctx.arc(Math.random() * w, Math.random() * h, r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---------- 地形 ----------
function heightAt(x, z) {
  const ax = Math.abs(x);
  const edge = THREE.MathUtils.smoothstep(ax, 24, 90);
  const far = THREE.MathUtils.smoothstep(-z, 95, 180);
  const n = Math.sin(x * 0.07) * Math.cos(z * 0.05) * 3 + Math.sin(x * 0.021 + z * 0.03) * 6;
  return edge * (10 + n) + far * (14 + n * 1.5) - 0.02;
}

function buildGround(scene) {
  const geo = new THREE.PlaneGeometry(420, 420, 160, 160);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)));
  geo.computeVertexNormals();
  const tex = canvasTex(512, 512, (c, w, h) => speckle(c, w, h, '#9d9686', ['#7f7969', '#b3ab98', '#8a8a78', '#6d6a5d'], 2600, 5), 70);
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
  ground.receiveShadow = true;
  ground.name = 'ground';
  scene.add(ground);

  // 神道：铺石路面
  const pave = canvasTex(256, 512, (c, w, h) => {
    speckle(c, w, h, '#b4b2a8', ['#9c9a90', '#c7c5bb', '#8f8d84'], 900, 3);
    c.strokeStyle = 'rgba(70,70,64,.35)'; c.lineWidth = 2;
    for (let y = 0; y < h; y += 64) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    for (let y = 0; y < h; y += 64) for (let x = (y / 64) % 2 ? 0 : 64; x < w; x += 128) { c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 64); c.stroke(); }
  });
  pave.repeat.set(1, 26);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(5, 104), new THREE.MeshStandardMaterial({ map: pave, roughness: 0.95 }));
  road.rotation.x = -Math.PI / 2; road.position.set(0, 0.01, -40); road.receiveShadow = true;
  scene.add(road);

  // 土路：通往各工坊
  const dirt = new THREE.MeshStandardMaterial({ color: '#8c8270', roughness: 1 });
  for (const id of ORDER) {
    const [x, z] = PEOPLE[id].pos;
    const len = Math.abs(x);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.2), dirt);
    m.rotation.x = -Math.PI / 2; m.position.set(x / 2, 0.005, z); m.receiveShadow = true;
    m.userData.site = true;
    scene.add(m);
  }
  return ground;
}

function buildMountains(scene) {
  const mats = ['#7c898b', '#919c9d', '#a7b0b0'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true }));
  const ridges = [
    [-160, -260, 140, 70, 0], [-40, -300, 170, 95, 1], [90, -270, 150, 80, 0], [200, -220, 120, 60, 2],
    [-230, -170, 110, 55, 2], [240, -120, 90, 45, 2], [-250, -40, 90, 40, 2], [10, -220, 90, 48, 2],
  ];
  for (const [x, z, r, h, mi] of ridges) {
    const g = new THREE.ConeGeometry(r, h, 18, 6);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y < h / 2 - 0.1) {
        const k = 1 + (Math.sin(p.getX(i) * 0.08 + x) + Math.cos(p.getZ(i) * 0.06 + z)) * 0.12;
        p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k);
        p.setY(i, y + Math.sin(i * 1.7) * h * 0.05);
      }
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mats[mi]);
    m.position.set(x, h / 2 - 4, z);
    scene.add(m);
  }
}

function buildTrees(scene) {
  const trunkG = new THREE.CylinderGeometry(0.12, 0.18, 1.6, 6);
  const leafG = new THREE.ConeGeometry(1, 1.8, 7);
  const trunkM = new THREE.MeshStandardMaterial({ color: '#5b4d40', roughness: 1 });
  const leafM = new THREE.MeshStandardMaterial({ color: '#4f5e55', roughness: 1, flatShading: true });
  const N = 170;
  const trunks = new THREE.InstancedMesh(trunkG, trunkM, N);
  const leaves = new THREE.InstancedMesh(leafG, leafM, N * 3);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
  let k = 0;
  for (let i = 0; i < N; i++) {
    let x, z;
    do { x = (Math.random() - 0.5) * 200; z = 20 - Math.random() * 150; } while (Math.abs(x) < 25);
    const y = heightAt(x, z);
    const sc = 0.8 + Math.random() * 1.2;
    m.compose(v.set(x, y + 0.8 * sc, z), q, s.set(sc, sc, sc)); trunks.setMatrixAt(i, m);
    for (let j = 0; j < 3; j++) {
      const ls = sc * (1.4 - j * 0.35);
      m.compose(v.set(x, y + sc * (1.6 + j * 0.9), z), q, s.set(ls, sc, ls)); leaves.setMatrixAt(k++, m);
    }
  }
  trunks.castShadow = leaves.castShadow = true;
  scene.add(trunks, leaves);
}

function buildStones(scene, colliders) {
  // 散落石料
  const g = new THREE.BoxGeometry(1, 1, 1);
  const stoneTex = canvasTex(256, 256, (c, w, h) => speckle(c, w, h, '#8a938f', ['#737c78', '#a3aba7', '#656d69', '#b3b9b5'], 1400, 5));
  const mat = new THREE.MeshStandardMaterial({ map: stoneTex, color: '#e2e5e1', roughness: 0.95 });
  const spots = [[-5, -8], [5.5, -12], [-14, -20], [13, -22], [12, -31], [-4.5, -30], [4.5, -44], [-15, -52], [14, -58], [-4.6, -72], [13, -70], [-14, -82], [16, -84], [-17, -6]];
  const N = spots.length * 4;
  const inst = new THREE.InstancedMesh(g, mat, N);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), v = new THREE.Vector3();
  let k = 0;
  for (const [x, z] of spots) {
    for (let j = 0; j < 4; j++) {
      const w = 0.55 + Math.random() * 0.8, h = 0.3 + Math.random() * 0.45, d = 0.5 + Math.random() * 0.6;
      const ox = (Math.random() - 0.5) * 2, oz = (Math.random() - 0.5) * 2;
      const stackY = j === 3 ? 0.55 : 0;
      e.set(0, Math.random() * 3, 0); q.setFromEuler(e);
      m.compose(v.set(x + ox * (j < 3 ? 1 : 0.3), h / 2 + stackY, z + oz * (j < 3 ? 1 : 0.3)), q, s.set(w, h, d));
      inst.setMatrixAt(k++, m);
    }
    colliders.push({ x, z, r: 1.6 });
  }
  inst.castShadow = inst.receiveShadow = true;
  inst.userData.site = true;
  scene.add(inst);
}

function buildHouse(scene, x, z, rot) {
  const grp = new THREE.Group();
  const wall = new THREE.MeshStandardMaterial({ color: '#a99f8c', roughness: 1 });
  const roofM = new THREE.MeshStandardMaterial({ color: '#6f675a', roughness: 1, flatShading: true });
  const back = new THREE.Mesh(new THREE.BoxGeometry(6, 2.6, 0.3), wall); back.position.set(0, 1.3, -2);
  const l = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.6, 4), wall); l.position.set(-3, 1.3, 0);
  const r = l.clone(); r.position.x = 3;
  const fl = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.6, 0.3), wall); fl.position.set(-2.1, 1.3, 2);
  const fr = fl.clone(); fr.position.x = 2.1;
  const shape = new THREE.Shape(); shape.moveTo(-3.6, 0); shape.lineTo(0, 1.8); shape.lineTo(3.6, 0); shape.lineTo(-3.6, 0);
  const roof = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 5, bevelEnabled: false }), roofM);
  roof.position.set(0, 2.6, -2.5);
  grp.add(back, l, r, fl, fr, roof);
  grp.traverse((m) => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; } });
  grp.position.set(x, 0, z); grp.rotation.y = rot;
  grp.userData.site = true;
  scene.add(grp);
  return grp;
}

// ---------- 余石 ----------
export class Stele {
  constructor(scene) {
    this.group = new THREE.Group();
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024; this.canvas.height = 1536;
    this.base = this._stoneCanvas();
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    const stoneTex = canvasTex(256, 256, (c, w, h) => speckle(c, w, h, '#8f9a96', ['#7c8783', '#a5aeaa', '#6c7672'], 900, 4));
    const stone = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.9 });
    const W = 1.3, H = 1.95, D = 0.34;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), stone); body.position.y = 0.42 + H / 2;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(W / 2, W / 2, D, 32, 1, false, Math.PI / 2, Math.PI), stone);
    top.rotation.x = Math.PI / 2; top.position.y = 0.42 + H;
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.42, 0.9), stone); base.position.y = 0.21;
    this.face = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.9, H * 0.92),
      new THREE.MeshStandardMaterial({ map: this.tex, bumpMap: this.tex, bumpScale: 2.5, roughness: 0.85 }));
    this.face.position.set(0, 0.42 + H / 2, D / 2 + 0.002);
    for (const m of [body, top, base, this.face]) { m.castShadow = true; m.receiveShadow = true; this.group.add(m); }
    this.group.position.copy(STELE_POS);
    scene.add(this.group);
    this.draw([]);
  }
  _stoneCanvas() {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 1536;
    const x = c.getContext('2d');
    speckle(x, 1024, 1536, '#929d99', ['#7f8a86', '#a9b2ae', '#737d79', '#b8beba'], 5000, 6);
    // 界格
    x.strokeStyle = 'rgba(50,58,55,.18)'; x.lineWidth = 2;
    const m = 62, cw = (1024 - 2 * m) / 10, ch = (1536 - 2 * m) / 10;
    for (let i = 0; i <= 10; i++) {
      x.beginPath(); x.moveTo(m + i * cw, m); x.lineTo(m + i * cw, 1536 - m); x.stroke();
      x.beginPath(); x.moveTo(m, m + i * ch); x.lineTo(1024 - m, m + i * ch); x.stroke();
    }
    return c;
  }
  // cells: 100 格（竖排、自右向左）；lost 格画风化斑
  // 刚刻下的字先泛浅金（语义色），再褪回石色；glow[i] ∈ [0,1]
  setGlow(i, v = 1) { this.glow = this.glow || new Float32Array(100); this.glow[i] = v; }
  tick(dt) {
    if (!this.glow || !this.last) return;
    let any = false;
    for (let i = 0; i < this.glow.length; i++) if (this.glow[i] > 0) { this.glow[i] = Math.max(0, this.glow[i] - dt * 0.55); any = true; }
    if (any) this.draw(this.last.cells, this.last.opts);
  }
  draw(cells, { upto = Infinity, lostMark = '□', weather = 0 } = {}) {
    this.last = { cells, opts: { upto, lostMark, weather } };
    const x = this.canvas.getContext('2d');
    x.drawImage(this.base, 0, 0);
    if (weather) {
      for (let i = 0; i < 260 * weather; i++) {
        x.fillStyle = `rgba(${60 + Math.random() * 40},${70 + Math.random() * 30},${60},${0.05 + Math.random() * 0.12})`;
        x.beginPath(); x.arc(Math.random() * 1024, Math.random() * 1536, Math.random() * 40, 0, 7); x.fill();
      }
      x.strokeStyle = 'rgba(40,44,42,.55)'; x.lineWidth = 5; x.beginPath();
      x.moveTo(700, 0); x.lineTo(760, 300); x.lineTo(690, 620); x.lineTo(760, 900); x.lineTo(1024, 1180); x.stroke();
    }
    const m = 62, cw = (1024 - 2 * m) / 10, ch = (1536 - 2 * m) / 10;
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `${Math.floor(cw * 0.78)}px WenKai, "LXGW WenKai", KaiTi, "Kaiti SC", serif`;
    let n = 0;
    cells.forEach((ch_, i) => {
      if (!ch_) return;
      if (n++ >= upto) return;
      const col = Math.floor(i / 10), row = i % 10;
      const cx = 1024 - m - (col + 0.5) * cw, cy = m + (row + 0.5) * ch;
      if (ch_ === lostMark) {
        x.fillStyle = 'rgba(70,78,74,.5)';
        x.beginPath(); x.ellipse(cx, cy, cw * 0.38, ch * 0.3, i, 0, 7); x.fill();
        return;
      }
      const gl = this.glow ? this.glow[i] : 0;
      x.fillStyle = 'rgba(255,255,255,.35)'; x.fillText(ch_, cx + 2, cy + 3);
      if (gl > 0) {
        // 浅金 #d9b36a → 石色 #2a302e
        const mix = (a, b) => Math.round(a + (b - a) * (1 - gl));
        x.save(); x.shadowColor = `rgba(240,205,130,${0.8 * gl})`; x.shadowBlur = 28 * gl;
        x.fillStyle = `rgb(${mix(217, 42)},${mix(179, 48)},${mix(106, 46)})`; x.fillText(ch_, cx, cy); x.restore();
      } else { x.fillStyle = '#2a302e'; x.fillText(ch_, cx, cy); }
    });
    this.tex.needsUpdate = true;
  }
  cellWorld(i) {
    const col = Math.floor(i / 10), row = i % 10;
    const fw = 1.3 * 0.9, fh = 1.95 * 0.92;
    const mx = 62 / 1024 * fw, my = 62 / 1536 * fh;
    const x = fw / 2 - mx - (col + 0.5) * (fw - 2 * mx) / 10;
    const y = fh / 2 - my - (row + 0.5) * (fh - 2 * my) / 10;
    return new THREE.Vector3(x, y, 0).applyMatrix4(this.face.matrixWorld);
  }
}

// ---------- 人物 ----------
function fallbackPerson(color) {
  return () => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 1.0, 4, 12), new THREE.MeshStandardMaterial({ color, roughness: 1 }));
    body.position.y = 0.78;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshStandardMaterial({ color: '#c9b49a' }));
    head.position.y = 1.55;
    g.add(body, head);
    g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    return g;
  };
}

export const MODEL_FILE = {
  shenyan: 'shenyan', zhoubo: 'zhoubo', zhaocheng: 'zhaocheng', liuniang: 'liuniang',
  lusheng: 'lusheng', amu: 'amu', xuwen: 'xuwen',
};
const HEIGHT = { shenyan: 1.72, zhoubo: 1.62, zhaocheng: 1.76, liuniang: 1.6, lusheng: 1.72, amu: 1.7, xuwen: 1.72 };

// 已绑骨并带动作的人物（assets/models/<id>_anim.glb），由 manifest.json 中的 "<id>_anim" 条目决定
let ANIMATED = new Set();
async function loadAnimatedList() {
  try {
    const m = await (await fetch('assets/models/manifest.json')).json();
    ANIMATED = new Set(Object.keys(m).filter((k) => k.endsWith('_anim') && m[k].glb).map((k) => k.slice(0, -5)));
  } catch (e) { ANIMATED = new Set(); }
}

// 动作角色：idle 站立 / talk 说话 / walk 行走 / work 各自的劳作或姿态
function clipRole(name) {
  if (/walk/i.test(name)) return 'walk';
  if (/talking/i.test(name)) return 'talk';
  if (/^idle_loop$/i.test(name)) return 'idle';
  return 'work';
}

export async function makePerson(id, color = '#8a7a66') {
  // 优先使用绑骨并带动作的版本（<id>_anim.glb）
  const anim = ANIMATED.has(id) ? await loadModel(MODEL_FILE[id] + '_anim') : null;
  const src = anim || await loadModel(MODEL_FILE[id]);
  const obj = src ? fit(prep(anim ? src.scene : src.scene.clone(true)), HEIGHT[id]) : fallbackPerson(color)();
  const g = new THREE.Group();
  g.add(obj);
  g.userData.inner = obj;
  if (anim && anim.animations.length) {
    const mixer = new THREE.AnimationMixer(obj);
    const actions = {};
    for (const c of anim.animations) {
      const role = clipRole(c.name);
      if (!actions[role]) actions[role] = mixer.clipAction(c);
    }
    if (!actions.idle) actions.idle = actions.work || Object.values(actions)[0];
    g.userData.mixer = mixer;
    g.userData.actions = actions;
    actions.idle.play();
    g.userData.gait = 'idle';
    mixer.update(Math.random() * 2); // 错开各人的动作相位
  }
  return g;
}

// ---------- 整体搭建 ----------
export async function buildWorld(scene, onProgress = () => {}) {
  await loadAnimatedList();
  const colliders = [];
  const ground = buildGround(scene);
  buildMountains(scene);
  buildTrees(scene);
  buildStones(scene, colliders);
  const stele = new Stele(scene);
  colliders.push({ x: STELE_POS.x, z: STELE_POS.z, r: 1.1 });

  const jobs = [];
  const add = (p) => { jobs.push(p); p.then(() => onProgress(jobs.filter((j) => j.done).length, jobs.length)); return p; };
  const track = (p) => { const q = p.then((v) => { q.done = true; return v; }); return add(q); };
  // 人物先发请求（标题页之后最先用到）
  const peopleP = Promise.all([...ORDER, 'shenyan'].map((id) => track(makePerson(id, PEOPLE[id] && PEOPLE[id].color))));

  // 神道两侧石像生（神道沿 -z）
  const statues = [];
  for (const [z, name, size] of [[-20, 'elephant', 2.6], [-34, 'horse', 2.3], [-56, 'elephant', 2.6], [-70, 'horse', 2.3]]) {
    for (const side of [-1, 1]) {
      statues.push(track(place(scene, name, {
        pos: [side * 4.2, z], size: size, rot: side > 0 ? -Math.PI / 2 : Math.PI / 2,
        fallback: () => { const m = new THREE.Mesh(new THREE.BoxGeometry(1.2, size, 2.6), new THREE.MeshStandardMaterial({ color: '#a7aeaa' })); m.position.y = size / 2; m.castShadow = true; const g = new THREE.Group(); g.add(m); return g; },
      })));
      colliders.push({ x: side * 4.2, z, r: 1.6 });
    }
  }

  // 各工坊
  const P = (id) => PEOPLE[id].pos;
  const owned = {};
  const st = (name, pos, size, rot = 0, by = 'max', r = 1.2, owner = null) => {
    colliders.push({ x: pos[0], z: pos[1], r });
    const p = place(scene, name, { pos, size, rot, by, site: true });
    if (owner) p.then((o) => (owned[owner] = owned[owner] || []).push(o));
    return track(p);
  };
  // 周伯：将成的石象 + 石作台
  st('elephant', [P('zhoubo')[0] - 3.2, P('zhoubo')[1] - 1.5], 2.0, Math.PI * 0.5, 'y', 1.7);
  st('mason_bench', [P('zhoubo')[0] - 0.4, P('zhoubo')[1] + 1.6], 1.6, 0.3, 'max', 1.2, 'zhoubo');
  st('work_shed', [-16, -11], 4.6, 0.2, 'y', 2.4);
  // 赵成：拖排青石
  st('stone_sledge', [P('zhaocheng')[0] + 2.2, P('zhaocheng')[1] - 0.6], 2.4, -0.4, 'max', 1.5, 'zhaocheng');
  // 柳娘：矮屋 + 织作案
  owned.liuniang = [buildHouse(scene, P('liuniang')[0] - 4.5, P('liuniang')[1], Math.PI / 2)];
  colliders.push({ x: P('liuniang')[0] - 4.5, z: P('liuniang')[1], r: 3.4 });
  st('weaving_table', [P('liuniang')[0] - 1.2, P('liuniang')[1] + 1.3], 1.3, 0.2, 'max', 0.8, 'liuniang');
  // 陆生：画案 + 未成石兽
  st('sketch_table', [P('lusheng')[0] + 0.6, P('lusheng')[1] + 1.4], 1.5, -0.3, 'max', 0.9, 'lusheng');
  st('rough_beast', [P('lusheng')[0] + 3.2, P('lusheng')[1] - 1.0], 2.0, -Math.PI / 2, 'y', 1.5, 'lusheng');
  // 阿木：屋架
  st('timber_frame', [P('amu')[0] - 3.4, P('amu')[1] - 0.5], 4.2, 0.4, 'max', 2.2, 'amu');
  // 许文：工棚 + 书案
  st('work_shed', [P('xuwen')[0] + 2.6, P('xuwen')[1] - 0.8], 4.4, -0.3, 'y', 2.0, 'xuwen');
  st('scribe_desk', [P('xuwen')[0] + 1.3, P('xuwen')[1] + 0.2], 1.3, -0.3, 'max', 0.8, 'xuwen');
  st('work_shed', [15, -40], 4.6, -0.4, 'y', 2.4);

  // 人物：并行加载；场景道具在后台继续，ready 在全部就位后兑现
  const people = {};
  const loaded = await peopleP;
  ORDER.forEach((id, i) => {
    const g = loaded[i];
    const [x, z] = PEOPLE[id].pos;
    g.position.set(x, 0, z);
    g.rotation.y = Math.atan2(-x, 2.5); // 面向神道
    scene.add(g);
    people[id] = g;
    colliders.push({ x, z, r: 0.5, person: id });
  });
  const player = loaded[ORDER.length];
  player.position.copy(START_POS);
  player.rotation.y = Math.PI;
  scene.add(player);

  const ready = Promise.all(jobs);
  return { ground, stele, people, player, colliders, owned, ready };
}

export { heightAt };
