// 《无名碑》主流程：序章 → 第一幕（三日六人）→ 第二幕（取舍）→ 第三幕（碑上无我）
// → 落凿 → 第四幕（告别与落款）→ 尾声（六百年后）。
import * as THREE from 'three';
import {
  CAPACITY, SIGNATURE, hanCount, hanOnly, PROLOGUE, DAYS, PEOPLE, ORDER, selfMemory,
  ACT2_INTRO, ACT3_INTRO, ACT4_INTRO, ENDINGS, EPILOGUE_INTRO, BOUNDARY,
} from './story.js';
import { erodeCells, interpret, LOST } from './epilogue.js';
import { buildWorld, STELE_POS, START_POS, BOUNDS } from './world.js';
import { initAudio, chisel, step, setWind, toggleMute } from './audio.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const FAST = params.has('fast');
const sleep = (ms) => new Promise((r) => setTimeout(r, FAST ? Math.min(ms, 30) : ms));

// ---------------- 存档 ----------------
const SAVE_KEY = 'nameless-stele-save-v1';
const fresh = () => ({ v: 1, stage: 'prologue', visited: [], deeds: {}, sel: {}, cells: null, signed: null });
let state = fresh();
function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch (e) { /* 无痕模式等 */ } }
function loadSave() {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s && s.v === 1 && s.stage) return s; } catch (e) { /* ignore */ }
  return null;
}

// ---------------- 渲染 ----------------
const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 600);
camera.position.set(0, 3, 12);

const hemi = new THREE.HemisphereLight('#e8ebe8', '#7a7262', 1.4);
const sun = new THREE.DirectionalLight('#fff4e2', 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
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
function letterbox(on) { show('#letterbox', on); show('#hud', !on && mode === 'explore'); }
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
const dialogEl = $('#dialog');
dialogEl.addEventListener('click', () => { if (advance && !dialogEl.classList.contains('choosing')) { const a = advance; advance = null; a(); } });
addEventListener('keydown', (e) => {
  if (['Space', 'Enter', 'KeyE'].includes(e.code) && !e.defaultPrevented && advance && !dialogEl.classList.contains('choosing') && !dialogEl.classList.contains('hidden')) {
    e.preventDefault(); const a = advance; advance = null; a();
  }
});

async function typeLine(el, text) {
  if (FAST) { el.textContent = text; return; }
  el.textContent = '';
  let skip = false;
  const onSkip = () => { skip = true; };
  advance = onSkip;
  for (const ch of text) {
    if (skip) break;
    el.textContent += ch;
    await new Promise((r) => setTimeout(r, 32));
  }
  el.textContent = text;
  if (advance === onSkip) advance = null;
}

async function say(lines, { onLine } = {}) {
  show(dialogEl);
  for (const ln of lines) {
    if (ln.card) { show(dialogEl, false); await card(ln.card); show(dialogEl); continue; }
    if (onLine) onLine(ln);
    dialogEl.classList.toggle('narr', !ln.s);
    dialogEl.querySelector('.who').textContent = ln.s || '';
    dialogEl.querySelector('.choices').innerHTML = '';
    await typeLine(dialogEl.querySelector('.line'), ln.t);
    await waitAdvance();
  }
  show(dialogEl, false);
}

function choose(prompt, options) {
  return new Promise((resolve) => {
    show(dialogEl);
    dialogEl.classList.add('choosing');
    dialogEl.classList.toggle('narr', !prompt.s);
    dialogEl.querySelector('.who').textContent = prompt.s || '';
    dialogEl.querySelector('.line').textContent = prompt.t || '';
    const box = dialogEl.querySelector('.choices');
    box.innerHTML = '';
    for (const [key, label] of options) {
      const b = document.createElement('button');
      b.textContent = label;
      b.disabled = label.startsWith('（');
      b.onclick = (ev) => {
        ev.stopPropagation();
        dialogEl.classList.remove('choosing'); box.innerHTML = ''; show(dialogEl, false);
        resolve(key);
      };
      box.appendChild(b);
    }
  });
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
  for (const id of ORDER) if (state.visited.includes(id)) for (const m of PEOPLE[id].memories) out.push({ ...m, who: PEOPLE[id].name });
  return out;
}
function toggleJournal(force) {
  const j = $('#journal');
  const open = force ?? j.classList.contains('hidden');
  if (open) {
    const mems = allMemories();
    j.querySelector('.list').innerHTML = mems.length ? mems.map((m) => `
      <div class="mem"><h4>${m.title}</h4><div class="meta">${m.who} · ${m.obj}</div><p>${m.detail}</p></div>`).join('')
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
  const camPos = b.clone().addScaledVector(dir, -2.6).addScaledVector(side, 1.5).add(new THREE.Vector3(0, 1.55, 0));
  shot(camPos, mid.add(new THREE.Vector3(0, 0.72, 0)), 2.4);
}

async function idleTalk(id) {
  mode = 'busy'; show('#hud', false); show('#prompt', false);
  const p = PEOPLE[id];
  faceEachOther(id);
  const line = state.visited.includes(id)
    ? { s: p.name, t: { zhoubo: '（他又低头去看石纹了。）', zhaocheng: '还有一趟，回头再说！', liuniang: '（她点点头，针没有停。）', lusheng: '光要变了，我得赶这一笔。', amu: '沈哥，回头再来帮我看榫！', xuwen: '册子还没誊完。' }[id] }
    : { s: '', t: `${p.name}正忙着。先去找${PEOPLE[currentTarget()].name}吧。` };
  await say([line]);
  follow(); mode = 'explore'; show('#hud');
}

async function visit(id) {
  mode = 'busy'; show('#hud', false); show('#prompt', false); beacon.visible = false;
  letterbox(true);
  const p = PEOPLE[id];
  faceEachOther(id);
  await say(p.visit);
  const key = await choose({ s: '', t: '你——' }, [['a', p.deeds.a.label], ['b', p.deeds.b.label]]);
  state.deeds[id] = key;
  if (id === 'zhoubo' && key === 'a') {
    const sp = W.people.zhoubo.position.clone().add(new THREE.Vector3(-1.6, 1.4, -1.0));
    for (let i = 0; i < 3; i++) { chisel(0.8); puff(sp); await sleep(350); }
  }
  if (id === 'amu' && key === 'a') { chisel(1.2); await sleep(200); }
  await say(p.deeds[key].after);
  state.visited.push(id);
  save();
  letterbox(false);
  for (const m of p.memories) { toast(`记下：${m.title}　（${p.name} · ${m.obj}）`); await sleep(1500); }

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
  }
  W.player.visible = true;
}

// ---------------- 序章 ----------------
async function prologue() {
  mode = 'busy'; letterbox(true); show('#hud', false);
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
      f.innerHTML = `<div class="t">${m.title}<small>${m.obj}</small></div>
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
  await say(ACT2_INTRO);
  letterbox(false);
  await openEditor('act2');
  await act3();
}

async function act3() {
  state.stage = 'act3'; save();
  letterbox(true);
  steleShot(false);
  const lines = [...ACT3_INTRO];
  const recalls = ORDER.map((id) => PEOPLE[id].deeds[state.deeds[id] || 'b'].recall);
  lines.splice(2, 0, ...recalls);
  await say(lines);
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
      if (idx >= 0) puff(W.stele.cellWorld(idx));
      chisel(0.6 + Math.random() * 0.4);
      await sleep(per);
    }
  }
  W.stele.draw(cells);
  await sleep(900);
  await act4();
}

// ---------------- 第四幕 ----------------
function personStatus(id) {
  const vs = PEOPLE[id].memories.map((m) => state.sel[m.id] || 'none');
  return vs.includes('full') ? 'full' : vs.includes('short') ? 'short' : 'none';
}

async function act4() {
  state.stage = 'act4'; save();
  setLight('dusk');
  // 众人立于余石前，半圆
  ORDER.forEach((id, i) => {
    const a = (-0.75 + i * 0.3) * Math.PI / 2;
    const g = W.people[id];
    g.position.set(STELE_POS.x + Math.sin(a) * 4.2, 0, STELE_POS.z + 2.2 + Math.cos(a) * 3.0);
    g.rotation.y = Math.atan2(STELE_POS.x - g.position.x, STELE_POS.z - g.position.z);
    g.visible = true;
  });
  placeAtStele();
  shot(STELE_POS.clone().add(new THREE.Vector3(-2.5, 2.6, 9.5)), STELE_POS.clone().add(new THREE.Vector3(0, 1.1, 1.5)), 1.2);
  await say(ACT4_INTRO);
  for (const id of ORDER) {
    const g = W.people[id];
    const look = g.position.clone().add(new THREE.Vector3(0, 1.45, 0));
    const toward = W.player.position.clone().sub(g.position).normalize();
    shot(g.position.clone().addScaledVector(toward, 2.4).add(new THREE.Vector3(0.5, 1.6, 0)), look, 2.2);
    g.rotation.y = Math.atan2(W.player.position.x - g.position.x, W.player.position.z - g.position.z);
    const p = PEOPLE[id];
    const d = p.deeds[state.deeds[id] || 'b'];
    await say([{ s: p.name, t: d.farewell }, { s: p.name, t: p.bye[personStatus(id)] }]);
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
        W.stele.draw(cells);
        puff(W.stele.cellWorld(CAPACITY - 3 + i)); chisel(1); await sleep(600);
      }
      state.signed = true; ending = 'signed';
    } else { state.signed = false; ending = 'unsigned'; }
  } else {
    state.signed = false; ending = 'full';
  }
  state.cells = cells; save();
  await say(ENDINGS[ending]);
  shot(STELE_POS.clone().add(new THREE.Vector3(0, 6, 22)), STELE_POS.clone().add(new THREE.Vector3(0, 2, -20)), 0.35);
  for (const id of ORDER) W.people[id].visible = false;
  await say(ENDINGS.after);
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
  const traces = new Set();
  if (state.deeds.zhoubo === 'a') traces.add('twoHands');
  W.stele.group.rotation.z = 0.05;
  W.stele.group.position.y = -0.25;
  W.stele.draw(eroded, { weather: 1 });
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

$('#btn-again').onclick = () => { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ } location.reload(); };

// ---------------- 主循环 ----------------
const clock = new THREE.Clock();
let stepAcc = 0, walkPhase = 0;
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
  const acts = obj.userData.actions;
  if (!acts || !acts[name]) return;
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
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  if (W) {
    if (mode === 'explore') { movePlayer(dt); updatePrompt(); }
    else { show('#prompt', false); setGait(W.player, 'idle'); }
    if (W.player.userData.mixer) W.player.userData.mixer.update(dt);
    // NPC 呼吸
    for (const id of ORDER) {
      const inner = W.people[id].userData.inner;
      inner.scale.y = 1 + Math.sin(t * 1.6 + id.length) * 0.006;
    }
    beacon.material.opacity = 0.12 + Math.sin(t * 2) * 0.05;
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
  W = await buildWorld(scene, (a, b) => { if (b) { shown = Math.max(shown, a / b); loading.textContent = `正在搬运石料……${Math.round(shown * 100)}%`; } });
  // 预热编译
  renderer.compile(scene, camera);
  loading.textContent = '';
  const saved = loadSave();
  if (saved && saved.stage !== 'prologue') show('#btn-continue');
  $('#btn-new').onclick = async () => {
    initAudio();
    try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
    state = fresh(); save();
    show('#title', false);
    await fade(true, true);
    await prologue();
  };
  $('#btn-continue').onclick = async () => { initAudio(); await fade(true, true); await resume(saved); };
  window.__ns = { get state() { return state; }, get mode() { return mode; }, W, camera, PEOPLE };
  document.body.dataset.ready = '1';
}

boot();
