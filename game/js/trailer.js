// 宣传片离线渲染：游戏场景 → 水墨着色 → 字幕与片名叠加。
// 由 tools/trailer/render.mjs 调用 window.renderFrame(i) 逐帧取图；时间线见 trailer_plan.js。
import * as THREE from 'three';
import { buildWorld, STELE_POS, START_POS } from './world.js';
import { PEOPLE, ORDER } from './story.js';
import { erodeCells } from './epilogue.js';
import { buildPlan } from './trailer_plan.js';

const q = new URLSearchParams(location.search);
const FORMAT = q.get('f') === 'v' ? 'v' : 'h';
const W = +(q.get('w') || (FORMAT === 'v' ? 1080 : 1920));
const H = +(q.get('h') || (FORMAT === 'v' ? 1920 : 1080));
const FPS = +(q.get('fps') || 24);
const PLAN = buildPlan(FORMAT);
const CELLS = JSON.parse(q.get('cells') || 'null') || DEFAULT_CELLS();

function DEFAULT_CELLS() {
  // 一次真实通关刻下的碑文（全文：阿木；其余简述；落款「沈砚刻」）
  const t = '石匠周伯凿石四十年周伯授刀力夫赵成负石念乡后成柳娘补布袋陆生绘石兽陆生私绘老牛木匠阿木为一间未成之屋先试榫卯阿木学周伯许文录工料许文言体例石匠沈砚走访众工';
  const c = [...t].slice(0, 96);
  while (c.length < 100) c.push('');
  c[97] = '沈'; c[98] = '砚'; c[99] = '刻';
  return c;
}

// ---------- 渲染器与水墨后期 ----------
const glCanvas = document.getElementById('gl');
const out = document.getElementById('out');
out.width = W; out.height = H;
const ctx2d = out.getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4, type: THREE.HalfFloatType });
rt.depthTexture = new THREE.DepthTexture(W, H);
rt.depthTexture.type = THREE.UnsignedIntType;

const scene = new THREE.Scene();
const PAPER = new THREE.Color('#ece6d8');
scene.background = PAPER.clone();
scene.fog = new THREE.Fog('#ece6d8', 18, 150);
const camera = new THREE.PerspectiveCamera(FORMAT === 'v' ? 58 : 42, W / H, 0.1, 400);
const hemi = new THREE.HemisphereLight('#f2f0ea', '#8f8674', 1.9);
const sun = new THREE.DirectionalLight('#fff6e8', 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 120 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
scene.add(hemi, sun, sun.target);

const inkMat = new THREE.ShaderMaterial({
  uniforms: {
    tColor: { value: rt.texture }, tDepth: { value: rt.depthTexture },
    res: { value: new THREE.Vector2(W, H) }, near: { value: camera.near }, far: { value: camera.far },
    reveal: { value: 1 }, rc: { value: new THREE.Vector2(0.5, 0.5) }, dark: { value: 0 }, seed: { value: 0 }, wash: { value: 1 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tColor; uniform sampler2D tDepth;
    uniform vec2 res; uniform float near, far, reveal, dark, seed, wash; uniform vec2 rc;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
    float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a*noise(p); p *= 2.03; a *= 0.5; } return v; }
    float lin(float d){ float z = d*2.0-1.0; return 2.0*near*far/(far+near-z*(far-near)); }
    vec3 C(vec2 uv){ return pow(max(texture2D(tColor, uv).rgb, 0.0), vec3(1.0/2.2)); }
    float L(vec2 uv){ return dot(C(uv), vec3(0.299, 0.587, 0.114)); }
    float D(vec2 uv){ return lin(texture2D(tDepth, uv).x); }
    void main(){
      vec2 uv = vUv;
      vec2 asp = vec2(res.x/res.y, 1.0);
      vec2 u = uv + (vec2(fbm(uv*7.0+seed), fbm(uv*7.0+seed+13.0)) - 0.5) * 0.0035;
      vec2 px = max(1.0, res.y / 720.0) * 1.5 / res;           // 笔线粗细随分辨率
      float tl=L(u+px*vec2(-1,1)), t=L(u+px*vec2(0,1)), tr=L(u+px*vec2(1,1));
      float l=L(u+px*vec2(-1,0)), r=L(u+px*vec2(1,0));
      float bl=L(u+px*vec2(-1,-1)), b=L(u+px*vec2(0,-1)), br=L(u+px*vec2(1,-1));
      float gx = -tl-2.0*l-bl+tr+2.0*r+br, gy = -tl-2.0*t-tr+bl+2.0*b+br;
      float eL = length(vec2(gx, gy));
      float dc = D(u);
      float dd = abs(D(u+vec2(px.x,0.0))-dc) + abs(D(u-vec2(px.x,0.0))-dc) + abs(D(u+vec2(0.0,px.y))-dc) + abs(D(u-vec2(0.0,px.y))-dc);
      float eD = dd / max(dc, 0.5) * 9.0;
      float fogk = smoothstep(22.0, 120.0, dc);
      float edge = clamp(smoothstep(0.22, 0.6, eL) + smoothstep(0.18, 0.7, eD), 0.0, 1.0) * (1.0 - fogk*0.9);
      edge *= 0.55 + 0.6*fbm(uv*vec2(55.0, 9.0) + seed);           // 枯笔断续
      vec3 c = C(u); float lum = dot(c, vec3(0.299, 0.587, 0.114));
      vec3 cb = (C(u+px*4.0) + C(u-px*4.0) + C(u+vec2(px.x,-px.y)*4.0) + C(u+vec2(-px.x,px.y)*4.0)) * 0.25;
      float lb = dot(cb, vec3(0.299, 0.587, 0.114));
      float ink = 1.0 - mix(lum, lb, 0.55);
      ink = smoothstep(0.06, 0.78, ink); ink = pow(ink, 1.05);
      ink = mix(ink, floor(ink*4.0+0.5)/4.0, 0.3);                    // 墨分五色
      ink *= 0.8 + 0.4*fbm(uv*2.5*asp + seed*0.37);                    // 晕染不匀
      ink = mix(ink, ink*0.25, fogk);                                  // 远处留白
      vec3 paper = vec3(0.925, 0.894, 0.83);
      paper -= fbm(uv*res/2.5)*0.05 + noise(uv*vec2(res.x/1.2, res.y/50.0))*0.025;
      vec3 inkc = vec3(0.09, 0.10, 0.105);
      vec3 col = mix(paper, inkc, clamp(ink*1.0*wash + dark*0.35, 0.0, 1.0));
      vec3 tint = c / max(lum, 0.06);
      col = mix(col, col*clamp(tint, 0.0, 1.5), 0.14*(1.0-fogk));       // 淡彩
      col = mix(col, inkc, edge*0.92);
      col = mix(col, inkc*0.6, dark*0.25);
      // 墨晕开：从 rc 处向外渗
      float rd = distance(uv*asp, rc*asp);
      float m = reveal >= 1.0 ? 1.0 : smoothstep(rd-0.06, rd+0.02, reveal*1.8 + (fbm(uv*6.0+seed)-0.5)*0.35);
      col = mix(paper, col, m);
      col *= 1.0 - 0.22*pow(length((uv-0.5)*vec2(1.0, 1.0))*1.45, 2.6);
      gl_FragColor = vec4(col, 1.0);
    }`,
  depthTest: false, depthWrite: false,
});
const post = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), inkMat);
const postScene = new THREE.Scene(); post.frustumCulled = false; postScene.add(post);
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

// ---------- 镜头工具 ----------
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const ease = (k) => k * k * (3 - 2 * k);
const clamp01 = (k) => Math.min(1, Math.max(0, k));
const look = new THREE.Vector3();
function move(p0, p1, l0, l1, k) {
  const e = ease(clamp01(k));
  camera.position.lerpVectors(p0, p1, e);
  look.lerpVectors(l0, l1, e);
  camera.lookAt(look);
}

let W_ = null;
const people = {};
function act(g, role, fade = 0.35) {
  const a = g.userData.actions; if (!a) return;
  const want = a[role] || a.idle;
  if (g.userData.cur === want) return;
  if (g.userData.cur) g.userData.cur.fadeOut(fade);
  want.reset().fadeIn(fade).play();
  g.userData.cur = want;
}
function facing(g) { return V3(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y)); }

const SHOT = {
  open: {
    setup() { setSite(true); W_.player.visible = false; inkMat.uniforms.rc.value.set(0.5, 0.42); },
    update(k) {
      move(V3(-13, 9, 26), V3(-5, 4.6, 15), V3(0, 2, -30), V3(0, 1.8, -24), k);
      inkMat.uniforms.reveal.value = clamp01(k * (8 / 3.2));
    },
  },
  stone: {
    setup() { W_.player.visible = true; W_.player.position.copy(START_POS); W_.player.rotation.y = Math.PI; act(W_.player, 'idle'); },
    update(k) { move(V3(1.6, 2.0, 11.5), V3(0.7, 1.75, 9.0), V3(0, 1.5, 2), V3(0, 1.45, 2), k); },
  },
  person: {
    setup(s) {
      W_.player.visible = false;
      const g = W_.people[s.person];
      act(g, 'work');
      s._g = g;
    },
    update(k, lt, s) {
      const g = s._g;
      const f = facing(g), side = V3(f.z, 0, -f.x);
      const head = g.position.clone().add(V3(0, s.person === 'zhoubo' || s.person === 'amu' ? 1.0 : 1.35, 0));
      const d0 = FORMAT === 'v' ? 3.6 : 3.4, d1 = FORMAT === 'v' ? 2.9 : 2.5;
      const p0 = g.position.clone().addScaledVector(f, d0).addScaledVector(side, 1.0).add(V3(0, 1.7, 0));
      const p1 = g.position.clone().addScaledVector(f, d1).addScaledVector(side, 0.7).add(V3(0, 1.55, 0));
      move(p0, p1, head, head, k);
      // 说话时切说话动作，说完回到劳作
      if (s.line) {
        const at = (FORMAT === 'v' ? 0.35 : 0.8), end = at + PLAN_VO(s.line);
        act(g, lt >= at && lt < end ? 'talk' : 'work');
      }
    },
  },
  grid: {
    setup() { W_.stele.draw([]); },
    update(k) {
      move(V3(0.5, 1.55, FORMAT === 'v' ? 6.2 : 5.5), V3(0.15, 1.5, FORMAT === 'v' ? 5.5 : 4.85), V3(0, 1.48, 2), V3(0, 1.48, 2), k);
      const n = Math.floor(clamp01(k / 0.6) * CELLS.filter((c) => c).length);
      if (n !== SHOT.grid._n) { W_.stele.draw(CELLS, { upto: n }); SHOT.grid._n = n; }
    },
  },
  who: {
    setup() { const g = W_.people.xuwen; act(g, 'idle'); },
    update(k, lt) {
      const g = W_.people.xuwen; const f = facing(g), side = V3(f.z, 0, -f.x);
      const head = g.position.clone().add(V3(0, 1.58, 0));
      move(g.position.clone().addScaledVector(f, 1.7).addScaledVector(side, 0.35).add(V3(0, 1.62, 0)),
        g.position.clone().addScaledVector(f, 1.25).addScaledVector(side, 0.2).add(V3(0, 1.6, 0)), head, head, k);
      const at = FORMAT === 'v' ? 0.7 : 1.3;
      act(g, lt >= at && lt < at + 1.5 ? 'talk' : 'idle', 0.25);
      inkMat.uniforms.dark.value = clamp01(k * 1.6) * 0.45;
    },
    teardown() { inkMat.uniforms.dark.value = 0; },
  },
  carve: {
    setup() { W_.stele.draw(CELLS); },
    update(k, lt, s) {
      move(V3(1.4, 1.6, FORMAT === 'v' ? 5.2 : 4.6), V3(0.9, 1.55, FORMAT === 'v' ? 4.7 : 4.1), V3(0, 1.42, 2), V3(0, 1.45, 2), k);
      for (const [i, h] of PLAN.carveHits.entries()) {
        const rel = h - s.t0;
        if (lt >= rel && !s['hit' + i]) { s['hit' + i] = 1; for (const c of [i * 10, i * 10 + 1, i * 10 + 2]) W_.stele.setGlow(c, 1); }
      }
    },
  },
  later: {
    setup() {
      setSite(false);
      for (const id of ORDER) W_.people[id].visible = false;
      W_.player.visible = false;
      W_.stele.glow = null;
      W_.stele.group.rotation.z = 0.05; W_.stele.group.position.y = -0.25;
      W_.stele.draw(erodeCells(CELLS), { weather: 1 });
      scene.fog.near = 8; scene.fog.far = 90;
    },
    update(k) { move(V3(-2.6, 1.6, 6.2), V3(1.4, 1.9, 5.2), V3(0, 1.2, 2), V3(0, 1.3, 2), k); },
  },
  title: {
    setup() {},
    update(k) {
      move(V3(0, 3.2, 15), V3(0, 4.2, 22), V3(0, 3.6, -2), V3(0, 4.8, -20), k);
      inkMat.uniforms.wash.value = 1 - clamp01(k * 1.4) * 0.65;
    },
  },
};
function PLAN_VO(id) { return { n1: 3.47, r1: 4.84, z1: 5.19, c1: 4.57, l1: 2.7, a1: 3.89, x1: 5.9, n2: 2.77, x2: 1.32, n3: 7.44, n4: 2.12 }[id]; }

let siteOn = true;
function setSite(on) {
  if (siteOn === on) return; siteOn = on;
  scene.traverse((o) => { if (o.userData.site) o.visible = on; });
}

// ---------- 文字叠加 ----------
const FONT = 'WenKai, "LXGW WenKai", KaiTi, serif';
const S = Math.min(W, H) / 1080; // 字号基准
function textBlock(t) {
  ctx2d.textAlign = 'center';
  ctx2d.textBaseline = 'alphabetic';
  // 字幕底下一条淡淡的宣纸色带，压在深色人物上也看得清
  const live = PLAN.subs.filter((sb) => t >= sb.t0 && t <= sb.t1);
  if (live.length) {
    const sb = live[0];
    const a = Math.min(1, (t - sb.t0) / 0.3, (sb.t1 - t) / 0.3);
    const yc = FORMAT === 'v' ? H * 0.78 : H - 120 * S;
    const bh = (FORMAT === 'v' ? 230 : 170) * S;
    const g = ctx2d.createLinearGradient(0, yc - bh * 0.62, 0, yc + bh * 0.38);
    g.addColorStop(0, 'rgba(236,230,216,0)'); g.addColorStop(0.35, 'rgba(236,230,216,.72)');
    g.addColorStop(0.75, 'rgba(236,230,216,.72)'); g.addColorStop(1, 'rgba(236,230,216,0)');
    ctx2d.globalAlpha = a; ctx2d.fillStyle = g; ctx2d.fillRect(0, yc - bh * 0.62, W, bh);
    ctx2d.globalAlpha = 1;
  }
  // 字幕
  for (const sub of PLAN.subs) {
    if (t < sub.t0 || t > sub.t1) continue;
    const a = Math.min(1, (t - sub.t0) / 0.3, (sub.t1 - t) / 0.3);
    const y = FORMAT === 'v' ? H * 0.78 : H - 120 * S;
    ctx2d.globalAlpha = a;
    const size = (FORMAT === 'v' ? 50 : 46) * S;
    ctx2d.font = `${size}px ${FONT}`;
    const lines = wrapText(sub.text, W * (FORMAT === 'v' ? 0.84 : 0.8));
    lines.forEach((ln, i) => halo(ln, W / 2, y + i * size * 1.35, sub.action ? '#4d524f' : '#16191a'));
    if (sub.who) {
      ctx2d.font = `${size * 0.6}px ${FONT}`;
      halo(sub.who, W / 2, y - size * 1.15, '#5a564c');
    }
  }
  // 卡片
  for (const c of PLAN.cards) {
    if (t < c.t0 || t > c.t1) continue;
    const a = Math.min(1, (t - c.t0) / 0.8, (c.t1 - t) / 0.5);
    ctx2d.globalAlpha = a;
    if (c.kind === 'place') {
      ctx2d.font = `${40 * S}px ${FONT}`;
      verticalText(c.text, FORMAT === 'v' ? W - 110 * S : W - 150 * S, FORMAT === 'v' ? 220 * S : 160 * S, 48 * S, '#2a2d2e');
    } else if (c.kind === 'overflow') {
      ctx2d.font = `${64 * S}px ${FONT}`;
      const spread = Math.max(0, (t - c.t0) - 0.8) * 6 * S;
      ctx2d.globalAlpha = a * 0.85;
      [...c.text].forEach((ch, i) => {
        const x = W / 2 + (i - 2) * 80 * S + (i - 2) * spread, y = (FORMAT === 'v' ? H * 0.2 : H * 0.18) + Math.sin(i * 1.7) * spread * 0.6;
        halo(ch, x, y, '#6b6e6a');
      });
    } else if (c.kind === 'title') {
      const k = clamp01((t - c.t0) / 1.6);
      ctx2d.globalAlpha = k;
      ctx2d.font = `${30 * S}px ${FONT}`;
      const ty = FORMAT === 'v' ? H * 0.2 : H * 0.14;
      halo('《山河有迹》', W / 2, ty, '#3a3d3e');
      ctx2d.font = `${150 * S}px ${FONT}`;
      halo('无 名 碑', W / 2, ty + 175 * S, '#141617');
      ctx2d.font = `${28 * S}px ${FONT}`;
      halo('一块只容百字的余石', W / 2, ty + 245 * S, '#4a4d4c');
      ctx2d.font = `${24 * S}px ${FONT}`;
      halo('stele.maniforld.com', W / 2, ty + 290 * S, '#5a5d5c');
      seal(W / 2 + 280 * S, ty + 110 * S, 70 * S);
    }
  }
  ctx2d.globalAlpha = 1;
}
function halo(text, x, y, color) {
  ctx2d.save();
  ctx2d.shadowColor = 'rgba(236,230,216,.95)'; ctx2d.shadowBlur = 18 * S;
  ctx2d.fillStyle = color; ctx2d.fillText(text, x, y);
  ctx2d.shadowBlur = 0; ctx2d.fillText(text, x, y);
  ctx2d.restore();
}
function verticalText(text, x, y, step, color) {
  [...text].forEach((ch, i) => { if (ch !== ' ' && ch !== '·') halo(ch, x, y + i * step, color); });
}
function wrapText(text, maxW) {
  const out = []; let line = '';
  for (const ch of text) {
    if (ctx2d.measureText(line + ch).width > maxW && line) {
      if ('，。、；：！？」）'.includes(ch)) { out.push(line + ch); line = ''; continue; }
      out.push(line); line = ch;
    } else line += ch;
  }
  if (line) out.push(line);
  return out;
}
function seal(cx, cy, size) {
  ctx2d.save(); ctx2d.translate(cx, cy); ctx2d.rotate(-0.05);
  ctx2d.fillStyle = '#a33a2a'; ctx2d.fillRect(-size / 2, -size / 2, size, size);
  ctx2d.fillStyle = '#ece6d8'; ctx2d.font = `${size * 0.4}px ${FONT}`; ctx2d.textBaseline = 'middle';
  ctx2d.fillText('无', 0, -size * 0.21); ctx2d.fillText('名', 0, size * 0.23);
  ctx2d.restore();
}

// ---------- 逐帧 ----------
let cur = null, frameNo = -1;
const DT = 1 / FPS;
function shotAt(t) { return PLAN.shots.find((s) => t >= s.t0 && t < s.t0 + s.dur) || PLAN.shots[PLAN.shots.length - 1]; }

// skip=true：只推进状态（镜头、动画、碑面），不绘制——用于跳到某一帧或断点续渲
window.renderFrame = (i, skip = false) => {
  const t = i * DT;
  const s = shotAt(t);
  if (s !== cur) {
    if (cur && SHOT[cur.id].teardown) SHOT[cur.id].teardown(cur);
    cur = s;
    SHOT[s.id].setup(s);
    inkMat.uniforms.seed.value = PLAN.shots.indexOf(s) * 3.7;
    if (s.id !== 'open') inkMat.uniforms.rc.value.set(0.5 + (PLAN.shots.indexOf(s) % 3 - 1) * 0.18, 0.5);
  }
  const lt = t - s.t0, k = lt / s.dur;
  // 每个镜头开头 0.7 秒墨色渗开（开场镜头自己控制）
  if (s.id !== 'open') inkMat.uniforms.reveal.value = clamp01(lt / 0.7);
  SHOT[s.id].update(k, lt, s);
  // 动画推进（按帧固定步长，保证可复现）
  for (const id of ORDER) { const mx = W_.people[id].userData.mixer; if (mx && W_.people[id].visible) mx.update(DT); }
  if (W_.player.userData.mixer && W_.player.visible) W_.player.userData.mixer.update(DT);
  W_.stele.tick(DT);
  if (skip) { frameNo = i; return null; }
  // 顺光：太阳从镜头一侧斜上方照过去，人物脸不至于埋进墨里
  sun.target.position.set(look.x, 0, look.z);
  const toCam = camera.position.clone().sub(look).setY(0).normalize();
  const sideL = V3(toCam.z, 0, -toCam.x);
  sun.position.copy(sun.target.position).addScaledVector(toCam, 16).addScaledVector(sideL, 9).add(V3(0, 20, 0));
  renderer.setRenderTarget(rt);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);
  ctx2d.drawImage(glCanvas, 0, 0);
  textBlock(t);
  frameNo = i;
  return out.toDataURL('image/jpeg', 0.93);
};

(async () => {
  try { await document.fonts.load(`48px WenKai`, '无名碑'); } catch (e) { /* ignore */ }
  W_ = await buildWorld(scene);
  await W_.ready;
  for (const id of ORDER) { act(W_.people[id], 'work', 0); }
  act(W_.player, 'idle', 0);
  W_.stele.draw([]);
  renderer.compile(scene, camera);
  window.trailerInfo = { frames: Math.ceil(PLAN.total * FPS), fps: FPS, total: PLAN.total, W, H, format: FORMAT };
  document.body.dataset.ready = '1';
})();
