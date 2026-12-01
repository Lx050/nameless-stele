// 宣传片离线渲染：游戏场景 → 水墨着色（景深、墨分五色、宣纸）→ 转场合成（墨渗 / 笔刷 / 雾化 / 推近 / 硬切 / 镜头连续）
// → 字幕、片名、墨点叠加。由 tools/trailer/render.mjs 调用 window.renderFrame(i) 逐帧取图；时间线见 trailer_plan.js。
// 每个镜头拆成三部分：state（这一镜的世界状态）、cam（机位，可在镜头时长之外线性外推，供转场叠画）、
// pose（人物动作等只由主镜头驱动的部分）。转场期间两个镜头各渲染一遍，再在合成着色器里混合。
import * as THREE from 'three';
import { buildWorld, STELE_POS, START_POS } from './world.js';
import { ORDER } from './story.js';
import { erodeCells } from './epilogue.js';
import { buildPlan, VO } from './trailer_plan.js';

const q = new URLSearchParams(location.search);
const FORMAT = q.get('f') === 'v' ? 'v' : 'h';
const VERT = FORMAT === 'v';
const W = +(q.get('w') || (VERT ? 1080 : 1920));
const H = +(q.get('h') || (VERT ? 1920 : 1080));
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

// ---------- 渲染器 ----------
const glCanvas = document.getElementById('gl');
const out = document.getElementById('out');
out.width = W; out.height = H;
const ctx2d = out.getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const rtScene = new THREE.WebGLRenderTarget(W, H, { samples: 4, type: THREE.HalfFloatType });
rtScene.depthTexture = new THREE.DepthTexture(W, H);
rtScene.depthTexture.type = THREE.UnsignedIntType;
const rtInk = [0, 1].map(() => new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType }));

const scene = new THREE.Scene();
scene.background = new THREE.Color('#ece6d8');
scene.fog = new THREE.Fog('#ece6d8', 18, 150);
const camera = new THREE.PerspectiveCamera(VERT ? 58 : 42, W / H, 0.1, 400);
const hemi = new THREE.HemisphereLight('#f2f0ea', '#8f8674', 1.9);
const sun = new THREE.DirectionalLight('#fff6e8', 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 120 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
scene.add(hemi, sun, sun.target);

const NOISE = /* glsl */`
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a*noise(p); p *= 2.03; a *= 0.5; } return v; }
`;
const VERT_SH = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// 水墨着色：场景颜色 + 深度 → 一张水墨画
const inkMat = new THREE.ShaderMaterial({
  uniforms: {
    tColor: { value: rtScene.texture }, tDepth: { value: rtScene.depthTexture },
    res: { value: new THREE.Vector2(W, H) }, near: { value: camera.near }, far: { value: camera.far },
    reveal: { value: 1 }, rc: { value: new THREE.Vector2(0.5, 0.42) }, dark: { value: 0 }, seed: { value: 0 }, wash: { value: 1 },
    focus: { value: 5 }, dof: { value: 0 },
  },
  vertexShader: VERT_SH,
  fragmentShader: /* glsl */`
    uniform sampler2D tColor; uniform sampler2D tDepth;
    uniform vec2 res; uniform float near, far, reveal, dark, seed, wash, focus, dof; uniform vec2 rc;
    varying vec2 vUv;
    ${NOISE}
    float lin(float d){ float z = d*2.0-1.0; return 2.0*near*far/(far+near-z*(far-near)); }
    vec3 C(vec2 uv){ return pow(max(texture2D(tColor, uv).rgb, 0.0), vec3(1.0/2.2)); }
    float L(vec2 uv){ return dot(C(uv), vec3(0.299, 0.587, 0.114)); }
    float D(vec2 uv){ return lin(texture2D(tDepth, uv).x); }
    void main(){
      vec2 uv = vUv;
      vec2 asp = vec2(res.x/res.y, 1.0);
      float sc = max(1.0, res.y / 720.0);
      vec2 u = uv + (vec2(fbm(uv*7.0+seed), fbm(uv*7.0+seed+13.0)) - 0.5) * 0.0035;
      vec2 px = sc * 1.5 / res;
      float dc = D(u);
      // 景深：离对焦距离越远越虚
      float coc = clamp(abs(dc - focus) / max(focus*0.9, 1.0), 0.0, 1.0) * dof;
      vec3 c = C(u);
      if (coc > 0.01) {
        vec2 r = px * 4.0 * coc;
        vec3 bsum = c;
        for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854; bsum += C(u + vec2(cos(a), sin(a)) * r * (1.0 + 0.5*mod(float(i), 2.0))); }
        c = mix(c, bsum / 9.0, coc);
      }
      float tl=L(u+px*vec2(-1,1)), t=L(u+px*vec2(0,1)), tr=L(u+px*vec2(1,1));
      float l=L(u+px*vec2(-1,0)), r=L(u+px*vec2(1,0));
      float bl=L(u+px*vec2(-1,-1)), b=L(u+px*vec2(0,-1)), br=L(u+px*vec2(1,-1));
      float gx = -tl-2.0*l-bl+tr+2.0*r+br, gy = -tl-2.0*t-tr+bl+2.0*b+br;
      float eL = length(vec2(gx, gy));
      float dd = abs(D(u+vec2(px.x,0.0))-dc) + abs(D(u-vec2(px.x,0.0))-dc) + abs(D(u+vec2(0.0,px.y))-dc) + abs(D(u-vec2(0.0,px.y))-dc);
      float eD = dd / max(dc, 0.5) * 9.0;
      float fogk = smoothstep(22.0, 120.0, dc);
      float edge = clamp(smoothstep(0.22, 0.6, eL) + smoothstep(0.18, 0.7, eD), 0.0, 1.0) * (1.0 - fogk*0.9) * (1.0 - coc*0.65);
      edge *= 0.55 + 0.6*fbm(uv*vec2(55.0, 9.0) + seed);           // 枯笔断续
      float lum = dot(c, vec3(0.299, 0.587, 0.114));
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
      vec3 col = mix(paper, inkc, clamp(ink*wash + dark*0.35, 0.0, 1.0));
      vec3 tint = c / max(lum, 0.06);
      col = mix(col, col*clamp(tint, 0.0, 1.5), 0.14*(1.0-fogk));       // 淡彩
      col = mix(col, inkc, edge*0.92);
      col = mix(col, inkc*0.6, dark*0.25);
      // 开场：一滴墨从 rc 处渗开
      float rd = distance(uv*asp, rc*asp);
      float m = reveal >= 1.0 ? 1.0 : smoothstep(rd-0.06, rd+0.02, reveal*1.8 + (fbm(uv*6.0+seed)-0.5)*0.35);
      gl_FragColor = vec4(mix(paper, col, m), 1.0);
    }`,
  depthTest: false, depthWrite: false,
});

// 合成：两张水墨画按转场类型混合 + 动态颗粒 + 暗角
const TYPES = { none: 0, ink: 1, brush: 2, mist: 3, zoom: 4 };
const finalMat = new THREE.ShaderMaterial({
  uniforms: {
    tA: { value: rtInk[0].texture }, tB: { value: rtInk[1].texture }, k: { value: 1 }, type: { value: 0 }, dir: { value: 1 },
    res: { value: new THREE.Vector2(W, H) }, seed: { value: 0 }, frame: { value: 0 },
  },
  vertexShader: VERT_SH,
  fragmentShader: /* glsl */`
    uniform sampler2D tA, tB; uniform float k, dir, seed, frame; uniform int type; uniform vec2 res;
    varying vec2 vUv;
    ${NOISE}
    void main(){
      vec2 uv = vUv; vec2 asp = vec2(res.x/res.y, 1.0);
      vec3 b = texture2D(tB, uv).rgb;
      vec3 col = b;
      vec3 inkc = vec3(0.09, 0.10, 0.105);
      vec3 paper = vec3(0.925, 0.894, 0.83);
      if (type == 1) {            // 墨渗：下一镜沿着带墨边的水迹渗进来
        vec3 a = texture2D(tA, uv).rgb;
        float n = fbm(uv*asp*3.2 + seed) * 0.75 + fbm(uv*asp*14.0 + seed*2.0) * 0.25;
        float e = k * 1.3 - 0.15;
        float m = smoothstep(n - 0.035, n + 0.035, e);
        float fringe = clamp(1.0 - abs(e - n) / 0.07, 0.0, 1.0) * (1.0 - abs(2.0*k - 1.0));
        col = mix(mix(a, b, m), inkc, fringe * 0.55);
      } else if (type == 2) {     // 笔刷：一笔扫过，边缘有飞白
        vec3 a = texture2D(tA, uv).rgb;
        float x = dir > 0.0 ? uv.x : 1.0 - uv.x;
        float edge = k * 1.35 - 0.18 + (fbm(vec2(uv.y*4.0, seed)) - 0.5) * 0.14 + (fbm(vec2(uv.y*40.0, seed)) - 0.5) * 0.012;
        float m = smoothstep(x - 0.03, x + 0.03, edge);
        float band = smoothstep(0.0, 0.02, edge - x) * (1.0 - smoothstep(0.02, 0.09, edge - x));
        float dry = smoothstep(0.25, 0.6, fbm(vec2(uv.y*90.0, x*3.0 + seed)));
        col = mix(a, b, m);
        col = mix(col, inkc, band * dry * 0.75 * (1.0 - abs(2.0*k - 1.0)));
      } else if (type == 3) {     // 雾化：两镜之间起一层薄雾，不到纸白
        vec3 a = texture2D(tA, uv).rgb;
        float h = sin(k * 3.14159) * (0.22 + 0.18 * fbm(uv*asp*2.0 + seed + k));
        col = mix(mix(a, b, smoothstep(0.15, 0.85, k)), paper, h);
      } else if (type == 4) {     // 推近：上一镜继续推近、发虚，下一镜叠入
        vec2 c = (uv - 0.5) / (1.0 + k * 0.35) + 0.5;
        vec3 a = vec3(0.0);
        for (int i = 0; i < 6; i++) { float s = 1.0 - float(i) * 0.012 * k; a += texture2D(tA, (c - 0.5) * s + 0.5).rgb; }
        a /= 6.0;
        col = mix(a, b, smoothstep(0.1, 0.9, k));
      }
      col += (hash(uv*res + vec2(frame*1.731, frame*0.917)) - 0.5) * 0.035;          // 动态颗粒
      col *= 1.0 - 0.22*pow(length(uv-0.5)*1.45, 2.6);                                 // 暗角
      gl_FragColor = vec4(col, 1.0);
    }`,
  depthTest: false, depthWrite: false,
});
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), inkMat);
quad.frustumCulled = false;
const postScene = new THREE.Scene(); postScene.add(quad);
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

// ---------- 工具 ----------
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp01 = (k) => Math.min(1, Math.max(0, k));
const smooth = (k) => { k = clamp01(k); return k * k * (3 - 2 * k); };
const lerpV = (a, b, k) => a.clone().lerp(b, k); // k 不截断：镜头时长之外线性外推
let W_ = null;

function act(g, role, fade = 0.35) {
  const a = g.userData.actions; if (!a) return;
  const want = a[role] || a.idle;
  if (g.userData.cur === want) return;
  if (g.userData.cur) g.userData.cur.fadeOut(fade);
  want.reset().fadeIn(fade).play();
  g.userData.cur = want;
}
const facing = (g) => V3(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y));
const talkWindow = (line, lt) => { const at = VERT ? 0.35 : 0.8; return line && lt >= at && lt < at + VO[line]; };

// ---------- 镜头 ----------
// state(s, lt) → 世界状态；cam(s, lt) → { pos, look, dof }；pose(s, lt) → 主镜头才执行的人物动作
const SHOT = {
  open: {
    state: () => ({ stele: 'blank', site: true, people: true, player: true }),
    cam(s, lt) {
      const k = lt / s.dur; const kk = k < 1 ? Math.pow(Math.max(k, 0), 1.6) : 1 + 1.6 * (k - 1); // 起步缓、收尾带速度
      return { pos: lerpV(V3(-13, 9, 26), V3(-5, 4.6, 15), kk), look: lerpV(V3(0, 2, -30), V3(0, 1.8, -24), kk), dof: 0.15 };
    },
    pose() { act(W_.player, 'idle'); },
  },
  stone: {
    state: () => ({ stele: 'blank', site: true, people: true, player: true }),
    cam: (s, lt) => { const k = lt / s.dur; return { pos: lerpV(V3(1.6, 2.0, 11.5), V3(0.7, 1.75, 9.0), k), look: V3(0, 1.5, 2), dof: 0.35 }; },
    pose() { act(W_.player, 'idle'); },
  },
  person: {
    state: () => ({ stele: 'blank', site: true, people: true, player: false }),
    cam(s, lt) {
      const g = W_.people[s.person], k = lt / s.dur;
      const f = facing(g), side = V3(f.z, 0, -f.x);
      const head = g.position.clone().add(V3(0, s.person === 'zhoubo' || s.person === 'amu' ? 1.0 : 1.35, 0));
      const d = lerpV(V3(VERT ? 3.6 : 3.4, 1.2, 1.7), V3(VERT ? 2.9 : 2.5, 0.45, 1.55), k); // 距离、侧移（六人同一方向漂移）、高度
      return { pos: g.position.clone().addScaledVector(f, d.x).addScaledVector(side, d.y).add(V3(0, d.z, 0)), look: head, dof: 0.9 };
    },
    pose(s, lt) { act(W_.people[s.person], talkWindow(s.line, lt) ? 'talk' : 'work'); },
  },
  grid: {
    state: (s, lt) => {
      const n = Math.floor(clamp01(lt / s.dur / 0.6) * CELLS.filter((c) => c).length);
      return { stele: lt < 0 ? 'grid:0' : 'grid:' + n, site: true, people: true, player: false };
    },
    cam: (s, lt) => { const k = lt / s.dur; return { pos: lerpV(V3(0.5, 1.55, VERT ? 6.2 : 5.5), V3(0.15, 1.5, VERT ? 5.5 : 4.85), k), look: V3(0, 1.48, 2), dof: 0.55 }; },
    pose() {},
  },
  who: {
    state: (s, lt) => ({ stele: 'full', site: true, people: true, player: false, dark: smooth(lt / s.dur * 1.6) * 0.45 }),
    cam(s, lt) {
      const g = W_.people.xuwen, k = lt / s.dur; const f = facing(g), side = V3(f.z, 0, -f.x);
      const head = g.position.clone().add(V3(0, 1.58, 0));
      const d = lerpV(V3(1.7, 0.35, 1.62), V3(1.25, 0.2, 1.6), k);
      return { pos: g.position.clone().addScaledVector(f, d.x).addScaledVector(side, d.y).add(V3(0, d.z, 0)), look: head, dof: 1.0 };
    },
    pose(s, lt) { const at = VERT ? 0.7 : 1.3; act(W_.people.xuwen, lt >= at && lt < at + 1.5 ? 'talk' : 'idle', 0.25); },
  },
  carve: {
    state: () => ({ stele: 'carve', site: true, people: true, player: false }),
    cam: (s, lt) => { const k = lt / s.dur; return { pos: lerpV(V3(1.4, 1.6, VERT ? 5.2 : 4.6), V3(0.9, 1.55, VERT ? 4.7 : 4.1), k), look: V3(0, 1.45, 2), dof: 0.6 }; },
    pose() {},
  },
  later: {
    state: () => ({ stele: 'later', site: false, people: false, player: false, fog: [8, 90] }),
    cam: (s, lt) => { const k = lt / s.dur; return { pos: lerpV(V3(-2.6, 1.6, 6.2), V3(1.4, 1.9, 5.2), k), look: lerpV(V3(0, 1.2, 2), V3(0, 1.3, 2), k), dof: 0.45 }; },
    pose() {},
  },
  title: {
    state: (s, lt) => ({ stele: 'later', site: false, people: false, player: false, fog: [8, 90], wash: 1 - smooth(lt / s.dur * 1.4) * 0.65 }),
    cam: (s, lt) => { const k = lt / s.dur; return { pos: lerpV(V3(0, 3.2, 15), V3(0, 4.2, 22), k), look: lerpV(V3(0, 3.6, -2), V3(0, 4.8, -20), k), dof: 0.1 }; },
    pose() {},
  },
};

// ---------- 世界状态 ----------
const steleCache = {};
let steleKey = null, siteOn = true;
const carveGlow = new Float32Array(100);
let carveHash = '';
function applySteleState(key) {
  const st = W_.stele;
  if (key === 'carve') {
    const h = Array.from(carveGlow).map((v) => v.toFixed(2)).join();
    if (steleKey === 'carve' && h === carveHash) return;
    steleKey = 'carve'; carveHash = h;
    st.glow = carveGlow; st.draw(CELLS); st.glow = null;
    return;
  }
  if (key === steleKey) return;
  steleKey = key;
  if (!steleCache[key]) {
    if (key === 'blank') st.draw([]);
    else if (key === 'full') st.draw(CELLS);
    else if (key === 'later') st.draw(erodeCells(CELLS), { weather: 1 });
    else if (key.startsWith('grid:')) { st.draw(CELLS, { upto: +key.slice(5) }); return; } // 逐字变化，不缓存
    const c = document.createElement('canvas'); c.width = st.canvas.width; c.height = st.canvas.height;
    c.getContext('2d').drawImage(st.canvas, 0, 0);
    steleCache[key] = c;
    return;
  }
  st.canvas.getContext('2d').drawImage(steleCache[key], 0, 0);
  st.tex.needsUpdate = true;
}
function applyState(stt) {
  applySteleState(stt.stele);
  const later = stt.stele === 'later';
  W_.stele.group.rotation.z = later ? 0.05 : 0;
  W_.stele.group.position.y = later ? -0.25 : 0;
  if (siteOn !== stt.site) { siteOn = stt.site; scene.traverse((o) => { if (o.userData.site) o.visible = siteOn; }); }
  for (const id of ORDER) W_.people[id].visible = stt.people;
  W_.player.visible = stt.player;
  const [near, far] = stt.fog || [18, 150];
  scene.fog.near = near; scene.fog.far = far;
  inkMat.uniforms.dark.value = stt.dark || 0;
  inkMat.uniforms.wash.value = stt.wash ?? 1;
}

// 手持感：极轻的呼吸式漂移，按全片时间连续
function float(t) {
  return { p: V3(Math.sin(t * 0.37) * 0.025 + Math.sin(t * 0.83 + 1) * 0.01, Math.sin(t * 0.51 + 2) * 0.018, Math.sin(t * 0.29 + 4) * 0.012),
    l: V3(Math.sin(t * 0.41 + 3) * 0.02, Math.sin(t * 0.57 + 5) * 0.012, 0) };
}

// 渲染一个镜头的一张水墨画到 rtInk[slot]
function renderView(s, lt, slot, t, camOverride = null) {
  applyState(SHOT[s.id].state(s, lt));
  const c = camOverride || SHOT[s.id].cam(s, lt);
  const fl = float(t);
  camera.position.copy(c.pos).add(fl.p);
  const look = c.look.clone().add(fl.l);
  camera.lookAt(look);
  // 顺光：太阳从镜头一侧斜上方照过去
  sun.target.position.set(look.x, 0, look.z);
  const toCam = camera.position.clone().sub(look).setY(0).normalize();
  sun.position.copy(sun.target.position).addScaledVector(toCam, 16).addScaledVector(V3(toCam.z, 0, -toCam.x), 9).add(V3(0, 20, 0));
  inkMat.uniforms.focus.value = camera.position.distanceTo(look);
  inkMat.uniforms.dof.value = c.dof ?? 0.3;
  const idx = PLAN.shots.indexOf(s);
  inkMat.uniforms.seed.value = idx * 3.7;
  inkMat.uniforms.reveal.value = s.id === 'open' ? clamp01(lt / 3.2) : 1;
  renderer.setRenderTarget(rtScene); quad.material = inkMat;
  renderer.render(scene, camera);
  renderer.setRenderTarget(rtInk[slot]);
  renderer.render(postScene, postCam);
}

// ---------- 文字与墨点叠加 ----------
const FONT = 'WenKai, "LXGW WenKai", KaiTi, serif';
const S = Math.min(W, H) / 1080;
const layer = document.createElement('canvas'); layer.width = W; layer.height = H;
const lctx = layer.getContext('2d');
function rng(seed) { let x = seed * 9301 + 49297; return () => { x = (x * 9301 + 49297) % 233280; return x / 233280; }; }

// 墨渗显字：把文字画到图层，再用一组逐渐长大的模糊墨团做遮罩
function inkReveal(draw, progress, seed, box) {
  if (progress <= 0) return;
  lctx.clearRect(0, 0, W, H);
  lctx.globalCompositeOperation = 'source-over';
  draw(lctx);
  if (progress < 1) {
    lctx.globalCompositeOperation = 'destination-in';
    lctx.filter = `blur(${10 * S}px)`;
    lctx.fillStyle = '#000';
    const r = rng(seed);
    for (let i = 0; i < 26; i++) {
      const cx = box.x + r() * box.w, cy = box.y + r() * box.h, delay = r() * 0.45, grow = 0.6 + r() * 0.8;
      const p = clamp01((progress - delay) / 0.55);
      if (p <= 0) continue;
      lctx.beginPath(); lctx.arc(cx, cy, p * grow * Math.max(box.w, box.h) * 0.42, 0, 7); lctx.fill();
    }
    lctx.filter = 'none';
  }
  lctx.globalCompositeOperation = 'source-over';
  ctx2d.drawImage(layer, 0, 0);
}

// 空中缓缓飘的细小墨点
const SPECKS = (() => { const r = rng(7); return Array.from({ length: 42 }, () => ({ x: r(), y: r(), s: 1 + r() * 2.6, a: 0.08 + r() * 0.22, vx: (r() - 0.5) * 0.012, vy: -0.004 - r() * 0.01, ph: r() * 6 })); })();
function specks(t) {
  ctx2d.save();
  for (const p of SPECKS) {
    const x = ((p.x + p.vx * t + Math.sin(t * 0.3 + p.ph) * 0.01) % 1 + 1) % 1 * W;
    const y = ((p.y + p.vy * t) % 1 + 1) % 1 * H;
    ctx2d.globalAlpha = p.a; ctx2d.fillStyle = '#1a1c1d';
    ctx2d.beginPath(); ctx2d.arc(x, y, p.s * S, 0, 7); ctx2d.fill();
  }
  ctx2d.restore();
}

function textBlock(t) {
  ctx2d.textAlign = 'center';
  ctx2d.textBaseline = 'alphabetic';
  const live = PLAN.subs.filter((sb) => t >= sb.t0 && t <= sb.t1);
  if (live.length) {
    const sb = live[0];
    const a = Math.min(1, (t - sb.t0) / 0.3, (sb.t1 - t) / 0.3);
    const yc = VERT ? H * 0.78 : H - 120 * S;
    const bh = (VERT ? 230 : 170) * S;
    const g = ctx2d.createLinearGradient(0, yc - bh * 0.62, 0, yc + bh * 0.38);
    g.addColorStop(0, 'rgba(236,230,216,0)'); g.addColorStop(0.35, 'rgba(236,230,216,.72)');
    g.addColorStop(0.75, 'rgba(236,230,216,.72)'); g.addColorStop(1, 'rgba(236,230,216,0)');
    ctx2d.globalAlpha = a; ctx2d.fillStyle = g; ctx2d.fillRect(0, yc - bh * 0.62, W, bh);
    ctx2d.globalAlpha = 1;
  }
  for (const sub of PLAN.subs) {
    if (t < sub.t0 || t > sub.t1) continue;
    const a = Math.min(1, (t - sub.t0) / 0.3, (sub.t1 - t) / 0.3);
    const y = VERT ? H * 0.78 : H - 120 * S;
    ctx2d.globalAlpha = a;
    const size = (VERT ? 50 : 46) * S;
    ctx2d.font = `${size}px ${FONT}`;
    const lines = wrapText(sub.text, W * (VERT ? 0.84 : 0.8));
    lines.forEach((ln, i) => halo(ctx2d, ln, W / 2, y + i * size * 1.35, sub.action ? '#4d524f' : '#16191a'));
    if (sub.who) { ctx2d.font = `${size * 0.6}px ${FONT}`; halo(ctx2d, sub.who, W / 2, y - size * 1.15, '#5a564c'); }
  }
  ctx2d.globalAlpha = 1;
  for (const c of PLAN.cards) {
    if (t < c.t0 || t > c.t1) continue;
    const out = clamp01((c.t1 - t) / 0.6);
    if (c.kind === 'place') {
      const x = VERT ? W - 110 * S : W - 150 * S, y0 = VERT ? 220 * S : 160 * S;
      ctx2d.globalAlpha = out;
      inkReveal((g) => { g.font = `${40 * S}px ${FONT}`; g.textAlign = 'center'; [...c.text].forEach((ch, i) => { if (ch !== ' ' && ch !== '·') halo(g, ch, x, y0 + i * 48 * S, '#2a2d2e'); }); },
        (t - c.t0) / 1.6, 11, { x: x - 40 * S, y: y0 - 40 * S, w: 80 * S, h: 48 * S * c.text.length + 40 * S });
    } else if (c.kind === 'overflow') {
      ctx2d.font = `${64 * S}px ${FONT}`;
      const spread = Math.max(0, (t - c.t0) - 0.8) * 6 * S;
      ctx2d.globalAlpha = Math.min(1, (t - c.t0) / 0.8, out) * 0.85;
      [...c.text].forEach((ch, i) => {
        const x = W / 2 + (i - 2) * 80 * S + (i - 2) * spread, y = (VERT ? H * 0.2 : H * 0.18) + Math.sin(i * 1.7) * spread * 0.6;
        halo(ctx2d, ch, x, y, '#6b6e6a');
      });
    } else if (c.kind === 'title') {
      const ty = VERT ? H * 0.2 : H * 0.14;
      ctx2d.globalAlpha = 1;
      inkReveal((g) => {
        g.textAlign = 'center';
        g.font = `${30 * S}px ${FONT}`; halo(g, '《山河有迹》', W / 2, ty, '#3a3d3e');
        g.font = `${150 * S}px ${FONT}`; halo(g, '无 名 碑', W / 2, ty + 175 * S, '#141617');
      }, (t - c.t0) / 2.2, 23, { x: W / 2 - 300 * S, y: ty - 40 * S, w: 600 * S, h: 230 * S });
      const k2 = smooth((t - c.t0 - 1.4) / 1.2);
      ctx2d.globalAlpha = k2;
      ctx2d.font = `${28 * S}px ${FONT}`; halo(ctx2d, '一块只容百字的余石', W / 2, ty + 245 * S, '#4a4d4c');
      ctx2d.font = `${24 * S}px ${FONT}`; halo(ctx2d, 'stele.maniforld.com', W / 2, ty + 290 * S, '#5a5d5c');
      // 印：最后「盖」上去，略放大后落定
      const k3 = clamp01((t - c.t0 - 2.0) / 0.35);
      if (k3 > 0) { ctx2d.globalAlpha = k3; seal(W / 2 + 280 * S, ty + 110 * S, 70 * S * (1.25 - 0.25 * smooth(k3))); }
    }
  }
  ctx2d.globalAlpha = 1;
}
function halo(g, text, x, y, color) {
  g.save();
  g.shadowColor = 'rgba(236,230,216,.95)'; g.shadowBlur = 18 * S;
  g.fillStyle = color; g.fillText(text, x, y);
  g.shadowBlur = 0; g.fillText(text, x, y);
  g.restore();
}
function wrapText(text, maxW) {
  const res = []; let line = '';
  for (const ch of text) {
    if (ctx2d.measureText(line + ch).width > maxW && line) {
      if ('，。、；：！？」）'.includes(ch)) { res.push(line + ch); line = ''; continue; }
      res.push(line); line = ch;
    } else line += ch;
  }
  if (line) res.push(line);
  return res;
}
function seal(cx, cy, size) {
  ctx2d.save(); ctx2d.translate(cx, cy); ctx2d.rotate(-0.05);
  ctx2d.fillStyle = '#a33a2a'; ctx2d.fillRect(-size / 2, -size / 2, size, size);
  ctx2d.fillStyle = '#ece6d8'; ctx2d.font = `${size * 0.4}px ${FONT}`; ctx2d.textBaseline = 'middle'; ctx2d.textAlign = 'center';
  ctx2d.fillText('无', 0, -size * 0.21); ctx2d.fillText('名', 0, size * 0.23);
  ctx2d.restore();
}

// ---------- 逐帧 ----------
const DT = 1 / FPS;
const shotAt = (t) => PLAN.shots.find((s) => t >= s.t0 && t < s.t0 + s.dur) || PLAN.shots[PLAN.shots.length - 1];
function transAt(t) {
  for (let i = 0; i < PLAN.trans.length; i++) {
    const tr = PLAN.trans[i];
    if (tr.dur > 0 && t >= tr.at - tr.dur / 2 && t < tr.at + tr.dur / 2) return { tr, A: PLAN.shots[i], B: PLAN.shots[i + 1] };
  }
  return null;
}

// skip=true：只推进状态（人物动作、碑上的金光），不绘制——用于跳到某一帧或断点续渲
window.renderFrame = (i, skip = false) => {
  const t = i * DT;
  const s = shotAt(t);
  const lt = t - s.t0;
  // 主镜头驱动人物动作；落凿时的金光由时间直接算出
  SHOT[s.id].pose(s, lt);
  carveGlow.fill(0);
  PLAN.carveHits.forEach((h, n) => { const d = t - h; if (d >= 0) for (const c of [n * 10, n * 10 + 1, n * 10 + 2]) carveGlow[c] = Math.max(0, 1 - d * 0.55); });
  for (const id of ORDER) { const mx = W_.people[id].userData.mixer; if (mx) mx.update(DT); }
  if (W_.player.userData.mixer) W_.player.userData.mixer.update(DT);
  if (skip) return null;

  const x = transAt(t);
  finalMat.uniforms.frame.value = i;
  if (!x) {
    renderView(s, lt, 1, t);
    finalMat.uniforms.type.value = 0;
  } else if (x.tr.type === 'flow') {
    // 镜头连续：两个机位按平滑曲线过渡，世界状态跟随后一镜
    const k = smooth((t - (x.tr.at - x.tr.dur / 2)) / x.tr.dur);
    const ca = SHOT[x.A.id].cam(x.A, t - x.A.t0), cb = SHOT[x.B.id].cam(x.B, t - x.B.t0);
    const cam = { pos: ca.pos.clone().lerp(cb.pos, k), look: ca.look.clone().lerp(cb.look, k), dof: (ca.dof ?? 0.3) * (1 - k) + (cb.dof ?? 0.3) * k };
    renderView(t < x.tr.at ? x.A : x.B, t - (t < x.tr.at ? x.A : x.B).t0, 1, t, cam);
    finalMat.uniforms.type.value = 0;
  } else {
    const k = clamp01((t - (x.tr.at - x.tr.dur / 2)) / x.tr.dur);
    renderView(x.A, t - x.A.t0, 0, t);
    renderView(x.B, t - x.B.t0, 1, t);
    finalMat.uniforms.type.value = TYPES[x.tr.type];
    finalMat.uniforms.k.value = k;
    finalMat.uniforms.dir.value = x.tr.dir;
    finalMat.uniforms.seed.value = PLAN.trans.indexOf(x.tr) * 5.3;
  }
  renderer.setRenderTarget(null);
  quad.material = finalMat;
  renderer.render(postScene, postCam);
  quad.material = inkMat;
  ctx2d.drawImage(glCanvas, 0, 0);
  specks(t);
  textBlock(t);
  return out.toDataURL('image/jpeg', 0.93);
};

(async () => {
  try { await document.fonts.load('48px WenKai', '无名碑'); } catch (e) { /* ignore */ }
  W_ = await buildWorld(scene);
  await W_.ready;
  for (const id of ORDER) act(W_.people[id], 'work', 0);
  act(W_.player, 'idle', 0);
  W_.player.position.copy(START_POS); W_.player.rotation.y = Math.PI;
  W_.stele.draw([]);
  renderer.compile(scene, camera);
  window.trailerInfo = { frames: Math.ceil(PLAN.total * FPS), fps: FPS, total: PLAN.total, W, H, format: FORMAT, STELE: STELE_POS.toArray() };
  document.body.dataset.ready = '1';
})();
