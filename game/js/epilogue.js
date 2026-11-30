// 尾声：六百年后的解读。
// 证据隔离：本模块只接收（1）残碑上的字（含风化缺损）（2）残碑与同址物证（3）公开背景。
// 它不 import story.js 的人物全貌，也不读取存档里的记忆与交互日志。

export const LOST = '□';

function hash(str) {
  let h = 2166136261;
  for (const ch of str) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let s = seed || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

// 风化：碑面为 10 列 × 10 行，竖排、自右向左（cells[i]：第 floor(i/10) 列自右数，第 i%10 行）。
// 右侧一道斜裂，底部两行风化更重，碑首右上角磕损。空格（未刻字）不参与风化。
export function erodeCells(cells, cols = 10, rows = 10) {
  const r = rng(hash(cells.join('|')) || 7);
  return cells.map((c, i) => {
    const col = Math.floor(i / rows), row = i % rows;
    let p = 0.07;
    if (row >= rows - 2) p += 0.2;
    if (col === row - 2 || col === row - 3) p += 0.5; // 斜裂
    if (col <= 1 && row <= 1) p += 0.2;
    const roll = r();
    return c && roll < p ? LOST : c;
  });
}

const RULES = [
  { re: /石匠|力夫|织工|画师|木匠|书吏/, kind: 'guess', t: '碑中所记多为工地上的匠役之人，而非官员。' },
  { re: /若干/, kind: 'guess', t: '当时记工或以数目计，个人姓名多不入册。' },
  { re: /四十年/, kind: 'guess', t: '其中一名石匠从业已久。' },
  { re: /麦田|念乡/, kind: 'guess', t: '至少一名力夫来自外乡，家中有田。' },
  { re: /老牛|未尝交付/, kind: 'guess', t: '画师另有未交付的画作；画作本身未见存世。' },
  { re: /图样/, kind: 'guess', t: '石兽先有图样，再行雕凿。' },
  { re: /授刀|观其落刀|学周伯|石法入木|观周伯落刀|观刀/, kind: 'guess', t: '匠人之间存在手法的传授。' },
  { re: /体例/, kind: 'guess', t: '碑文提到文书「体例」，刻碑者对官方记录的方式有所留意。' },
  { re: /未言其主|补袋|布袋/, kind: 'unknown', t: '碑文提到一只布袋，其主人是谁，碑上没有写。' },
  { re: /未成之屋|试榫/, kind: 'unknown', t: '碑文提到一间未成之屋，后来是否建成，无从查考。' },
];

const NAMES = ['周伯', '赵成', '柳娘', '陆生', '阿木', '许文'];

// evidence: { traces: Set<string> } —— 只含残碑之外仍存续的物证标记
export function interpret(cells, evidence) {
  const record = [], guess = [], unknown = [];
  const n = cells.length;
  // 碑尾三格与正文之间若隔着空格，视为落款区
  const tail = cells.slice(n - 3);
  const hasTailZone = !cells[n - 4] && tail.some((c) => c);
  const body = hasTailZone ? cells.slice(0, n - 3) : cells;
  const text = body.map((c) => c || ' ').join('');
  // 逐行（竖排一列为一行）照录，残字以 □ 标出，空格不录
  const NUM = '一二三四五六七八九十';
  for (let col = 0; col < Math.ceil(n / 10); col++) {
    const line = cells.slice(col * 10, col * 10 + 10).join('');
    if (line) record.push(`第${NUM[col] || col + 1}行　${line}`);
  }
  if (!record.length) record.push('（碑面无字）');

  const seen = NAMES.filter((nm) => text.includes(nm));
  if (seen.length) guess.push(`可辨人名 ${seen.length} 个：${seen.join('、')}。其生平均不见于其他记载。`);
  for (const rule of RULES) {
    if (rule.re.test(text)) (rule.kind === 'guess' ? guess : unknown).push(rule.t);
  }
  if (text.includes('沈砚')) guess.push('碑文提及石匠「沈砚」，其事迹由他人所述。');

  const tailText = tail.join('');
  if (hasTailZone && tailText === '沈砚刻') {
    guess.push('碑尾「沈砚刻」三字，推测刻碑者名沈砚；此外别无其人记载。');
  } else if (hasTailZone) {
    unknown.push('碑尾残存数字，或为落款，残缺不能确认。');
  } else {
    unknown.push('碑尾未见落款。刻碑者是谁，碑上没有写。');
  }

  if (evidence.traces.has('twoHands')) {
    guess.push('同址一件石兽残件，耳后纹路有两种刀法，推测出自不止一人之手。');
  }
  const lost = cells.filter((c) => c === LOST).length;
  const blank = cells.filter((c) => !c).length;
  if (lost) unknown.push(`${lost} 字风化无法辨识，不作补全。`);
  if (blank > 0) unknown.push(`碑面另有 ${blank} 格未刻字。为何留空，无从得知。`);
  unknown.push('碑面之外，当年还有多少人在场，无从得知。');

  const background = [
    '公开背景：明长陵神道石像生建于 1436—1438 年（正统年间）。',
    '残碑本体：青石，碑面十行，行十字，竖排，自右而左。',
  ];
  return { record, guess, unknown, background };
}
