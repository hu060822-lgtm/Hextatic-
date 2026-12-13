import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recipesOf, componentsOf, craftableNow, recommendComps, heroIndex } from '../../app/features.js';

const details = {
  champions: { 艾希: { cost: 2 }, 安妮: { cost: 1 } },
  items: {
    無盡之刃: { from: ['暴風大劍', '拳套'] },
    死神之刃: { from: ['暴風大劍', '暴風大劍'] },
    珠光護手: { from: ['無用大棒', '拳套'] },
    暴風大劍: { desc: '散件' },
  },
};
const comps = [
  { name: 'A 陣容', tier: 'S', avgPlace: 4.2, rank: 1, units: ['艾希', '安妮'], carries: [{ unit: '艾希', items: ['無盡之刃', '死神之刃'] }] },
  { name: 'B 陣容', tier: 'A', avgPlace: 4.5, rank: 2, units: ['安妮'], carries: [{ unit: '安妮', items: ['珠光護手'] }] },
];

test('合成表與散件', () => {
  const r = recipesOf(details);
  assert.equal(Object.keys(r).length, 3);
  assert.deepEqual(componentsOf(r).slice(0, 2).sort(), ['拳套', '暴風大劍'].sort());
});

test('現在能合的裝備（同一散件需要兩個時要真的有兩個）', () => {
  const r = recipesOf(details);
  assert.deepEqual(craftableNow(['暴風大劍', '拳套'], r).map((x) => x.name), ['無盡之刃']);
  assert.ok(craftableNow(['暴風大劍', '暴風大劍'], r).some((x) => x.name === '死神之刃'));
  const sorted = craftableNow(['暴風大劍', '拳套', '無用大棒'], r, [{ name: '珠光護手', avgPlace: 3.9 }, { name: '無盡之刃', avgPlace: 4.1 }]);
  assert.equal(sorted[0].name, '珠光護手');
});

test('推薦陣容依可合件數排序，散件不重複使用', () => {
  const r = recipesOf(details);
  const rec = recommendComps(['暴風大劍', '拳套', '暴風大劍'], comps, r);
  assert.equal(rec[0].comp.name, 'A 陣容');
  assert.equal(rec[0].made.length, 1); // 3 個散件只夠合一件（無盡之刃用掉 1 大劍 + 拳套，剩 1 大劍不夠死神之刃）
  assert.equal(rec[0].half.length, 1);
  assert.deepEqual(recommendComps([], comps, r), []);
});

test('英雄索引', () => {
  const h = heroIndex(comps, [{ unit: '艾希', builds: [{ items: ['無盡之刃'] }] }], details);
  assert.equal(h[0].name, '安妮'); // 1 費在前
  const ashe = h.find((x) => x.name === '艾希');
  assert.equal(ashe.cost, 2);
  assert.equal(ashe.carryIn, 1);
  assert.equal(ashe.builds.length, 1);
  assert.equal(h.find((x) => x.name === '安妮').comps.length, 2);
});

import { activeTraits, searchBoards, transitions, unitStrength, closestComp } from '../../app/features.js';

// 小型測試資料：A 羈絆 2/4、B 羈絆 2/4、C 羈絆 3
const champs = {
  a1: { cost: 1, traits: ['A'] }, a2: { cost: 1, traits: ['A', 'C'] }, a3: { cost: 2, traits: ['A'] }, a4: { cost: 4, traits: ['A', 'B'] },
  b1: { cost: 1, traits: ['B'] }, b2: { cost: 2, traits: ['B', 'C'] }, b3: { cost: 3, traits: ['B'] },
  c1: { cost: 3, traits: ['C'] }, x1: { cost: 5, traits: ['X'], unlock: ['條件'] }, solo: { cost: 1, traits: ['Z'] },
};
const traits = {
  A: { levels: [{ count: 2, style: 1 }, { count: 4, style: 3 }] },
  B: { levels: [{ count: 2, style: 1 }, { count: 4, style: 3 }] },
  C: { levels: [{ count: 3, style: 2 }] },
  X: { levels: [{ count: 1, style: 4 }] },
  Z: { levels: [{ count: 3, style: 1 }] },
};

test('羈絆計算', () => {
  const t = activeTraits(['a1', 'a2', 'a3', 'a4', 'b1'], champs, traits);
  const A = t.find((x) => x.name === 'A');
  assert.equal(A.count, 4);
  assert.equal(A.active.count, 4);
  assert.equal(t.find((x) => x.name === 'B').active.count, 2);
  assert.equal(activeTraits(['a1', 'b1'], champs, traits).find((x) => x.name === 'A').active, null);
});

test('排列組合找出羈絆完整的陣容，且預設不用需解鎖英雄', () => {
  const [best] = searchBoards({ size: 6, champs, traits, results: 3 });
  const t = activeTraits(best.units, champs, traits);
  assert.ok(t.filter((x) => x.active).length >= 2, best.units.join(','));
  assert.ok(!best.units.includes('x1'));
  assert.ok(!best.units.includes('solo'));
  const withAnchor = searchBoards({ size: 5, champs, traits, anchors: ['x1'], allowUnlock: true });
  assert.ok(withAnchor[0].units.includes('x1'));
});

test('過渡陣容遵守費用上限並保留大成英雄', () => {
  const final = ['a1', 'a2', 'a3', 'a4', 'b2', 'c1', 'b3', 'b1'];
  const tr = transitions(final, { champs, traits, steps: [4, 6] });
  assert.equal(tr.length, 3);
  assert.equal(tr[0].size, 4);
  assert.ok(tr[0].units.every((u) => champs[u].cost <= 2));
  assert.ok(tr[0].keep.length >= 3);
  assert.deepEqual(tr.at(-1).units, final);
});

test('英雄強度與相似陣容', () => {
  const comps = [{ units: ['a1', 'a2'], carries: [{ unit: 'a1', items: [] }], avgPlace: 4.0, games: 1000 }];
  const s = unitStrength(comps);
  assert.ok(s.a1 > s.a2);
  assert.equal(closestComp(['a1', 'b1'], comps).overlap, 1);
});

test('沒有門檻的英雄專屬羈絆視為啟動', () => {
  const t = activeTraits(['u'], { u: { traits: ['專屬'] } }, { 專屬: { levels: [] } });
  assert.equal(t[0].unique, true);
  assert.ok(t[0].active);
});

test('自創陣容：以不同羈絆為核心，結果彼此不同', async () => {
  const { generateComps } = await import('../../app/features.js');
  const r = generateComps({ size: 5, champs, traits, results: 4 });
  assert.ok(r.length >= 1);
  assert.ok(r.every((x) => x.core && x.units.length === 5));
  for (let i = 1; i < r.length; i++) assert.ok(r[i].units.filter((u) => !r[0].units.includes(u)).length >= 3);
  assert.ok(r.every((x) => !x.units.includes('x1'))); // 預設不用需解鎖英雄
});

test('searchBoards 相關英雄用完時仍會湊滿人口', async () => {
  const { searchBoards } = await import('../../app/features.js');
  const champs = { A: { cost: 1, traits: ['x'] }, B: { cost: 1, traits: ['x'] }, C: { cost: 1, traits: ['y'] }, D: { cost: 1, traits: ['z'] } };
  const traits = { x: { levels: [{ count: 2, style: 1 }] }, y: { levels: [{ count: 2, style: 1 }] }, z: { levels: [{ count: 2, style: 1 }] } };
  const [best] = searchBoards({ size: 4, anchors: ['A'], champs, traits });
  assert.equal(best.units.length, 4);
});

test('activeTraits 門檻資料格式不對時不會出錯', async () => {
  const { activeTraits } = await import('../../app/features.js');
  const r = activeTraits(['A'], { A: { traits: ['x'] } }, { x: { levels: 'bad' } });
  assert.equal(r[0].unique, true);
});

test('解鎖條件解析與解鎖站', async () => {
  const { parseUnlock, unlockProgress, transitions } = await import('../../app/features.js');
  const champs = {
    a1: { cost: 1, traits: ['A'] }, a2: { cost: 1, traits: ['A'] }, a3: { cost: 2, traits: ['A', 'B'] },
    b1: { cost: 1, traits: ['B'] }, b2: { cost: 2, traits: ['B'] }, c1: { cost: 1, traits: ['C'] }, c2: { cost: 3, traits: ['C'] },
    boss: { cost: 5, traits: ['A', 'C'], unlock: ['解鎖等級：6', '3名不同的A或C英雄。'] },
    star: { cost: 4, traits: ['B'], unlock: ['裝備1件道具的2星a1'] },
    gold: { cost: 4, traits: ['C'], unlock: ['戰鬥結束時擁有85或更多金錢。'] },
  };
  const traits = { A: { levels: [{ count: 2, style: 1 }, { count: 4, style: 3 }] }, B: { levels: [{ count: 2, style: 1 }] }, C: { levels: [{ count: 2, style: 1 }] } };
  const r = parseUnlock(champs.boss.unlock, champs, traits, 'boss');
  assert.equal(r.level, 6);
  assert.deepEqual(r.checks.map((c) => [c.kind, c.count]), [['traitUnits', 3]]);
  assert.equal(parseUnlock(champs.star.unlock, champs, traits, 'star').checks[0].kind, 'unitOn');
  assert.equal(parseUnlock(champs.gold.unlock, champs, traits, 'gold').manual.length, 1);
  assert.equal(unlockProgress(['a1', 'a2', 'c1'], r, champs, traits), 1);
  const final = ['boss', 'a1', 'a2', 'a3', 'b1', 'b2', 'c1', 'star'];
  const steps = transitions(final, { champs, traits });
  const st = steps.find((s) => s.unlocks?.some((u) => u.unit === 'boss'));
  assert.ok(st, '要有 boss 的解鎖站');
  assert.equal(st.size, 6);
  assert.ok(!st.units.includes('boss'));
  assert.equal(st.unlocks.find((u) => u.unit === 'boss').progress, 1);
  assert.ok(steps.at(-1).final);
});

test('英雄頁列出所有英雄，包含沒上榜的', async () => {
  const { heroIndex } = await import('../../app/features.js');
  const comps = [{ name: 'X', units: ['a'], carries: [] }];
  const h = heroIndex(comps, [], { champions: { a: { cost: 1 }, baron: { cost: 7 } } });
  assert.deepEqual(h.map((x) => x.name), ['a', 'baron']);
  assert.equal(h[1].comps.length, 0);
});

test('解鎖條件：換行串接的多個條件與「等級N以上」', async () => {
  const { parseUnlock } = await import('../../app/features.js');
  const champs = { a: { traits: ['A'] }, rakan: { traits: ['A'] } };
  const r = parseUnlock(['在等級8以上時連贏4場戰鬥\n在等級8以上時連輸3場戰鬥'], champs, { A: {} }, 'rakan');
  assert.equal(r.level, 8);
  assert.equal(r.manual.length, 2);
});

// ---------- 陣容規劃器 ----------
import { plannerTraits, planCost, planFromComp, firstEmptyHex, sanitizePlan, emblemTrait } from '../../app/features.js';

const pChamps = { 艾希: { cost: 2, traits: ['射手', '先鋒'] }, 安妮: { cost: 1, traits: ['法師'] }, 露璐: { cost: 3, traits: ['法師', '先鋒'] } };
const pTraits = { 射手: { levels: [{ count: 2, style: 2 }] }, 法師: { levels: [{ count: 2, style: 2 }, { count: 4, style: 3 }] }, 先鋒: { levels: [{ count: 2, style: 2 }] } };

test('規劃器：徽章加羈絆、同名英雄只算一次', () => {
  assert.equal(emblemTrait('射手徽章', pTraits), '射手');
  assert.equal(emblemTrait('無盡之刃', pTraits), null);
  assert.equal(emblemTrait('不存在徽章', pTraits), null);
  const t = plannerTraits([
    { name: '安妮', items: [] }, { name: '安妮', items: [] }, { name: '艾希', items: ['法師徽章'] },
  ], pChamps, pTraits);
  const mage = t.find((x) => x.name === '法師');
  assert.equal(mage.count, 2); // 安妮重複只算一次＋艾希的徽章
  assert.equal(mage.active.count, 2);
  // 已經有的羈絆再拿徽章不重複算
  const t2 = plannerTraits([{ name: '安妮', items: ['法師徽章'] }], pChamps, pTraits);
  assert.equal(t2.find((x) => x.name === '法師').count, 1);
});

test('規劃器：星級花費、自動找空格、從熱門陣容匯入', () => {
  assert.equal(planCost([{ name: '艾希', star: 2 }, { name: '安妮', star: 3 }, { name: '露璐', star: 1 }], pChamps), 2 * 3 + 9 + 3);
  assert.deepEqual(firstEmptyHex([]), { x: 4, y: 4 });
  assert.deepEqual(firstEmptyHex([{ x: 4, y: 4 }]), { x: 3, y: 4 });
  const plan = planFromComp({
    units: ['艾希', '安妮', '露璐'], carries: [],
    lineup: [{ name: '艾希', star: 3, items: ['a', 'b', 'c', 'd'] }, { name: '安妮', star: 2, items: [] }, { name: '露璐', star: 1, items: [] }],
    board: { units: [{ name: '艾希', x: 1, y: 1 }, { name: '安妮', x: 4, y: 4 }] },
  });
  assert.equal(plan.length, 3);
  assert.deepEqual(plan[0], { name: '艾希', star: 3, items: ['a', 'b', 'c'], x: 1, y: 1 });
  assert.equal(plan[1].x, 4);
  assert.deepEqual([plan[2].x, plan[2].y], [3, 4]); // 沒有站位的自動排
  const noBoard = planFromComp({ units: ['艾希', '安妮'], carries: [{ unit: '艾希', items: ['無盡之刃'] }] });
  assert.deepEqual(noBoard.map((u) => u.items.length), [1, 0]);
});

test('規劃器：讀回存檔時丟掉壞資料', () => {
  const out = sanitizePlan([
    { name: '艾希', x: 1, y: 1, star: 5, items: ['a', 1, 'b', 'c', 'd'] },
    { name: '安妮', x: 1, y: 1 }, // 重疊
    { name: '露璐', x: 9, y: 1 }, // 超出棋盤
    null,
  ]);
  assert.deepEqual(out, [{ name: '艾希', x: 1, y: 1, star: 1, items: ['a', 'b', 'c'] }]);
  assert.deepEqual(sanitizePlan('壞掉'), []);
});

import { adviseAugments } from '../../app/features.js';
test('海克斯三選一：評級＋陣容羈絆，沒有的羈絆扣分', () => {
  const augments = [{ name: '法師之冠', tier: 'B' }, { name: '射手之冠', tier: 'S' }, { name: '經濟學', tier: 'A' }];
  const descs = { 法師之冠: { desc: '獲得法師徽章' }, 射手之冠: { desc: '獲得射手徽章' }, 經濟學: { desc: '獲得金幣' } };
  const noComp = adviseAugments(['法師之冠', '射手之冠', '經濟學'], { augments, descs, champs: pChamps, traits: pTraits });
  assert.deepEqual(noComp.map((x) => x.name), ['射手之冠', '經濟學', '法師之冠']);
  const withComp = adviseAugments(['法師之冠', '射手之冠', '經濟學'], { augments, descs, champs: pChamps, traits: pTraits, comp: { units: ['安妮', '露璐'] } });
  assert.equal(withComp[0].name, '法師之冠');
  assert.ok(withComp.find((x) => x.name === '射手之冠').reasons.some((r) => r.includes('沒有')));
});

test('過渡方案：省錢方案賣掉的棋子不多於穩血方案，且每站有買賣清單', async () => {
  const { transitions } = await import('../../app/features.js');
  const champs = {}; const traits = { A: { levels: [{ count: 2, style: 1 }, { count: 4, style: 3 }] }, B: { levels: [{ count: 2, style: 1 }, { count: 4, style: 3 }] }, C: { levels: [{ count: 2, style: 1 }] } };
  ['a1', 'a2', 'a3', 'a4'].forEach((n, i) => { champs[n] = { cost: 1 + (i % 3), traits: ['A'] }; });
  ['b1', 'b2', 'b3', 'b4'].forEach((n, i) => { champs[n] = { cost: 1 + (i % 4), traits: ['B'] }; });
  ['c1', 'c2'].forEach((n) => { champs[n] = { cost: 1, traits: ['C'] }; });
  const final = ['a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'b3', 'b4'];
  const strength = { c1: 0.9, c2: 0.9 };
  const sells = (st) => st.reduce((n, x) => n + x.sell.length, 0);
  const econ = transitions(final, { champs, traits, strength, style: 'econ' });
  const strong = transitions(final, { champs, traits, strength, style: 'strong' });
  assert.ok(sells(econ) <= sells(strong));
  assert.ok(econ.every((x) => Array.isArray(x.buy) && Array.isArray(x.sell)));
  assert.deepEqual(econ[0].sell, []);
});
