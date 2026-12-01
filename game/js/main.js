// 《无名碑》主流程：序章 → 第一幕（三日六人）→ 第二幕（取舍）→ 第三幕（碑上无我）
// → 落凿 → 第四幕（告别与落款）→ 尾声（六百年后）。
import * as THREE from 'three';
import {
  CAPACITY, SIGNATURE, hanCount, hanOnly, PROLOGUE, DAYS, PEOPLE, ORDER, selfMemory,
  ACT2_INTRO, ACT3_INTRO, ACT4_INTRO, ENDINGS, EPILOGUE_INTRO, BOUNDARY, DEJA_VU,
} from './story.js';
import { showRubbing, ENDING_NAME } from './rubbing.js';
import { erodeCells, interpret, LOST } from './epilogue.js';
import { buildWorld, STELE_POS, START_POS, BOUNDS } from './world.js';
import { initAudio, chisel, step, setWind, toggleMute, playMusic, stopMusic, preloadMusic, initAmbience, updateAmbience } from './audio.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const FAST = params.has('fast');
const sleep = (ms) => new Promise((r) => setTimeout(r, FAST ? Math.min(ms, 30) : ms));

// ---------------- 存档 ----------------
const SAVE_KEY = 'nameless-stele-save-v1';
const fresh = () => ({ v: 1, run: Date.now(), stage: 'prologue', visited: [], deeds: {}, sel: {}, cells: null, signed: null, ending: null });
let state = fresh();
function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch (e) { /* 无痕模式等 */ } }
function loadSave() {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s && s.v === 1 && s.stage) return s; } catch (e) { /* ignore */ }
  return null;
}

// 碑林：每一周目刻成的碑都存一份（与当前存档分开，「再来一次」不会清掉）
const ARCHIVE_KEY = 'nameless-stele-archive-v1';
function loadArchive() {
  try { const a = JSON.parse(localStorage.getItem(ARCHIVE_KEY)); if (Array.isArray(a)) return a; } catch (e) { /* ignore */ }
  return [];
}
function archiveRun() {
  if (!state.run) state.run = Date.now();
  const rec = { id: state.run, t: Date.now(), cells: state.cells, signed: state.signed, ending: state.ending, deeds: state.deeds, sel: state.sel };
  const runs = [rec, ...loadArchive().filter((r) => r.id !== rec.id)].slice(0, 40);
  try { localStorage.setItem(ARCHIVE_KEY, JSON.stringify(runs)); } catch (e) { /* ignore */ }
}
// 上一周目（二周目起的「似曾相识」）：最近一块不属于本周目的碑
let prevRun = null;
function findPrevRun() { prevRun = loadArchive().find((r) => r.id !== state.run) || null; }

// ---------------- 渲染 ----------------
const canvas = $('#scene');
// 画质：手机 / 低内存设备默认用低档；?hq / ?lq 可强制。运行中若帧率不足，再逐级降分辨率、关软阴影
const LOW = params.has('lq') || (!params.has('hq') && (matchMedia('(pointer: coarse)').matches || (navigator.deviceMemory || 8) <= 4));
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !LOW || devicePixelRatio < 2, powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio, LOW ? 1.5 : 2);
renderer.setPixelRatio(pixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = LOW ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 600);
camera.position.set(0, 3, 12);

const hemi = new THREE.HemisphereLight('#e8ebe8', '#7a7262', 1.4);
const sun = new THREE.DirectionalLight('#fff4e2', 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(LOW ? 1024 : 2048, LOW ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 120 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(hemi, sun, sun.target);

const LIGHTS = {
  morning: { fog: '#d4d6d1', sky: '#d4d6d1', sun: '#fff1dc', si: 2.1, hemi: 1.35, dir: [30, 22, 12], near: 18, far: 230 },
  noon: { fog: '#d6d7d2', sky: '#d6d7d2', sun: '#ffffff', si: 2.5, hemi: 1.5, dir: [10, 40, 8], near: 25, far: 260 },
  dusk: { fog: '#d2c9bc', sky: '#d2c9bc', sun: '#ffd2a3', si: 1.8, hemi: 1.1, dir: [-32, 14, -6], near: 14, far: 210 },
  stele: { fog: '#cfd2cd', sky: '#cfd2cd', sun: '#fff3e0', si: 1.9, hemi: 1.3, dir: [14, 18, 22], near: 16, far: 220 },
  later: { fog: '#c3c8ca', sky: '#c3c8ca', sun: '#e6eef2', si: 1.3, hemi: 1.15, dir: [-10, 25, 18], near: 10, far: 180 },
};
let sunDir = new THREE.Vector3(30, 22, 12);
function setLight(name) {
  const L = LIGHTS[name];
  scene.fog = new THREE.Fog(L.fog, L.near, L.far);
  scene.background = new THREE.Color(L.sky);
  document.body.style.background = L.sky;
  sun.color.set(L.sun); sun.intensity = L.si; hemi.intensity = L.hemi;
  sunDir = new THREE.Vector3(...L.dir);
}
setLight('morning');

// 自适应：每 2 秒看一次平均帧时，持续偏慢就降一级（只降不升，避免来回跳）
const perf = { acc: 0, n: 0, slow: 0 };
function adaptQuality(dt) {
  if (document.hidden || mode === 'title') return;
  perf.acc += dt; perf.n++;
  if (perf.acc < 2) return;
  const avg = perf.acc / perf.n;
  perf.acc = 0; perf.n = 0;
  perf.slow = avg > 1 / 40 ? perf.slow + 1 : 0;
  if (perf.slow < 2) return;
  perf.slow = 0;
  if (pixelRatio > 1) {
    pixelRatio = Math.max(1, pixelRatio - 0.25);
    renderer.setPixelRatio(pixelRatio); resize();
  } else if (renderer.shadowMap.type !== THREE.BasicShadowMap) {
    renderer.shadowMap.type = THREE.BasicShadowMap;
    sun.shadow.mapSize.set(1024, 1024);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 62 : 50;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------------- 世界 ----------------
let W = null; // { ground, stele, people, player, colliders }
const beacon = (() => {
  const g = new THREE.CylinderGeometry(0.35, 0.6, 7, 16, 1, true);
  g.translate(0, 3.5, 0);
  const m = new THREE.MeshBasicMaterial({ color: '#fff8e8', transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const mesh = new THREE.Mesh(g, m);
  mesh.visible = false;
  scene.add(mesh);
  return mesh;
})();

// 石粉
const dust = (() => {
  const N = 60;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N * 3), 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#e8e6e0', size: 0.025, transparent: true, opacity: 0.9, depthWrite: false }));
  pts.userData = { vel: new Float32Array(N * 3), life: new Float32Array(N), n: N, next: 0 };
  pts.frustumCulled = false;
  scene.add(pts);
  return pts;
})();
function puff(p) {
  const d = dust.userData, pos = dust.geometry.attributes.position.array;
  for (let k = 0; k < 8; k++) {
    const i = d.next = (d.next + 1) % d.n;
    pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z + 0.01;
    d.vel[i * 3] = (Math.random() - 0.5) * 0.5; d.vel[i * 3 + 1] = Math.random() * 0.4; d.vel[i * 3 + 2] = Math.random() * 0.5;
    d.life[i] = 1;
  }
}
function updateDust(dt) {
  const d = dust.userData, pos = dust.geometry.attributes.position.array;
  for (let i = 0; i < d.n; i++) {
    if (d.life[i] <= 0) { pos[i * 3 + 1] = -100; continue; }
    d.life[i] -= dt * 0.9;
    d.vel[i * 3 + 1] -= dt * 0.9;
    for (let a = 0; a < 3; a++) pos[i * 3 + a] += d.vel[i * 3 + a] * dt;
  }
  dust.geometry.attributes.position.needsUpdate = true;
}

// ---------------- 相机 ----------------
let camMode = 'follow';
let yaw = 0;
const camGoal = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
const camLook = new THREE.Vector3(0, 1, 0);
let camEase = 2.5;
function shot(pos, look, ease = 2.2) {
  camMode = 'shot'; camEase = ease;
  camGoal.pos.copy(pos); camGoal.look.copy(look);
}
function cut(pos, look) { shot(pos, look); camera.position.copy(pos); camLook.copy(look); camera.lookAt(camLook); }
function follow() { camMode = 'follow'; camEase = 3; }

// ---------------- 输入 ----------------
const keys = new Set();
let mode = 'title'; // title | explore | busy
let moveTarget = null;
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (mode === 'explore' && (e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter')) { e.preventDefault(); tryInteract(); }
  if (e.code === 'KeyJ' && (mode === 'explore' || !$('#journal').classList.contains('hidden'))) toggleJournal();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

const ray = new THREE.Raycaster();
let down = null;
canvas.addEventListener('pointerdown', (e) => { initAudio(); down = { x: e.clientX, y: e.clientY, yaw, moved: false }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!down) return;
  const dx = e.clientX - down.x;
  if (Math.abs(dx) > 8) down.moved = true;
  if (down.moved && mode === 'explore') yaw = down.yaw - dx * 0.006;
});
canvas.addEventListener('pointerup', (e) => {
  const d = down; down = null;
  if (!d || d.moved || mode !== 'explore' || !W) return;
  const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  // 点人物
  for (const id of ORDER) {
    if (ray.intersectObject(W.people[id], true).length) {
      const p = W.people[id].position;
      if (p.distanceTo(W.player.position) < 2.8) { tryInteract(id); return; }
      moveTarget = { pos: p.clone(), talk: id }; return;
    }
  }
  const hit = ray.intersectObject(W.ground, false)[0];
  if (hit) moveTarget = { pos: hit.point.clone() };
});

// ---------------- UI ----------------
function show(el, on = true) { (typeof el === 'string' ? $(el) : el).classList.toggle('hidden', !on); }
function letterbox(on) { show('#letterbox', on); document.body.classList.toggle('boxed', on); show('#hud', !on && mode === 'explore'); }
async function fade(on, dark = false) {
  const f = $('#fade');
  f.classList.toggle('dark', dark);
  f.classList.toggle('on', on);
  await sleep(1250);
}
function toast(text) {
  const t = $('#toast');
  t.classList.add('hidden'); void t.offsetWidth;
  t.textContent = text; show(t);
}
function hint(text) { const h = $('#hint'); h.textContent = text || ''; show(h, !!text); }

let advance = null;
function waitAdvance() { return new Promise((r) => { advance = r; }); }
function fireAdvance() { if (advance) { const a = advance; advance = null; a(); } }
const dialogEl = $('#dialog');
const subEl = $('#subtitle');
const vigEl = $('#vignette');
let sayDepth = 0, autoMode = false, skipMode = false, choosing = false;
const backlog = [];

// 任意处点击推进（按钮、回看、编辑器等除外）
document.addEventListener('click', (e) => {
  if (!sayDepth || choosing || !$('#backlog').classList.contains('hidden')) return;
  if (e.target.closest('button, #backlog, #dlgtools, #editor, #journal, #confirm, #memcard, #card')) return;
  fireAdvance();
});
addEventListener('keydown', (e) => {
  if (!sayDepth || choosing || e.defaultPrevented) return;
  if (['Space', 'Enter', 'KeyE'].includes(e.code) && $('#backlog').classList.contains('hidden')) { e.preventDefault(); fireAdvance(); }
  if (e.code === 'KeyA') toggleTool('auto');
  if (e.code === 'KeyF') toggleTool('skip');
  if (e.code === 'KeyL') toggleBacklog();
});
function toggleTool(t) {
  if (t === 'auto') { autoMode = !autoMode; if (autoMode) skipMode = false; }
  if (t === 'skip') { skipMode = !skipMode; if (skipMode) autoMode = false; }
  $('#dlgtools [data-tool=auto]').classList.toggle('on', autoMode);
  $('#dlgtools [data-tool=skip]').classList.toggle('on', skipMode);
  if (autoMode || skipMode) fireAdvance();
}
function toggleBacklog(force) {
  const b = $('#backlog');
  const open = force ?? b.classList.contains('hidden');
  if (open) {
    b.querySelector('.list').innerHTML = backlog.map((l) => l.s
      ? `<div class="bl"><b>${l.s}</b>${l.t}</div>` : `<div class="bl narr">${l.t}</div>`).join('') || '<p class="empty">还没有对白。</p>';
    show(b); b.querySelector('.list').scrollTop = 1e9;
  } else show(b, false);
}
document.querySelectorAll('#dlgtools button').forEach((btn) => btn.onclick = (e) => {
  e.stopPropagation(); const t = btn.dataset.tool; if (t === 'log') toggleBacklog(true); else toggleTool(t);
});
$('#backlog .close').onclick = () => toggleBacklog(false);

async function typeLine(el, text) {
  if (FAST || skipMode) { el.textContent = text; return; }
  el.textContent = '';
  let skip = false;
  const onSkip = () => { skip = true; };
  advance = onSkip;
  for (const ch of text) {
    if (skip || skipMode) break;
    el.textContent += ch;
    await new Promise((r) => setTimeout(r, 32));
  }
  el.textContent = text;
  if (advance === onSkip) advance = null;
}

async function waitLine(text) {
  if (FAST) return waitAdvance();
  if (skipMode) { await sleep(140); advance = null; return; }
  if (autoMode) { await Promise.race([waitAdvance(), sleep(1300 + [...text].length * 110)]); advance = null; return; }
  return waitAdvance();
}

// 锁定图小窗：交替两张图做淡入淡出
let vigSrc = null;
function vignette(src, caption = '', ink = false) {
  document.body.classList.toggle('has-vignette', !!src);
  if (!src) { show(vigEl, false); vigSrc = null; return; }
  show(vigEl); vigEl.classList.toggle('ink', ink);
  vigEl.querySelector('figcaption').textContent = caption;
  if (src === vigSrc) return;
  vigSrc = src;
  const [a, b] = vigEl.querySelectorAll('img');
  const next = a.classList.contains('on') ? b : a, prev = next === a ? b : a;
  next.src = src;
  next.classList.remove('on'); void next.offsetWidth; next.classList.add('on');
  prev.classList.remove('on');
}
const lockImg = (id, kind) => `assets/lock/${id}_${kind}.webp`;
const NAME2ID = Object.fromEntries([...ORDER.map((id) => [PEOPLE[id].name, id]), ['沈砚', 'shenyan']]);

const isAction = (t) => /^（[^（）]*）$/.test(t.trim());

// who：本段对话的对象（走访时）——旁白配人物全身，说话配手部特写，并驱动其说话动作
async function say(lines, { who = null, pictures = null } = {}) {
  sayDepth++; show('#dlgtools');
  try {
    for (const ln of lines) {
      if (ln.card) { show(dialogEl, false); show(subEl, false); vignette(null); await card(ln.card); continue; }
      backlog.push(ln); if (backlog.length > 300) backlog.shift();
      if (pictures) { const v = pictures(ln); vignette(v && v.src, v && v.caption, v && v.ink); }
      else if (who) {
        const sid = NAME2ID[ln.s];
        if (!ln.s) vignette(lockImg(who, 'front'), PEOPLE[who].place);
        else if (sid) vignette(lockImg(sid, 'hand'), '');
      }
      const npc = who && ln.s === PEOPLE[who].name && W.people[who];
      if (npc && !isAction(ln.t)) setGait(npc, 'talk');
      if (!ln.s) {
        show(dialogEl, false); show(subEl);
        await typeLine(subEl.querySelector('span'), ln.t);
      } else {
        show(subEl, false); show(dialogEl);
        const act = isAction(ln.t);
        dialogEl.classList.toggle('action', act);
        dialogEl.classList.remove('narr');
        dialogEl.querySelector('.who').textContent = ln.s;
        dialogEl.querySelector('.choices').innerHTML = '';
        await typeLine(dialogEl.querySelector('.line'), act ? ln.t.trim().slice(1, -1) : ln.t);
      }
      await waitLine(ln.t);
      if (npc) setGait(npc, 'idle');
    }
  } finally {
    sayDepth--;
    if (!sayDepth) { show(dialogEl, false); show(subEl, false); show('#dlgtools', false); }
  }
}

function choose(prompt, options, { cards = false, prev = null } = {}) {
  skipMode = false; autoMode = false; toggleTool('none');
  choosing = true;
  document.body.classList.add('choosing');
  return new Promise((resolve) => {
    show(subEl, false); show(dialogEl);
    dialogEl.classList.add('choosing');
    dialogEl.classList.remove('action');
    dialogEl.classList.toggle('narr', !prompt.s);
    dialogEl.querySelector('.who').textContent = prompt.s || '';
    dialogEl.querySelector('.line').textContent = prompt.t || '';
    const box = dialogEl.querySelector('.choices');
    box.classList.toggle('cards', cards);
    box.innerHTML = '';
    for (const [key, label] of options) {
      const b = document.createElement('button');
      b.innerHTML = cards ? `<small>${key === 'a' ? '做' : '或者'}${key === prev ? '<em class="prev-mark">上回</em>' : ''}</small>${label}` : label;
      b.onclick = (ev) => {
        ev.stopPropagation();
        choosing = false;
        document.body.classList.remove('choosing');
        dialogEl.classList.remove('choosing'); box.innerHTML = ''; show(dialogEl, false);
        backlog.push({ s: '沈砚', t: `（${label}）` });
        resolve(key);
      };
      box.appendChild(b);
    }
  });
}

// 记忆以物件特写定格
async function memoryCards(id) {
  const p = PEOPLE[id];
  for (const [i, m] of p.memories.entries()) {
    const mc = $('#memcard');
    mc.querySelector('img').src = lockImg(id, i === 0 ? 'object' : 'hand');
    mc.querySelector('h3').textContent = m.title;
    mc.querySelector('.mc-obj').textContent = `${p.name} · ${m.obj}`;
    mc.querySelector('.mc-detail').textContent = m.detail;
    show(mc); mc.style.animation = 'none'; void mc.offsetWidth; mc.style.animation = '';
    await Promise.race([new Promise((r) => { mc.onclick = r; }), sleep(FAST ? 30 : 60000)]);
    show(mc, false);
    await sleep(250);
  }
}

async function card(text) {
  const c = $('#card');
  c.querySelector('span').textContent = text;
  show(c); c.classList.remove('show'); void c.offsetWidth; c.classList.add('show');
  await Promise.race([sleep(2600), new Promise((r) => { c.onclick = r; })]);
  c.classList.remove('show');
  await sleep(700);
  show(c, false);
}

function confirmBox(msg) {
  return new Promise((resolve) => {
    const c = $('#confirm');
    c.querySelector('.msg').textContent = msg;
    show(c);
    c.querySelector('.yes').onclick = () => { show(c, false); resolve(true); };
    c.querySelector('.no').onclick = () => { show(c, false); resolve(false); };
  });
}

// 记忆册
function allMemories() {
  const out = [];
  for (const id of ORDER) if (state.visited.includes(id)) PEOPLE[id].memories.forEach((m, i) => out.push({ ...m, who: PEOPLE[id].name, id, i }));
  return out;
}
function toggleJournal(force) {
  const j = $('#journal');
  const open = force ?? j.classList.contains('hidden');
  if (open) {
    const mems = allMemories();
    j.querySelector('.list').innerHTML = mems.length ? mems.map((m) => `
      <div class="mem"><img src="${lockImg(m.id, m.i === 0 ? 'object' : 'hand')}" alt="" loading="lazy"><h4>${m.title}</h4><div class="meta">${m.who} · ${m.obj}</div><p>${m.detail}</p></div>`).join('')
      : '<p class="empty">还没有记下任何人。</p>';
    show(j); mode = mode === 'explore' ? 'journal' : mode;
  } else {
    show(j, false); if (mode === 'journal') mode = 'explore';
  }
}
$('#btn-journal').onclick = () => toggleJournal(true);
$('#journal .close').onclick = () => toggleJournal(false);
$('#btn-sound').onclick = () => { initAudio(); $('#btn-sound').textContent = toggleMute() ? '静' : '声'; };

// ---------------- 第一幕：走访 ----------------
function dayIndex() { return Math.min(Math.floor(state.visited.length / 2), 2); }
function currentTarget() { return ORDER.find((id) => !state.visited.includes(id)) || null; }

function updateGoal() {
  const t = currentTarget();
  const d = DAYS[dayIndex()];
  $('#day').textContent = d.title;
  if (t) {
    const p = PEOPLE[t];
    $('#goal').textContent = `去${p.place}，找${p.role}${p.name}`;
    beacon.position.set(p.pos[0], 0, p.pos[1]);
    beacon.visible = true;
  } else {
    beacon.visible = false;
  }
}

let nearId = null;
function updatePrompt() {
  if (mode !== 'explore') { show('#prompt', false); return; }
  let best = null, bd = 2.8;
  for (const id of ORDER) {
    const d = W.people[id].position.distanceTo(W.player.position);
    if (d < bd) { bd = d; best = id; }
  }
  nearId = best;
  const pr = $('#prompt');
  if (!best) { show(pr, false); return; }
  const p = PEOPLE[best];
  const tgt = currentTarget();
  pr.textContent = best === tgt ? `与${p.name}交谈` : state.visited.includes(best) ? `${p.name}` : `${p.name}（正忙）`;
  show(pr);
}
$('#prompt').onclick = () => tryInteract();

let busy = false;
async function tryInteract(id = nearId) {
  if (!id || busy || mode !== 'explore') return;
  busy = true;
  moveTarget = null;
  try {
    if (id === currentTarget()) await visit(id);
    else await idleTalk(id);
  } finally { busy = false; }
}

function faceEachOther(id) {
  const npc = W.people[id], pl = W.player;
  const a = npc.position, b = pl.position;
  pl.rotation.y = Math.atan2(a.x - b.x, a.z - b.z);
  npc.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
  // 双人镜头：从主角肩后斜看对方
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const dir = a.clone().sub(b).normalize();
  const side = new THREE.Vector3(dir.z, 0, -dir.x);
  // 在肩后左右两侧、远近几档里挑一个不被石像、工棚挡住的机位
  const look = mid.clone().add(new THREE.Vector3(0, 0.72, 0));
  let best = null, bestScore = -Infinity;
  for (const sgn of [1, -1]) for (const back of [2.6, 2.0, 1.5]) {
    const c = b.clone().addScaledVector(dir, -back).addScaledVector(side, 1.5 * sgn).add(new THREE.Vector3(0, 1.55, 0));
    let clear = Infinity;
    for (const col of W.colliders) {
      if (col.person) continue;
      // 机位本身与「机位→看点」连线到障碍物的最近距离
      const ab = new THREE.Vector2(look.x - c.x, look.z - c.z), ap = new THREE.Vector2(col.x - c.x, col.z - c.z);
      const tt = THREE.MathUtils.clamp(ap.dot(ab) / ab.lengthSq(), 0, 1);
      const d = Math.hypot(c.x + ab.x * tt - col.x, c.z + ab.y * tt - col.z) - col.r;
      clear = Math.min(clear, d);
    }
    const score = Math.min(clear, 1.2) + back * 0.1;
    if (score > bestScore) { bestScore = score; best = c; }
  }
  shot(best, look, 2.4);
}

async function idleTalk(id) {
  mode = 'busy'; show('#hud', false); show('#prompt', false);
  const p = PEOPLE[id];
  faceEachOther(id);
  const line = state.visited.includes(id)
    ? { s: p.name, t: { zhoubo: '（他又低头去看石纹了。）', zhaocheng: '还有一趟，回头再说！', liuniang: '（她点点头，针没有停。）', lusheng: '光要变了，我得赶这一笔。', amu: '沈哥，回头再来帮我看榫！', xuwen: '册子还没誊完。' }[id] }
    : { s: '', t: `${p.name}正忙着。先去找${PEOPLE[currentTarget()].name}吧。` };
  await say([line], { who: state.visited.includes(id) ? id : null });
  vignette(null);
  setGait(W.people[id], 'work');
  follow(); mode = 'explore'; show('#hud');
}

async function visit(id) {
  mode = 'busy'; show('#hud', false); show('#prompt', false); beacon.visible = false;
  letterbox(true);
  const p = PEOPLE[id];
  faceEachOther(id);
  setGait(W.people[id], 'idle');
  playMusic(id);
  await say(p.visit, { who: id });
  vignette(lockImg(id, 'hand'));
  const key = await choose({ s: '', t: '你——' }, [['a', p.deeds.a.label], ['b', p.deeds.b.label]], { cards: true, prev: prevRun && prevRun.deeds && prevRun.deeds[id] });
  state.deeds[id] = key;
  if (id === 'zhoubo' && key === 'a') {
    const sp = W.people.zhoubo.position.clone().add(new THREE.Vector3(-1.6, 1.4, -1.0));
    for (let i = 0; i < 3; i++) { chisel(0.8); puff(sp); await sleep(350); }
  }
  if (id === 'amu' && key === 'a') { chisel(1.2); await sleep(200); }
  await say(p.deeds[key].after, { who: id });
  state.visited.push(id);
  save();
  vignette(null);
  await memoryCards(id);
  letterbox(false);
  stopMusic(4);
  setGait(W.people[id], 'work');
  const nxt = currentTarget(); if (nxt) preloadMusic(nxt);

  const done = state.visited.length;
  if (done === ORDER.length) { await act2(); return; }
  if (done % 2 === 0) { await nextDay(); return; }
  follow(); mode = 'explore'; show('#hud'); updateGoal();
}

async function nextDay() {
  await fade(true, true);
  await card(DAYS[dayIndex()].title);
  startDay();
  await fade(false);
}

function startDay() {
  const d = DAYS[dayIndex()];
  setLight(d.light);
  resetPeople();
  W.player.position.copy(START_POS);
  W.player.rotation.y = Math.PI;
  yaw = 0;
  follow();
  camera.position.copy(W.player.position).add(new THREE.Vector3(0, 3.2, 6));
  mode = 'explore';
  show('#hud'); letterbox(false);
  updateGoal();
  hint(matchMedia('(pointer: coarse)').matches ? '点击地面行走 · 拖动转视角 · 靠近人物点按钮交谈' : 'WASD / 方向键行走 · 点击地面前往 · 拖动转视角 · E 交谈 · J 记忆');
  setTimeout(() => hint(''), 9000);
}

function resetPeople() {
  for (const id of ORDER) {
    const g = W.people[id];
    const [x, z] = PEOPLE[id].pos;
    g.visible = true;
    g.position.set(x, 0, z);
    g.rotation.y = Math.atan2(-x, 2.5);
    setGait(g, 'work');
  }
  W.player.visible = true;
}

// ---------------- 序章 ----------------
async function prologue() {
  mode = 'busy'; letterbox(true); show('#hud', false);
  stopMusic(3); preloadMusic('zhoubo');
  setLight('morning');
  W.player.visible = true;
  // S0-1 余石远景：极缓横移
  cut(new THREE.Vector3(-9, 4.5, 16), STELE_POS.clone().add(new THREE.Vector3(0, 1.2, -4)));
  shot(new THREE.Vector3(-5, 4, 14), STELE_POS.clone().add(new THREE.Vector3(0, 1.2, -4)), 0.25);
  await fade(false, true);
  await say(PROLOGUE.slice(0, 3));
  // S0-2 石碑近景
  shot(STELE_POS.clone().add(new THREE.Vector3(0.6, 1.5, 2.4)), STELE_POS.clone().add(new THREE.Vector3(0, 1.4, 0)), 1.2);
  await say(PROLOGUE.slice(3, 4));
  if (prevRun) await say(DEJA_VU);
  // S0-3 背影
  shot(START_POS.clone().add(new THREE.Vector3(0.4, 1.6, 2.6)), STELE_POS.clone().add(new THREE.Vector3(0, 1.2, 0)), 1.2);
  await say(PROLOGUE.slice(4));
  state.stage = 'act1'; save();
  letterbox(false);
  await card('第一幕 · 众生有名');
  await card(DAYS[0].title);
  startDay();
}

// ---------------- 编辑：第二、三幕 ----------------
function mems(withSelf) {
  const list = [];
  for (const id of ORDER) for (const m of PEOPLE[id].memories) list.push({ ...m, who: id });
  if (withSelf) list.push({ ...selfMemory(state.deeds), who: 'self' });
  return list;
}
function compose(withSelf) {
  let text = '';
  const spans = [];
  for (const m of mems(withSelf)) {
    const v = state.sel[m.id] || 'none';
    if (v === 'none') continue;
    const t = hanOnly(m[v]);
    spans.push({ id: m.id, from: [...text].length, len: [...t].length });
    text += t;
  }
  const chars = [...text];
  const cells = Array.from({ length: CAPACITY }, (_, i) => chars[i] || '');
  return { chars, cells, spans, over: chars.slice(CAPACITY).join('') };
}

function renderGrid(el, cells, { reserve = false, spans = [], lost = false } = {}) {
  el.innerHTML = '';
  cells.forEach((c, i) => {
    const d = document.createElement('div');
    d.className = 'c';
    if (c === LOST && lost) d.classList.add('lost');
    else d.textContent = c;
    if (reserve && i >= CAPACITY - 4 && !c) d.classList.add('resv');
    if (state.signed && i >= CAPACITY - 3 && c) d.classList.add('sig');
    d.dataset.i = i;
    el.appendChild(d);
  });
  el.onmouseover = (e) => {
    const i = +e.target.dataset.i;
    const sp = spans.find((s) => i >= s.from && i < s.from + s.len);
    highlight(sp && sp.id);
  };
  el.onmouseleave = () => highlight(null);
}
let lastSpans = [];
function highlight(id) {
  document.querySelectorAll('.frag').forEach((f) => f.classList.toggle('hl', f.dataset.id === id));
  const sp = lastSpans.find((s) => s.id === id);
  document.querySelectorAll('#ed-grid .c').forEach((c, i) => c.classList.toggle('hl', !!sp && i >= sp.from && i < sp.from + sp.len));
}

function renderEditor(phase) {
  const withSelf = phase === 'act3';
  const list = $('#ed-list');
  const groups = [...ORDER, ...(withSelf ? ['self'] : [])];
  const all = mems(withSelf);
  list.innerHTML = '';
  for (const g of groups) {
    const box = document.createElement('div');
    box.className = 'ed-person' + (g === 'self' ? ' self' : '');
    box.innerHTML = `<h4>${g === 'self' ? '刻碑者：沈砚' : PEOPLE[g].name + ' · ' + PEOPLE[g].role}</h4>`;
    for (const m of all.filter((x) => x.who === g)) {
      const v = state.sel[m.id] || 'none';
      const f = document.createElement('div');
      f.className = 'frag on-' + v; f.dataset.id = m.id;
      const pv = prevRun && prevRun.sel ? { full: '上回：全文', short: '上回：简述', none: '上回：舍去' }[prevRun.sel[m.id] || 'none'] : '';
      f.innerHTML = `<div class="t">${m.title}<small>${m.obj}</small>${pv ? `<em class="prev-mark">${pv}</em>` : ''}</div>
        <div class="d">${m.detail}</div>
        <div class="v">${v === 'none' ? '（不刻）' : hanOnly(m[v])}</div>
        <div class="opts">
          <button data-v="full" class="${v === 'full' ? 'sel' : ''}">全文 ${hanCount(m.full)}</button>
          <button data-v="short" class="${v === 'short' ? 'sel' : ''}">简述 ${hanCount(m.short)}</button>
          <button data-v="none" class="${v === 'none' ? 'sel' : ''}">舍去</button>
        </div>`;
      f.title = m.detail;
      f.querySelectorAll('button').forEach((b) => b.onclick = () => { state.sel[m.id] = b.dataset.v; save(); renderEditor(phase); });
      f.onmouseenter = () => highlight(m.id);
      f.onmouseleave = () => highlight(null);
      box.appendChild(f);
    }
    list.appendChild(box);
  }
  const { chars, cells, spans, over } = compose(withSelf);
  lastSpans = spans;
  renderGrid($('#ed-grid'), cells, { reserve: withSelf, spans });
  const used = chars.length;
  $('#ed-used').textContent = used;
  $('.cap').classList.toggle('over', used > CAPACITY);
  $('#ed-left').textContent = used > CAPACITY ? `溢出 ${used - CAPACITY} 字` : `余 ${CAPACITY - used} 格`;
  const note = $('#ed-note');
  let html = phase === 'act2' ? '落凿之前，都还能改。指向一段记忆，可在碑面上看到它占的字位。' : `碑尾余 ${Math.max(0, CAPACITY - used)} 格。落款需空一格再刻三字（共四格）。`;
  if (over) html += `<div class="overflow">石不能尽言：${over}</div>`;
  note.innerHTML = html;
  W.stele.draw(cells);
  $('#ed-carve').disabled = used > CAPACITY;
  $('#ed-done').disabled = used > CAPACITY;
}

function openEditor(phase) {
  return new Promise((resolve) => {
    $('#ed-title').textContent = phase === 'act2' ? '石不能尽言' : '碑上无我';
    show('#ed-done', phase === 'act2');
    show('#ed-carve', phase === 'act3');
    show('#editor');
    renderEditor(phase);
    $('#ed-done').onclick = () => { show('#editor', false); resolve(); };
    $('#ed-carve').onclick = async () => {
      const { chars } = compose(true);
      const ok = await confirmBox(`铭刻不可逆。\n将刻下 ${chars.length} 字，碑面余 ${CAPACITY - chars.length} 格。\n落凿之后，不能再改。`);
      if (ok) { show('#editor', false); resolve(); }
    };
  });
}

// 沈砚立在碑左侧（碑文自右列起刻，不挡字）
function placeAtStele() {
  W.player.position.set(STELE_POS.x - 1.05, 0, STELE_POS.z + 0.8);
  W.player.rotation.y = Math.atan2(STELE_POS.x - W.player.position.x, STELE_POS.z + 0.2 - W.player.position.z);
}

function steleShot(close = false) {
  const s = STELE_POS;
  if (close) shot(s.clone().add(new THREE.Vector3(0, 1.4, 2.1)), s.clone().add(new THREE.Vector3(0, 1.38, 0)), 1.8);
  else shot(s.clone().add(new THREE.Vector3(1.6, 1.9, 4.6)), s.clone().add(new THREE.Vector3(0, 1.2, 0)), 1.5);
}

async function act2() {
  mode = 'busy'; show('#hud', false); beacon.visible = false;
  await fade(true, true);
  state.stage = 'act2'; save();
  setLight('stele'); resetPeople();
  placeAtStele();
  cut(STELE_POS.clone().add(new THREE.Vector3(1.6, 1.9, 4.6)), STELE_POS.clone().add(new THREE.Vector3(0, 1.2, 0)));
  await fade(false);
  letterbox(true);
  playMusic('choice', { fade: 4 });
  await say(ACT2_INTRO);
  letterbox(false);
  await openEditor('act2');
  await act3();
}

async function act3() {
  state.stage = 'act3'; save();
  letterbox(true);
  steleShot(false);
  playMusic('choice', { fade: 4 });
  const recalls = ORDER.map((id) => PEOPLE[id].deeds[state.deeds[id] || 'b'].recall);
  await say(ACT3_INTRO.slice(0, 2));
  // 他人视角的回忆：写实褪成水墨
  document.body.classList.add('ink');
  await say(recalls, { pictures: (ln) => ({ src: lockImg(NAME2ID[ln.s], 'front'), caption: ln.s, ink: true }) });
  vignette(null);
  document.body.classList.remove('ink');
  await say(ACT3_INTRO.slice(2));
  letterbox(false);
  await openEditor('act3');
  await carve();
}

async function carve() {
  const { cells } = compose(true);
  placeAtStele();
  state.cells = cells; state.stage = 'carved'; save();
  letterbox(true);
  steleShot(true);
  await sleep(1400);
  const n = cells.filter((c) => c).length;
  const per = FAST ? 0 : Math.max(55, Math.min(140, 7000 / Math.max(n, 1)));
  let skip = false;
  const onSkip = () => { skip = true; };
  addEventListener('pointerdown', onSkip, { once: true });
  for (let k = 1; k <= n; k++) {
    W.stele.draw(cells, { upto: k });
    if (!skip) {
      let idx = -1, c = 0;
      for (let i = 0; i < cells.length; i++) if (cells[i] && ++c === k) { idx = i; break; }
      if (idx >= 0) { puff(W.stele.cellWorld(idx)); W.stele.setGlow(idx, 1); }
      chisel(0.6 + Math.random() * 0.4);
      await sleep(per);
    }
  }
  W.stele.draw(cells);
  await sleep(FAST ? 30 : 2200);
  await act4();
}

// ---------------- 第四幕 ----------------
function personStatus(id, sel = state.sel) {
  const vs = PEOPLE[id].memories.map((m) => sel[m.id] || 'none');
  return vs.includes('full') ? 'full' : vs.includes('short') ? 'short' : 'none';
}

async function act4() {
  state.stage = 'act4'; save();
  setLight('dusk');
  playMusic('farewell', { fade: 5 });
  placeAtStele();
  // 众人从神道那头走回余石前，立成半圆
  const walks = ORDER.map((id, i) => {
    const a = (-0.75 + i * 0.3) * Math.PI / 2;
    const g = W.people[id];
    const to = new THREE.Vector3(STELE_POS.x + Math.sin(a) * 4.2, 0, STELE_POS.z + 2.2 + Math.cos(a) * 3.0);
    // 从神道远处、碑的两侧走来（不穿过余石）
    const side = Math.sign(Math.sin(a)) || (i % 2 ? 1 : -1);
    const from = new THREE.Vector3(STELE_POS.x + side * (2.6 + Math.abs(Math.sin(a)) * 2), 0, STELE_POS.z - 9 - i * 1.1);
    g.visible = true;
    return walkTo(g, from, to, FAST ? 0.05 : from.distanceTo(to) / 2.0);
  });
  cut(STELE_POS.clone().add(new THREE.Vector3(-1.2, 2.3, 11.5)), STELE_POS.clone().add(new THREE.Vector3(0, 1.3, -2)));
  shot(STELE_POS.clone().add(new THREE.Vector3(-2.5, 2.6, 10)), STELE_POS.clone().add(new THREE.Vector3(0, 1.1, 2)), 0.5);
  await say(ACT4_INTRO.slice(0, 2));
  await Promise.all(walks);
  await say(ACT4_INTRO.slice(2));
  for (const id of ORDER) {
    const g = W.people[id];
    const look = g.position.clone().add(new THREE.Vector3(0, 1.45, 0));
    const toward = W.player.position.clone().sub(g.position).normalize();
    shot(g.position.clone().addScaledVector(toward, 2.4).add(new THREE.Vector3(0.5, 1.6, 0)), look, 2.2);
    g.rotation.y = Math.atan2(W.player.position.x - g.position.x, W.player.position.z - g.position.z);
    const p = PEOPLE[id];
    const d = p.deeds[state.deeds[id] || 'b'];
    await say([{ s: p.name, t: d.farewell }, { s: p.name, t: p.bye[personStatus(id)] }], { who: id, pictures: () => null });
  }
  await finalChoice();
}

async function finalChoice() {
  const cells = state.cells;
  const tailFree = cells.slice(CAPACITY - 4).every((c) => !c);
  shot(STELE_POS.clone().add(new THREE.Vector3(0.5, 1.5, 2.6)), STELE_POS.clone().add(new THREE.Vector3(0, 1.3, 0)), 3);
  await sleep(1000);
  await say([{ s: '许文', t: '碑尾……落款吗？' }]);
  let ending;
  if (tailFree) {
    const k = await choose({ s: '', t: `碑尾还空着。` }, [['sign', `刻下「${SIGNATURE}」`], ['blank', '不落款，放下凿子']]);
    if (k === 'sign') {
      for (let i = 0; i < 3; i++) {
        cells[CAPACITY - 3 + i] = SIGNATURE[i];
        W.stele.setGlow(CAPACITY - 3 + i, 1);
        W.stele.draw(cells);
        puff(W.stele.cellWorld(CAPACITY - 3 + i)); chisel(1); await sleep(600);
      }
      state.signed = true; ending = 'signed';
    } else { state.signed = false; ending = 'unsigned'; }
  } else {
    state.signed = false; ending = 'full';
  }
  state.cells = cells; state.ending = ending; save();
  archiveRun();
  await say(ENDINGS[ending]);
  shot(STELE_POS.clone().add(new THREE.Vector3(0, 6, 22)), STELE_POS.clone().add(new THREE.Vector3(0, 2, -20)), 0.35);
  for (const id of ORDER) W.people[id].visible = false;
  // 没刻上碑的人，工位上的物件在雾里淡去；只刻了简述的，淡一半
  for (const id of ORDER) {
    const st = personStatus(id);
    if (st !== 'full') fadeObjects(W.owned[id] || [], st === 'none' ? 0 : 0.45, FAST ? 0.05 : 6);
  }
  await say(ENDINGS.after);
  stopMusic(6);
  state.stage = 'epilogue'; save();
  await epilogue();
}

// ---------------- 尾声 ----------------
async function epilogue() {
  mode = 'busy'; show('#hud', false);
  await fade(true, true);
  setLight('later');
  setWind(0.4);
  scene.traverse((o) => { if (o.userData.site) o.visible = false; });
  for (const id of ORDER) W.people[id].visible = false;
  W.player.visible = false;
  beacon.visible = false;
  // 证据隔离：只把碑面残字与物证标记交给解读模块
  const eroded = erodeCells(state.cells);
  if (!state.ending) state.ending = endingOf(state);
  archiveRun(); // 幂等：旧存档直接从尾声继续时也补进碑林
  const traces = tracesOf(state.deeds);
  W.stele.group.rotation.z = 0.05;
  W.stele.group.position.y = -0.25;
  W.stele.draw(eroded, { weather: 1 });
  document.body.classList.add('ink-soft');
  playMusic('later', { fade: 6 });
  cut(STELE_POS.clone().add(new THREE.Vector3(-3.5, 2.2, 6)), STELE_POS.clone().add(new THREE.Vector3(0, 1, 0)));
  shot(STELE_POS.clone().add(new THREE.Vector3(1.5, 1.8, 4.5)), STELE_POS.clone().add(new THREE.Vector3(0, 1.1, 0)), 0.25);
  await fade(false);
  letterbox(true);
  await say(EPILOGUE_INTRO);
  letterbox(false);
  const res = interpret(eroded, { traces });
  renderGrid($('#ep-grid'), eroded, { lost: true });
  const fill = (sel, arr, base) => {
    $(sel).innerHTML = arr.map((t, i) => `<li style="animation-delay:${(base + i) * (FAST ? 0 : 0.35)}s">${t}</li>`).join('');
  };
  fill('#ep-record', res.record, 0);
  fill('#ep-guess', res.guess, res.record.length);
  fill('#ep-unknown', res.unknown, res.record.length + res.guess.length);
  fill('#ep-bg', res.background, res.record.length + res.guess.length + res.unknown.length);
  show('#epilogue');
  $('#ep-rub').onclick = () => showRubbing(rubbingOf(state));
  await new Promise((r) => { $('#ep-next').onclick = r; });
  show('#epilogue', false);
  // 收尾空镜
  letterbox(true);
  shot(STELE_POS.clone().add(new THREE.Vector3(0, 8, 30)), STELE_POS.clone().add(new THREE.Vector3(0, 6, -60)), 0.2);
  await sleep(4500);
  letterbox(false);
  state.stage = 'done'; save();
  $('#boundary').innerHTML = BOUNDARY.map((t) => `<p>${t}</p>`).join('');
  show('#credits');
}

// 证据隔离：解读只拿到残字与物证标记
function tracesOf(deeds) {
  const traces = new Set();
  if (deeds.zhoubo === 'a') traces.add('twoHands');
  return traces;
}
function fmtDate(t) { const d = new Date(t); return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`; }
function endingOf(rec) {
  if (rec.ending) return rec.ending;
  return rec.signed ? 'signed' : rec.cells.slice(CAPACITY - 4).every((c) => c) ? 'full' : 'unsigned';
}
function rubbingOf(rec) {
  const eroded = erodeCells(rec.cells);
  return {
    cells: rec.cells, eroded,
    interp: interpret(eroded, { traces: tracesOf(rec.deeds || {}) }),
    ending: endingOf(rec),
    statuses: Object.fromEntries(ORDER.map((id) => [PEOPLE[id].name, personStatus(id, rec.sel || {})])),
    date: fmtDate(rec.t || rec.run || Date.now()),
  };
}

// ---------------- 碑林 ----------------
function miniGrid(cells) {
  const el = document.createElement('div');
  el.className = 'stele-face mini';
  cells.forEach((c) => {
    const d = document.createElement('div');
    d.className = 'c';
    d.textContent = c && c !== LOST ? c : '';
    el.appendChild(d);
  });
  return el;
}
function openForest() {
  const runs = loadArchive();
  // 结局
  const ends = $('#fo-endings');
  ends.innerHTML = '';
  const seenEnd = Object.keys(ENDING_NAME).filter((k) => runs.some((r) => endingOf(r) === k));
  for (const k of Object.keys(ENDING_NAME)) {
    const n = runs.filter((r) => endingOf(r) === k).length;
    const d = document.createElement('div');
    d.className = 'fo-ending' + (n ? '' : ' locked');
    d.innerHTML = n ? `<b>${ENDING_NAME[k]}</b><small>立过 ${n} 次</small>` : '<b>未立</b>';
    ends.appendChild(d);
  }
  $('#fo-endings-n').textContent = `${seenEnd.length} / ${Object.keys(ENDING_NAME).length}`;
  // 每个人的两个瞬间
  const ppl = $('#fo-people');
  ppl.innerHTML = '';
  let seenDeeds = 0;
  for (const id of ORDER) {
    const p = PEOPLE[id];
    const best = runs.map((r) => personStatus(id, r.sel || {})).sort((a, b) => ['full', 'short', 'none'].indexOf(a) - ['full', 'short', 'none'].indexOf(b))[0];
    const box = document.createElement('div');
    box.className = 'fo-person';
    const tags = ['a', 'b'].map((k) => {
      const seen = runs.some((r) => r.deeds && r.deeds[id] === k);
      if (seen) seenDeeds++;
      return `<span class="deed${seen ? '' : ' unseen'}">${seen ? p.deeds[k].tag : '？'}</span>`;
    }).join('');
    const label = { full: '刻过全文', short: '刻过简述', none: '未上过碑' }[best || 'none'];
    box.innerHTML = `<h4>${p.name}<small>${p.role} · ${label}</small></h4>${tags}`;
    ppl.appendChild(box);
  }
  $('#fo-deeds-n').textContent = `${seenDeeds} / ${ORDER.length * 2}`;
  // 历次碑文
  const list = $('#fo-runs');
  list.innerHTML = '';
  if (!runs.length) list.innerHTML = '<p class="fo-empty">还没有立过碑。</p>';
  for (const r of runs) {
    const card = document.createElement('div');
    card.className = 'fo-run';
    card.appendChild(miniGrid(r.cells));
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.innerHTML = `<b>${ENDING_NAME[endingOf(r)]}</b><br>${fmtDate(r.t)} · 刻 ${r.cells.filter((c) => c).length} 字`;
    card.appendChild(meta);
    const b = document.createElement('button');
    b.textContent = '拓下碑文';
    b.onclick = () => showRubbing(rubbingOf(r));
    card.appendChild(b);
    list.appendChild(card);
  }
  show('#forest');
}
$('#forest .close').onclick = () => show('#forest', false);
$('#btn-forest').onclick = openForest;
$('#btn-forest2').onclick = openForest;
$('#btn-rub').onclick = () => showRubbing(rubbingOf(state));

$('#btn-again').onclick = () => { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ } location.reload(); };

// ---------------- 补间：人物行走、物件淡出 ----------------
const tweens = [];
function walkTo(g, from, to, dur) {
  return new Promise((resolve) => {
    g.position.copy(from);
    g.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
    setGait(g, 'walk', THREE.MathUtils.clamp(from.distanceTo(to) / Math.max(dur, 0.01) / 1.5, 0.8, 1.6));
    tweens.push({ t: 0, dur, linear: true, fn: (k) => {
      g.position.lerpVectors(from, to, k);
      if (k >= 1) { setGait(g, 'idle'); g.rotation.y = Math.atan2(STELE_POS.x - to.x, STELE_POS.z - to.z); resolve(); }
    } });
  });
}
function fadeObjects(objs, target, dur) {
  const mats = [];
  for (const o of objs) o.traverse((m) => {
    if (!m.isMesh) return;
    m.material = m.material.clone(); m.material.transparent = true; m.castShadow = target > 0.2;
    mats.push(m.material);
  });
  tweens.push({ t: 0, dur, fn: (k) => { for (const mt of mats) mt.opacity = 1 + (target - 1) * k; } });
}
function updateTweens(dt) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    tw.t += dt;
    const k = Math.min(1, tw.t / tw.dur);
    tw.fn(tw.linear ? k : k * k * (3 - 2 * k));
    if (k >= 1) tweens.splice(i, 1);
  }
}

// ---------------- 主循环 ----------------
const clock = new THREE.Clock();
let stepAcc = 0, walkPhase = 0, ambAcc = 0;
const tmp = new THREE.Vector3();

function movePlayer(dt) {
  const pl = W.player;
  let ix = 0, iz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iz -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) iz += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  let vx = 0, vz = 0;
  if (ix || iz) {
    moveTarget = null;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    vx = ix * c + iz * s; vz = -ix * s + iz * c;
  } else if (moveTarget) {
    tmp.subVectors(moveTarget.pos, pl.position); tmp.y = 0;
    const d = tmp.length();
    const stopAt = moveTarget.talk ? 1.8 : 0.15;
    if (d < stopAt) {
      const t = moveTarget.talk; moveTarget = null;
      if (t) tryInteract(t);
    } else { vx = tmp.x / d; vz = tmp.z / d; }
  }
  const len = Math.hypot(vx, vz);
  const moving = len > 0.01;
  if (moving) {
    const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight')) ? 6.5 : 3.8;
    vx /= len; vz /= len;
    pl.position.x += vx * speed * dt; pl.position.z += vz * speed * dt;
    const want = Math.atan2(vx, vz);
    let dr = want - pl.rotation.y;
    dr = Math.atan2(Math.sin(dr), Math.cos(dr));
    pl.rotation.y += dr * Math.min(1, dt * 10);
    // 碰撞
    for (const c of W.colliders) {
      const dx = pl.position.x - c.x, dz = pl.position.z - c.z;
      const dd = Math.hypot(dx, dz), r = c.r + 0.35;
      if (dd < r && dd > 1e-4) { pl.position.x = c.x + dx / dd * r; pl.position.z = c.z + dz / dd * r; }
    }
    pl.position.x = THREE.MathUtils.clamp(pl.position.x, BOUNDS.minX, BOUNDS.maxX);
    pl.position.z = THREE.MathUtils.clamp(pl.position.z, BOUNDS.minZ, BOUNDS.maxZ);
    walkPhase += dt * speed * 2.4;
    stepAcc += dt * speed;
    if (stepAcc > 1.1) { stepAcc = 0; step(); }
  } else {
    walkPhase *= 0.9;
  }
  const inner = pl.userData.inner;
  const acts = pl.userData.actions;
  if (acts && acts.walk) {
    setGait(pl, moving ? 'walk' : 'idle', moving ? (len > 0 && (keys.has('ShiftLeft') || keys.has('ShiftRight')) ? 1.6 : 1.0) : 1);
  } else {
    inner.position.y = moving ? Math.abs(Math.sin(walkPhase)) * 0.05 : 0;
    inner.rotation.z = moving ? Math.sin(walkPhase) * 0.035 : 0;
  }
}

function setGait(obj, name, speed = 1) {
  const acts = obj && obj.userData.actions;
  if (!acts) return;
  if (!acts[name]) name = name === 'work' || name === 'talk' ? 'idle' : name;
  if (!acts[name]) return;
  acts[name].timeScale = speed;
  if (obj.userData.gait === name) return;
  const prev = acts[obj.userData.gait];
  const next = acts[name];
  next.reset().play();
  if (prev) prev.crossFadeTo(next, 0.25, false);
  obj.userData.gait = name;
}

function updateCamera(dt) {
  if (camMode === 'follow' && W) {
    const p = W.player.position;
    camGoal.look.set(p.x, 1.25, p.z);
    camGoal.pos.set(p.x + Math.sin(yaw) * 6.2, 3.3, p.z + Math.cos(yaw) * 6.2);
  }
  const k = 1 - Math.exp(-dt * camEase);
  camera.position.lerp(camGoal.pos, k);
  camLook.lerp(camGoal.look, k);
  camera.lookAt(camLook);
}

function frame() {
  const raw = clock.getDelta();
  const dt = Math.min(raw, 0.05);
  adaptQuality(Math.min(raw, 0.2));
  const t = clock.elapsedTime;
  if (W) {
    if (mode === 'explore') { movePlayer(dt); updatePrompt(); }
    else { show('#prompt', false); setGait(W.player, 'idle'); }
    if (W.player.userData.mixer) W.player.userData.mixer.update(dt);
    for (const id of ORDER) { const mx = W.people[id].userData.mixer; if (mx && W.people[id].visible) mx.update(dt); }
    W.stele.tick(dt);
    updateTweens(dt);
    // NPC 呼吸
    for (const id of ORDER) {
      if (W.people[id].userData.mixer) continue;
      const inner = W.people[id].userData.inner;
      inner.scale.y = 1 + Math.sin(t * 1.6 + id.length) * 0.006;
    }
    beacon.material.opacity = 0.12 + Math.sin(t * 2) * 0.05;
    // 工位环境声：第一幕在工地上走动时按距离听到各处的活计
    ambAcc += dt;
    if (ambAcc > 0.25) {
      ambAcc = 0;
      initAmbience(Object.fromEntries(ORDER.map((id) => [id, PEOPLE[id].pos])));
      const ear = mode === 'explore' ? W.player.position : camera.position;
      updateAmbience(ear, state.stage !== 'act1' ? 0 : mode === 'explore' ? 1 : 0.45);
    }
    // 阴影跟随
    const focus = mode === 'explore' ? W.player.position : camLook;
    sun.target.position.set(focus.x, 0, focus.z);
    sun.position.copy(sun.target.position).add(sunDir);
  }
  updateCamera(dt);
  updateDust(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// ---------------- 启动 ----------------
async function resume(s) {
  state = s;
  findPrevRun();
  show('#title', false);
  if (s.stage === 'prologue') { await prologue(); return; }
  if (s.stage === 'act1') {
    if (state.visited.length >= ORDER.length) { await act2(); return; }
    await fade(true, true);
    await card(DAYS[dayIndex()].title);
    startDay();
    await fade(false);
    return;
  }
  if (s.stage === 'act2') { await act2(); return; }
  if (s.stage === 'act3') {
    setLight('stele'); cut(STELE_POS.clone().add(new THREE.Vector3(1.6, 1.9, 4.6)), STELE_POS.clone().add(new THREE.Vector3(0, 1.2, 0)));
    await fade(false); mode = 'busy'; await act3(); return;
  }
  if (s.stage === 'carved' || s.stage === 'act4') {
    W.stele.draw(state.cells); mode = 'busy'; await fade(false); await act4(); return;
  }
  if (s.stage === 'epilogue' || s.stage === 'done') { await epilogue(); }
}

async function boot() {
  requestAnimationFrame(frame);
  const loading = $('#loading');
  cut(new THREE.Vector3(-14, 7, 22), new THREE.Vector3(0, 2, -20));
  shot(new THREE.Vector3(10, 6, 20), new THREE.Vector3(0, 2, -20), 0.05);
  let shown = 0;
  try { await document.fonts.load('48px WenKai', '无名碑'); } catch (e) { /* 系统字体兜底 */ }
  let allIn = false;
  W = await buildWorld(scene, (a, b) => { if (b && !allIn) { shown = Math.max(shown, a / b); loading.textContent = `正在搬运石料……${Math.round(shown * 100)}%`; } });
  // 人物已就位即可进入；场景道具在后台继续，开场黑幕里等它们到齐
  const whenAllIn = W.ready.then(() => { allIn = true; loading.textContent = ''; renderer.compile(scene, camera); });
  const begin = async () => {
    if (!allIn) { $('#title .menu').classList.add('hidden'); await whenAllIn; }
    await fade(true, true);
  };
  const saved = loadSave();
  if (saved && saved.stage !== 'prologue') show('#btn-continue');
  if (loadArchive().length) show('#btn-forest');
  $('#btn-new').onclick = async () => {
    initAudio();
    try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
    state = fresh(); save();
    findPrevRun();
    await begin();
    show('#title', false);
    await prologue();
  };
  // 标题页：第一次触碰时才能出声（浏览器自动播放限制）
  $('#title').addEventListener('pointerdown', () => { initAudio(); playMusic('title', { fade: 3 }); }, { once: true });
  $('#btn-continue').onclick = async () => { initAudio(); await begin(); await resume(saved); };
  window.__ns = { get state() { return state; }, get mode() { return mode; }, W, camera, PEOPLE };
  document.body.dataset.ready = '1';
}

boot();
