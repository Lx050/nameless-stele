// 声音：环境声（风、凿石、脚步，WebAudio 合成）+ 古琴配乐（开放许可录音，见 assets/music/CREDITS.md）。
// 配乐不铺满：只在人物在场、取舍、告别、尾声时出现，按幕次与人物交叉淡入淡出。
let ctx = null, master = null, windGain = null, muted = false;

function noiseBuffer(seconds, brown = false) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
  }
  return buf;
}

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.8;
  master.connect(ctx.destination);

  // 风：棕噪声 + 低通 + 缓慢起伏
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(6, true);
  src.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 420;
  windGain = ctx.createGain(); windGain.gain.value = 0.25;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.12;
  lfo.connect(lfoGain); lfoGain.connect(windGain.gain);
  src.connect(lp); lp.connect(windGain); windGain.connect(master);
  src.start(); lfo.start();
}

export function setWind(level) {
  if (windGain) windGain.gain.setTargetAtTime(level, ctx.currentTime, 1.5);
}

export function chisel(strength = 1) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  // 金属与石的短促撞击
  const n = ctx.createBufferSource(); n.buffer = noiseBuffer(0.08);
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400 + Math.random() * 1200; bp.Q.value = 3;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.5 * strength, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
  n.connect(bp); bp.connect(g); g.connect(master); n.start(t);
  const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 3100 + Math.random() * 500;
  const og = ctx.createGain(); og.gain.setValueAtTime(0.06 * strength, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
  o.connect(og); og.connect(master); o.start(t); o.stop(t + 0.2);
}

export function step() {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const n = ctx.createBufferSource(); n.buffer = noiseBuffer(0.06);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700 + Math.random() * 300;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
  n.connect(lp); lp.connect(g); g.connect(master); n.start(t);
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.1);
  return muted;
}

// ---------------- 配乐 ----------------
// 每段乐曲是一个 <audio>，经 MediaElementSource 接到增益节点上做淡入淡出（iOS 上 audio.volume 只读）。
const MUSIC = {
  title: 'title', zhoubo: 'zhoubo', zhaocheng: 'zhaocheng', liuniang: 'liuniang', lusheng: 'lusheng',
  amu: 'amu', xuwen: 'xuwen', choice: 'choice', farewell: 'farewell', later: 'later',
};
// 某段缺失（文件未就位）时的替代：人物段退到泛音段，告别与尾声退到标题曲
const FALLBACK = { zhoubo: 'choice', zhaocheng: 'choice', liuniang: 'choice', lusheng: 'choice', amu: 'choice', xuwen: 'choice',
  farewell: 'title', later: 'choice', choice: null, title: null };
const missing = new Set();
const tracks = {};
let current = null;
let musicLevel = 0.55;

function track(name) {
  if (!ctx || !MUSIC[name]) return null;
  if (tracks[name]) return tracks[name];
  const el = new Audio(`assets/music/${MUSIC[name]}.mp3?v=2`);
  el.loop = true; el.preload = 'auto'; el.crossOrigin = 'anonymous';
  el.addEventListener('error', () => {
    missing.add(name);
    if (current === name) { current = null; const fb = FALLBACK[name]; if (fb && !missing.has(fb)) playMusic(fb); }
  });
  const src = ctx.createMediaElementSource(el);
  const gain = ctx.createGain(); gain.gain.value = 0;
  src.connect(gain); gain.connect(master);
  tracks[name] = { el, gain };
  return tracks[name];
}

// 预取下一段，切换时不卡顿
export function preloadMusic(name) { track(name); }

export function playMusic(name, { fade = 2.5, level = 1 } = {}) {
  if (!ctx) return;
  if (current === name) { const t = tracks[name]; if (t) t.gain.gain.setTargetAtTime(musicLevel * level, ctx.currentTime, fade / 3); return; }
  const now = ctx.currentTime;
  if (current && tracks[current]) {
    const old = tracks[current];
    old.gain.gain.cancelScheduledValues(now);
    old.gain.gain.setTargetAtTime(0, now, fade / 3);
    setTimeout(() => { if (current !== old.name) old.el.pause(); }, fade * 1500);
    old.name = current;
  }
  if (name && missing.has(name)) name = FALLBACK[name] && !missing.has(FALLBACK[name]) ? FALLBACK[name] : null;
  current = name;
  if (!name) return;
  const t = track(name);
  if (!t) return;
  t.name = name;
  t.el.play().catch(() => {});
  t.gain.gain.cancelScheduledValues(now);
  t.gain.gain.setValueAtTime(t.gain.gain.value, now);
  t.gain.gain.setTargetAtTime(musicLevel * level, now + 0.05, fade / 3);
}

export function stopMusic(fade = 2.5) { playMusic(null, { fade }); }

// ---------------- 工位环境声 ----------------
// 每个工位一个循环声源（凿石、拖石绳、针穿麻布、笔、刨木；豆包音频生成，见 assets/sfx/README.md），
// 音量随玩家与工位的距离衰减：2 米内最响，16 米外听不见。
const AMB = { zhoubo: 'carve', zhaocheng: 'rope', liuniang: 'needle', lusheng: 'brush', amu: 'plane', xuwen: 'brush' };
const ambBuf = {};
const amb = {};
let ambOn = true;

async function ambBuffer(name) {
  if (!ambBuf[name]) {
    ambBuf[name] = fetch(`assets/sfx/${name}.mp3`).then((r) => r.arrayBuffer())
      .then((a) => new Promise((res, rej) => ctx.decodeAudioData(a, res, rej))).catch(() => null);
  }
  return ambBuf[name];
}

export async function initAmbience(positions) {
  if (!ctx) return;
  for (const [id, name] of Object.entries(AMB)) {
    if (amb[id] || !positions[id]) continue;
    amb[id] = { pos: positions[id], gain: null };
    const buf = await ambBuffer(name);
    if (!buf) continue;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    src.loopStart = 0.05; src.loopEnd = buf.duration - 0.05; // 跳过 MP3 首尾的编码空白
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(g); g.connect(master);
    src.start(ctx.currentTime, Math.random() * (buf.duration - 0.2) + 0.05); // 各工位错开
    amb[id].gain = g;
  }
}

// listener: {x, z}；level：1 = 行走时，对白时调低，0 = 过场与尾声全部淡出
export function updateAmbience(listener, level = 1) {
  if (!ctx) return;
  for (const id in amb) {
    const a = amb[id];
    if (!a.gain) continue;
    const d = Math.hypot(listener.x - a.pos[0], listener.z - a.pos[1]);
    const k = Math.max(0, Math.min(1, 1 - (d - 2) / 14));
    const v = ambOn ? 0.55 * level * k * k : 0;
    a.gain.gain.setTargetAtTime(v, ctx.currentTime, 0.3);
  }
}
export function setAmbience(on) { ambOn = on; }
