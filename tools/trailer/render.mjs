// 宣传片成片：逐帧渲染 game/trailer.html → JPEG 序列，按 game/js/trailer_plan.js 混音，ffmpeg 合成 MP4。
// 用法（需先在 game/ 起静态服务：python3 -m http.server 8765）：
//   node tools/trailer/render.mjs h WORK_DIR OUT.mp4     横版 1920×1080
//   node tools/trailer/render.mjs v WORK_DIR OUT.mp4     竖版 1080×1920
// WORK_DIR 里需要 vo/（n1.wav …，tools/voice_gen.py 生成）和 sfx/（sfx_*.mp3）；配乐取 game/assets/music/。
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildPlan } from '../../game/js/trailer_plan.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [FORMAT = 'h', WORK, OUT] = process.argv.slice(2);
const FPS = 24;
const plan = buildPlan(FORMAT);
const frames = path.join(WORK, `frames-${FORMAT}`);
fs.mkdirSync(frames, { recursive: true });

async function renderFrames() {
  const total = Math.ceil(plan.total * FPS);
  if (fs.existsSync(path.join(frames, `${String(total - 1).padStart(5, '0')}.jpg`))) { console.log('frames already rendered'); return; }
  const w = FORMAT === 'v' ? 1080 : 1920, h = FORMAT === 'v' ? 1920 : 1080;
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', (e) => console.error('PAGEERR', e.message));
  await p.goto(`http://localhost:${process.env.PORT || 8765}/trailer.html?f=${FORMAT}&w=${w}&h=${h}&fps=${FPS}`);
  await p.waitForSelector('body[data-ready="1"]', { timeout: 300000 });
  const t0 = Date.now();
  for (let i = 0; i < total; i++) {
    const f = path.join(frames, `${String(i).padStart(5, '0')}.jpg`);
    // 断点续渲：已有的帧只推进状态不绘制
    if (fs.existsSync(f) && fs.statSync(f).size > 0) { await p.evaluate((i) => window.renderFrame(i, true), i); continue; }
    const url = await p.evaluate((i) => window.renderFrame(i), i);
    fs.writeFileSync(f + '.tmp', Buffer.from(url.split(',')[1], 'base64')); fs.renameSync(f + '.tmp', f);
    if (i % 100 === 0) console.log(`frame ${i}/${total}  ${((Date.now() - t0) / (i + 1) / 1000).toFixed(2)} s/frame`);
  }
  await b.close();
}

function mixAudio() {
  const inputs = [], filters = [], labels = [];
  let count = 0;
  const add = (file, chain, pre = []) => { inputs.push(...pre, '-i', file); const n = count++; filters.push(`[${n}:a]${chain}[a${n}]`); labels.push(`[a${n}]`); };
  const ms = (t) => Math.max(0, Math.round(t * 1000));
  const fmt = 'aformat=sample_rates=48000:channel_layouts=stereo';
  for (const c of plan.cues) {
    if (c.kind === 'vo') add(path.join(WORK, 'vo', `${c.file}.wav`), `${fmt},volume=${c.gain},adelay=${ms(c.t)}|${ms(c.t)}`);
    else if (c.kind === 'sfx') {
      const trim = c.dur ? `atrim=0:${c.dur},afade=t=out:st=${Math.max(0, c.dur - c.fade)}:d=${c.fade},` : '';
      add(path.join(WORK, 'sfx', `${c.file}.mp3`), `${fmt},${trim}afade=t=in:d=0.15,volume=${c.gain},adelay=${ms(c.t)}|${ms(c.t)}`);
    } else if (c.kind === 'bed') {
      add(path.join(WORK, 'sfx', `${c.file}.mp3`), `${fmt},atrim=0:${c.dur},afade=t=in:d=2,afade=t=out:st=${c.dur - 3}:d=3,volume=${c.gain}`, ['-stream_loop', '-1']);
    }
  }
  for (const m of plan.music) {
    const d = m.t1 - m.t0;
    add(path.join(ROOT, 'game/assets/music', `${m.file}.mp3`),
      `${fmt},atrim=0:${d},afade=t=in:d=${m.fadeIn},afade=t=out:st=${Math.max(0, d - m.fadeOut)}:d=${m.fadeOut},volume=${m.gain},adelay=${ms(m.t0)}|${ms(m.t0)}`);
  }
  const wav = path.join(WORK, `mix-${FORMAT}.wav`);
  const fc = `${filters.join(';')};${labels.join('')}amix=inputs=${labels.length}:normalize=0:duration=longest,atrim=0:${plan.total},loudnorm=I=-16:TP=-1.5:LRA=11[out]`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...inputs, '-filter_complex', fc, '-map', '[out]', '-ar', '48000', wav], { stdio: 'inherit' });
  return wav;
}

if (process.env.AUDIO_ONLY) { console.log('mix', mixAudio()); process.exit(0); }
await renderFrames();
const wav = mixAudio();
execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', path.join(frames, '%05d.jpg'), '-i', wav,
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
  '-c:a', 'aac', '-b:a', '192k', '-shortest', OUT], { stdio: 'inherit' });
console.log('done', OUT);
