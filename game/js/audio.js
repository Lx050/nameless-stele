// 环境声：风、凿石、脚步。全部用 WebAudio 合成，不加配乐。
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
