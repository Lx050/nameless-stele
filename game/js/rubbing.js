// 碑拓：把一次刻碑画成一张可保存、可分享的拓片图。
// 左：当年刻下的碑面；右：六百年后风化的残碑；下：后人的解读与当年的取舍。
// 拓片的样子是墨底白字——纸覆在碑面上捶墨，刻进去的字吃不到墨，留出纸色。

const FONT = 'WenKai, "LXGW WenKai", "Kaiti SC", STKaiti, KaiTi, serif';
const PAPER = '#ebe4d3';
const INK = '#1e2021';
const SEAL = '#a33a2a';
const W = 1080, H = 1620;

export const ENDING_NAME = { signed: '刻者留名', unsigned: '无名之碑', full: '石尽其言' };

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}
function seedOf(cells) {
  let h = 2166136261;
  for (const ch of cells.join('|')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

function paper(x, r) {
  x.fillStyle = PAPER;
  x.fillRect(0, 0, W, H);
  // 纸纤维与斑点
  for (let i = 0; i < 2600; i++) {
    x.fillStyle = `rgba(${r() < 0.5 ? '120,105,80' : '255,255,250'},${0.04 + r() * 0.06})`;
    const px = r() * W, py = r() * H;
    if (r() < 0.7) x.fillRect(px, py, 1 + r() * 2, 1 + r() * 2);
    else { x.save(); x.translate(px, py); x.rotate(r() * Math.PI); x.fillRect(0, 0, 8 + r() * 22, 0.8); x.restore(); }
  }
}

// 一块拓片：墨底、边缘毛糙、墨色深浅不匀，字为纸色
function slab(x, r, cells, { left, top, w, h, worn = false }) {
  const cols = 10, rows = 10;
  x.save();
  // 毛边轮廓
  x.beginPath();
  const jag = (n) => (r() - 0.5) * n;
  const pts = [];
  for (let i = 0; i <= 24; i++) pts.push([left + (w * i) / 24 + jag(4), top + jag(6)]);
  for (let i = 0; i <= 36; i++) pts.push([left + w + jag(6), top + (h * i) / 36 + jag(4)]);
  for (let i = 24; i >= 0; i--) pts.push([left + (w * i) / 24 + jag(4), top + h + jag(6)]);
  for (let i = 36; i >= 0; i--) pts.push([left + jag(6), top + (h * i) / 36 + jag(4)]);
  pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)));
  x.closePath();
  x.fillStyle = INK;
  x.fill();
  x.clip();
  // 捶墨的深浅：浅色斑与更深的墨团
  for (let i = 0; i < 160; i++) {
    const cx = left + r() * w, cy = top + r() * h, rad = 10 + r() * 60;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
    const light = r() < 0.55;
    g.addColorStop(0, light ? `rgba(90,92,92,${0.10 + r() * 0.12})` : `rgba(0,0,0,${0.2 + r() * 0.2})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
  if (worn) {
    // 六百年：斜裂与底部的风化
    x.strokeStyle = 'rgba(200,192,175,.55)';
    x.lineWidth = 2.2;
    x.beginPath();
    let px = left + w * 0.62, py = top - 4;
    x.moveTo(px, py);
    while (py < top + h) { px -= 6 + r() * 10; py += 14 + r() * 16; x.lineTo(px + jag(6), py); }
    x.stroke();
    const g = x.createLinearGradient(0, top + h * 0.78, 0, top + h);
    g.addColorStop(0, 'rgba(120,118,110,0)');
    g.addColorStop(1, 'rgba(120,118,110,.35)');
    x.fillStyle = g;
    x.fillRect(left, top + h * 0.78, w, h * 0.22);
  }
  // 字：竖排、自右向左
  const pad = w * 0.07;
  const cw = (w - pad * 2) / cols, ch = (h - pad * 2) / rows;
  x.font = `${Math.floor(Math.min(cw, ch) * 0.74)}px ${FONT}`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  cells.forEach((c, i) => {
    if (!c) return;
    const col = Math.floor(i / rows), row = i % rows;
    const cx = left + w - pad - cw * (col + 0.5), cy = top + pad + ch * (row + 0.5);
    if (c === '□') {
      // 风化无法辨识：一团发白的残痕
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, cw * 0.55);
      g.addColorStop(0, 'rgba(170,165,150,.55)');
      g.addColorStop(1, 'rgba(170,165,150,0)');
      x.fillStyle = g;
      x.fillRect(cx - cw, cy - ch, cw * 2, ch * 2);
      return;
    }
    x.fillStyle = `rgba(236,229,212,${0.82 + r() * 0.18})`;
    x.fillText(c, cx + jag(1.2), cy + jag(1.2));
  });
  x.restore();
}

function wrap(x, text, maxW) {
  const out = [];
  let line = '';
  for (const ch of text) {
    if (x.measureText(line + ch).width > maxW && line) {
      // 标点不放行首
      if ('，。、；：！？」』）'.includes(ch)) { out.push(line + ch); line = ''; continue; }
      out.push(line); line = ch;
    } else line += ch;
  }
  if (line) out.push(line);
  return out;
}

function seal(x, cx, cy, size) {
  x.save();
  x.translate(cx, cy);
  x.rotate(-0.04);
  x.fillStyle = SEAL;
  x.fillRect(-size / 2, -size / 2, size, size);
  x.fillStyle = PAPER;
  x.font = `${Math.floor(size * 0.38)}px ${FONT}`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText('无', 0, -size * 0.2);
  x.fillText('名', 0, size * 0.22);
  x.restore();
}

// run: { cells, eroded, interp: {guess, unknown}, ending, statuses: {name: 'full'|'short'|'none'}, date }
export function drawRubbing(run) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  const r = rng(seedOf(run.cells));
  paper(x, r);

  // 题头
  x.fillStyle = INK;
  x.textBaseline = 'alphabetic';
  x.textAlign = 'left';
  x.font = `30px ${FONT}`;
  x.fillText('《山河有迹》', 70, 92);
  x.font = `64px ${FONT}`;
  x.fillText('无 名 碑', 70, 168);
  x.textAlign = 'right';
  x.font = `30px ${FONT}`;
  x.fillStyle = '#5a5248';
  x.fillText('拓 本', W - 70, 92);
  x.fillStyle = INK;
  x.font = `40px ${FONT}`;
  x.fillText(ENDING_NAME[run.ending] || '', W - 70, 164);

  // 两张拓片
  const top = 220, sw = 440, sh = 560;
  slab(x, r, run.cells, { left: 70, top, w: sw, h: sh });
  slab(x, r, run.eroded, { left: W - 70 - sw, top, w: sw, h: sh, worn: true });
  x.textAlign = 'center';
  x.font = `28px ${FONT}`;
  x.fillStyle = '#4a4640';
  x.fillText('正统三年 · 当年刻下', 70 + sw / 2, top + sh + 50);
  x.fillText('六百年后 · 残碑', W - 70 - sw / 2, top + sh + 50);

  // 后人的解读
  let y = top + sh + 120;
  x.textAlign = 'left';
  x.fillStyle = INK;
  x.font = `34px ${FONT}`;
  x.fillText('六百年后，有人读到：', 70, y);
  y += 22;
  x.strokeStyle = 'rgba(30,32,33,.35)';
  x.lineWidth = 1;
  x.beginPath(); x.moveTo(70, y); x.lineTo(W - 70, y); x.stroke();
  y += 46;
  const limit = H - 250;
  // 推测与未知都要有：先各取前几条，余下的位置再按原顺序补
  const g = run.interp.guess.map((t) => ['推测', t]), u = run.interp.unknown.map((t) => ['未知', t]);
  const order = [...g.slice(0, 4), ...u.slice(0, 3), ...g.slice(4), ...u.slice(3)];
  x.font = `27px ${FONT}`;
  let room = limit - y;
  const picked = new Set();
  for (const it of order) {
    const h = wrap(x, it[1], W - 70 - 160).length * 40 + 14;
    if (h <= room) { picked.add(it); room -= h; }
  }
  for (const it of [...g, ...u]) {
    if (!picked.has(it)) continue;
    const [k, t] = it;
    const lines = wrap(x, t, W - 70 - 160);
    x.fillStyle = k === '推测' ? '#6f6a60' : '#8a8478';
    x.font = `22px ${FONT}`;
    x.fillText(k, 70, y);
    x.font = `27px ${FONT}`;
    x.fillStyle = k === '推测' ? '#2b2d2e' : '#5e5a52';
    lines.forEach((ln, i) => x.fillText(ln, 140, y + i * 40));
    y += lines.length * 40 + 14;
  }

  // 当年的取舍
  const groups = { full: [], short: [], none: [] };
  for (const [name, st] of Object.entries(run.statuses)) groups[st].push(name);
  const parts = [['全文', groups.full], ['简述', groups.short], ['未刻', groups.none]]
    .filter(([, g]) => g.length).map(([k, g]) => `${k}：${g.join('、')}`);
  y = H - 200;
  x.strokeStyle = 'rgba(30,32,33,.35)';
  x.beginPath(); x.moveTo(70, y - 44); x.lineTo(W - 70, y - 44); x.stroke();
  x.fillStyle = '#4a4640';
  x.font = `26px ${FONT}`;
  x.fillText('当年的取舍', 70, y);
  x.fillStyle = INK;
  wrap(x, parts.join('　'), W - 70 - 240 - 120).forEach((ln, i) => x.fillText(ln, 240, y + i * 38));

  // 落款与印
  x.fillStyle = '#6a645a';
  x.font = `24px ${FONT}`;
  x.fillText(`${run.date} 拓 · stele.maniforld.com`, 70, H - 70);
  seal(x, W - 120, H - 110, 92);
  return cv;
}

// 弹出预览：保存 / 分享 / 合上。手机上也可以长按图片保存。
export function showRubbing(run) {
  const cv = drawRubbing(run);
  const box = document.querySelector('#rubbing');
  const img = box.querySelector('img');
  // 文件名用 ASCII：部分浏览器会丢掉非 ASCII 的下载名
  const ymd = run.date.split('.').map((n, i) => (i ? n.padStart(2, '0') : n)).join('');
  const name = `nameless-stele-rubbing-${ymd}.png`;
  return new Promise((resolve) => {
    cv.toBlob((blob) => {
      const url = URL.createObjectURL(blob);
      img.src = url;
      box.classList.remove('hidden');
      const file = new File([blob], name, { type: 'image/png' });
      const canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
      const shareBtn = box.querySelector('.share');
      shareBtn.classList.toggle('hidden', !canShare);
      shareBtn.onclick = async () => {
        try { await navigator.share({ files: [file], title: '无名碑 · 拓本', text: '一块只容百字的余石。' }); } catch (e) { /* 取消分享 */ }
      };
      box.querySelector('.save').onclick = () => {
        const a = document.createElement('a');
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
      };
      box.querySelector('.close').onclick = () => {
        box.classList.add('hidden');
        img.removeAttribute('src');
        URL.revokeObjectURL(url);
        resolve();
      };
    }, 'image/png');
  });
}
