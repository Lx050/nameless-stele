// 宣传片时间线（横版 90 秒 / 竖版 60 秒）：镜头、配音、音效、配乐、字幕。
// 渲染页 js/trailer.js 与混音脚本 tools/trailer/render.mjs 共用这一份，保证声画对齐。

// 配音时长（秒），由 tools/voice_gen.py 生成后测得
export const VO = { n1: 3.47, r1: 4.84, z1: 5.19, c1: 4.57, l1: 2.70, a1: 3.89, x1: 5.90, n2: 2.77, x2: 1.32, n3: 7.44, n4: 2.12 };
export const LINES = {
  n1: ['', '长陵神道，石像生将竣。'],
  r1: ['营造所差役', '工程上剩的料。刻什么，你自己定——只容百字。'],
  z1: ['周伯 · 老石匠', '我凿了四十年石头，没有一件写过我的名字。'],
  c1: ['赵成 · 运石工', '册子上不这么写，册子上写「力夫一名」。'],
  l1: ['陆生 · 画师', '一环一环下来，最后算谁的？'],
  a1: ['阿木 · 年轻木匠', '这屋是我自己的。现在只有骨头。'],
  x1: ['许文 · 书吏', '石匠若干，力夫若干，木匠若干。天天如此。'],
  n2: ['', '六个人。一百个字。'],
  x2: ['许文', '——那谁记你？'],
  n3: ['', '六百年后，有人读到这块碑。他只知道，石头上写了什么。'],
  n4: ['', '你会把谁，刻上去？'],
};
// 凿石音效里三下敲击的时刻（秒，相对音效开头），由音效文件测得
export const CHISEL_HITS = [0.13, 1.64, 3.21];

const PEOPLE_SHOTS = [
  ['zhoubo', 'z1', 'sfx_carve'],
  ['zhaocheng', 'c1', 'sfx_rope'],
  ['liuniang', null, 'sfx_needle'],
  ['lusheng', 'l1', 'sfx_brush'],
  ['amu', 'a1', 'sfx_plane'],
  ['xuwen', 'x1', 'sfx_brush'],
];

export function buildPlan(format = 'h') {
  const V = format === 'v';
  const shots = [], cues = [], subs = [], cards = [];
  let t = 0;
  const shot = (id, dur, extra = {}) => { const s = { id, t0: t, dur, ...extra }; shots.push(s); t += dur; return s; };
  const vo = (id, at) => { cues.push({ t: at, kind: 'vo', file: id, gain: 1 }); subs.push({ t0: at - 0.1, t1: at + VO[id] + 0.5, who: LINES[id][0], text: LINES[id][1] }); };
  const sfx = (file, at, gain = 1, dur = null, fade = 0.6) => cues.push({ t: at, kind: 'sfx', file, gain, dur, fade });

  // 1 墨晕开 → 神道
  let s = shot('open', V ? 4.6 : 8);
  sfx('sfx_inkdrop', s.t0 + 0.1, 0.9);
  vo('n1', s.t0 + (V ? 1.0 : 3.0));
  cards.push({ t0: s.t0 + 0.6, t1: s.t0 + s.dur - 0.3, text: '正统三年秋 · 天寿山', kind: 'place' });

  // 2 余石
  s = shot('stone', V ? 5.6 : 7.5);
  vo('r1', s.t0 + (V ? 0.4 : 1.0));

  // 3–8 六个人
  for (const [id, line, fx] of PEOPLE_SHOTS) {
    const dur = line ? VO[line] + (V ? 0.7 : 1.7) : (V ? 3.6 : 5);
    s = shot('person', dur, { person: id, line });
    sfx(fx, s.t0, 0.55, dur + 0.4, 0.4);
    if (line) vo(line, s.t0 + (V ? 0.35 : 0.8));
    else subs.push({ t0: s.t0 + 0.6, t1: s.t0 + dur - 0.2, who: '柳娘 · 织工', text: '（手里的针没有停）', action: true });
  }

  // 9 碑面落字、溢出
  s = shot('grid', V ? 5 : 9);
  vo('n2', s.t0 + s.dur - VO.n2 - (V ? 0.4 : 0.8));
  cards.push({ t0: s.t0 + s.dur * 0.55, t1: s.t0 + s.dur, text: '石不能尽言', kind: 'overflow' });
  const gridStart = s.t0;

  // 10 那谁记你
  s = shot('who', V ? 3.6 : 6);
  vo('x2', s.t0 + (V ? 0.7 : 1.3));
  const whoStart = s.t0;

  // 11 落凿
  s = shot('carve', V ? 4.4 : 7);
  sfx('sfx_chisel3', s.t0 + (V ? 0.2 : 0.8), 1, 4.4, 1.0); // 只取前三下
  const carveHits = CHISEL_HITS.map((h) => s.t0 + (V ? 0.2 : 0.8) + h);

  // 12 六百年后
  s = shot('later', V ? 8.6 : 12);
  sfx('sfx_crack', s.t0 + (V ? 0.4 : 1.2), 0.7);
  vo('n3', s.t0 + (V ? 0.8 : 3.0));
  const laterStart = s.t0;

  // 13 片名
  s = shot('title', V ? 4 : 7);
  vo('n4', s.t0 + (V ? 0.4 : 1.0));
  cards.push({ t0: s.t0 + 0.3, t1: s.t0 + s.dur, text: '无名碑', kind: 'title' });

  const total = t;
  // 转场：每个剪接点一种处理，以剪接点为中心展开 dur 秒（cut 为硬切）
  // flow 镜头连续过渡（不叠画）；ink 墨渗；brush 笔刷扫过（dir 方向）；mist 雾化叠化；zoom 推近叠化
  const T = V ? 0.7 : 1;
  const kinds = [
    ['flow', 2.0], ['ink', 1.2], ['brush', 0.9, 1], ['mist', 1.2], ['brush', 0.9, -1], ['zoom', 0.8], ['ink', 1.0],
    ['ink', 1.4], ['cut', 0], ['cut', 0], ['mist', 2.0], ['flow', 2.5],
  ];
  const trans = kinds.map(([type, dur, dir = 1], i) => ({ type, dur: dur * T, dir, at: shots[i + 1].t0 }));
  // 配乐：秋风词（开场到六人）→ 泛音（碑面）→ 静默（那谁记你、落凿）→ 梅花三弄泛音（六百年后、片名）
  const music = [
    { file: 'title', t0: 0, t1: gridStart + 0.6, gain: 0.55, fadeIn: 2.5, fadeOut: 1.2 },
    { file: 'choice', t0: gridStart, t1: whoStart, gain: 0.6, fadeIn: 1.0, fadeOut: 0.25 },
    { file: 'later', t0: laterStart - 0.3, t1: total, gain: 0.6, fadeIn: 2.0, fadeOut: 2.5 },
  ];
  // 风声铺底：全片，落凿时更低
  cues.push({ t: 0, kind: 'bed', file: 'sfx_wind', gain: 0.22, dur: total });
  return { format, total, shots, cues, subs, cards, music, carveHits, whoStart, trans };
}
