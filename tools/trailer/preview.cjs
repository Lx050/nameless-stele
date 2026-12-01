// 预览：每个镜头取中间一帧，看构图与水墨效果。node tools/trailer/preview.cjs OUT_DIR [h|v] [scale]
const { chromium } = require('playwright');
const fs = require('fs');
const [OUT, F = 'h', SC = '0.5'] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const w = Math.round((F === 'v' ? 1080 : 1920) * +SC), h = Math.round((F === 'v' ? 1920 : 1080) * +SC);
  const p = await b.newPage({ viewport: { width: w, height: h } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(`http://localhost:8765/trailer.html?f=${F}&w=${w}&h=${h}`);
  await p.waitForSelector('body[data-ready="1"]', { timeout: 240000 });
  const info = await p.evaluate(() => window.trailerInfo);
  const plan = await p.evaluate(async () => { const m = await import('./js/trailer_plan.js'); return m.buildPlan(new URLSearchParams(location.search).get('f')).shots.map((s) => [s.id, s.t0, s.dur, s.person || '']); });
  fs.mkdirSync(OUT, { recursive: true });
  // 顺序渲染到每个镜头的 40%、85% 位置（中间帧逐帧推进，保证动画状态正确）
  const want = new Set();
  plan.forEach(([, t0, dur]) => { want.add(Math.floor((t0 + dur * 0.45) * info.fps)); want.add(Math.floor((t0 + dur * 0.9) * info.fps)); });
  const t = Date.now(); let n = 0;
  const last = Math.max(...want);
  for (let i = 0; i <= last; i += 1) {
    const keep = want.has(i);
    const url = await p.evaluate(([i, keep]) => { const u = window.renderFrame(i); return keep ? u : null; }, [i, keep]);
    n++;
    if (url) fs.writeFileSync(`${OUT}/f${String(i).padStart(5, '0')}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
  }
  console.log(JSON.stringify(info), 'sec/frame', ((Date.now() - t) / n / 1000).toFixed(3), errs.slice(0, 5));
  await b.close();
})();
