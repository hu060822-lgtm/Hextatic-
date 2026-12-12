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
