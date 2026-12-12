import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitItems, parseCarryItems, parsePatch, parseSet } from '../lib/markdown.mjs';
import { buildComps, buildAugments, buildItems, buildChampionBuilds, decideUpdate } from '../fetch-data.mjs';

const fx = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');

test('拆中文裝備清單', () => {
  assert.deepEqual(splitItems('鬼索的狂暴之刃、海妖之怒和無盡之刃'), ['鬼索的狂暴之刃', '海妖之怒', '無盡之刃']);
  assert.deepEqual(splitItems('寶石手套和藍霸符'), ['寶石手套', '藍霸符']);
  assert.deepEqual(splitItems('無盡之刃'), ['無盡之刃']);
});

test('拆英文裝備清單', () => {
  assert.deepEqual(splitItems('Infinity Edge, Last Whisper, and Deathblade'), ['Infinity Edge', 'Last Whisper', 'Deathblade']);
  assert.deepEqual(splitItems('Jeweled Gauntlet and Blue Buff'), ['Jeweled Gauntlet', 'Blue Buff']);
});

test('主力道具欄位', () => {
  const r = parseCarryItems('汎: 鬼索的狂暴之刃、海妖之怒和無盡之刃; 札克: 石像鬼磐核、振奮盔甲和好戰者鎧甲');
  assert.equal(r.length, 2);
  assert.equal(r[1].unit, '札克');
  assert.equal(r[1].items.length, 3);
});

test('版本號與賽季', () => {
  assert.equal(parsePatch(fx('comps.md')), '19.1b');
  assert.equal(parsePatch(fx('comps.en.md')), '19.1c');
  assert.equal(parsePatch(fx('augments.md')), '19.1c');
  assert.equal(parseSet(fx('comps.md')), 19);
  assert.equal(parseSet(fx('comps.en.md')), 19);
});

test('陣容（繁中）', () => {
  const c = buildComps(fx('comps.md'));
  assert.equal(c.length, 3);
  assert.equal(c[0].name, '炫技射手 汎');
  assert.equal(c[0].tier, 'S');
  assert.equal(c[0].games, 59900);
  assert.equal(c[0].top4, 59.95);
  assert.equal(c[0].units.length, 9);
  assert.deepEqual(c[0].carries[0].items, ['鬼索的狂暴之刃', '海妖之怒', '無盡之刃']);
});

test('陣容（英文備援）', () => {
  const c = buildComps(fx('comps.en.md'));
  assert.equal(c[0].carries[1].unit, 'Annie');
  assert.deepEqual(c[0].carries[1].items, ['Jeweled Gauntlet', 'Blue Buff']);
});

test('海克斯評級', () => {
  const a = buildAugments(fx('augments.md'));
  assert.equal(a.length, 5);
  assert.deepEqual(a[0], { name: "Pandora's Items II+", rarity: '金色', tier: 'OP' });
  assert.equal(a[2].rarity, '稜彩');
  assert.equal(a[3].tier, 'S');
  assert.equal(a[4].tier, 'A');
});

test('裝備統計', () => {
  const i = buildItems(fx('items.md'));
  assert.equal(i.length, 3);
  assert.equal(i[0].avgPlace, 3.59);
  assert.deepEqual(i[0].holders, ["K'Sante", 'Swain', 'Olaf']);
  assert.equal(i[2].section, 'Other items');
});

test('英雄出裝彙整', () => {
  const b = buildChampionBuilds(buildComps(fx('comps.md')));
  const yorick = b.find((x) => x.unit === '約瑞科');
  assert.equal(yorick.builds.length, 1);
  const mel = b.find((x) => x.unit === '梅爾');
  assert.ok(mel);
  assert.equal(b[0].unit, '汎');
});

test('更新判斷：版本變更與三天排程', () => {
  const now = Date.parse('2026-12-12T00:00:00Z');
  const meta = { patch: '19.1b', riotVersion: '16.24.1', updatedAt: '2026-12-11T00:00:00Z' };
  assert.equal(decideUpdate(null, {}, now).needs, true);
  assert.equal(decideUpdate(meta, { patch: '19.1c' }, now).needs, true);
  assert.equal(decideUpdate(meta, { patch: '19.1b', riotVersion: '16.25.1' }, now).needs, true);
  assert.equal(decideUpdate(meta, { patch: '19.1b', riotVersion: '16.24.1' }, now).needs, false);
  const old = { ...meta, updatedAt: '2026-12-09T00:00:00Z' };
  assert.equal(decideUpdate(old, { patch: '19.1b' }, now).needs, true);
});

test('英雄圖示挑選最吻合的賽季', async () => {
  const { pickChampionIcons } = await import('../fetch-data.mjs');
  const sets = [
    [{ name: '艾希', squareIcon: 'ASSETS/A_new.tex' }],
    [{ name: '艾希', squareIcon: 'ASSETS/A_old.tex' }, { name: '安妮', squareIcon: 'ASSETS/B.tex' }],
  ];
  const r = pickChampionIcons(sets, ['艾希', '安妮']);
  assert.match(r['艾希'], /a_old\.png$/);
  assert.ok(r['安妮']);
});

test('OP.GG 網頁內嵌資料：圖片、費用、說明、合成', async () => {
  const { extractAssets } = await import('../lib/opgg-html.mjs');
  const { buildAssets } = await import('../fetch-data.mjs');
  const a = extractAssets(fx('page.html'));
  assert.equal(a.champions['艾希'].image, 'https://c-tft-api.op.gg/img/set/19/tft-champion/tiles/ashe.jpg');
  assert.equal(a.champions['艾希'].cost, 2);
  assert.equal(a.items['無盡之刃'].desc, '獲得精準。\n\n精準：技能傷害可以暴擊。');
  assert.deepEqual(a.items['無盡之刃'].from, ['DA_BFSword', 'DA_SparringGloves']);
  assert.equal(a.augments['潘朵拉的道具'].rarity, 'silver');
  const { icons, details } = buildAssets(a, { 舊裝備: 'x' }, { 艾希: 'cdragon' });
  assert.match(icons.champions['艾希'], /op\.gg/);
  assert.equal(icons.items['舊裝備'], 'x');
  assert.deepEqual(details.items['無盡之刃'].from, ['暴風大劍', 'DA_SparringGloves']);
  assert.equal(details.champions['艾希'].cost, 2);
  assert.ok(details.augments['潘朵拉的道具'].desc);
});

test('tables：羈絆、解鎖、合成（含格式不同的欄位）', async () => {
  const { enrichFromTables } = await import('../fetch-data.mjs');
  const icons = { champions: {}, items: {} };
  const details = { champions: {}, items: {}, augments: {}, traits: {} };
  enrichFromTables({
    traits: [
      { name: '海灘流行樂', levels: [{ count: 3, style: 2 }, { count: 5, style: 3 }] },
      { name: '獨行', levels: { a: { count: 1, style: 4 } } },
      { name: '壞資料', levels: 'x' },
      { name: '海灘流行樂', levels: [] },
    ],
    champions: [{ name: '艾希', cost: 2, imageUrl: 'u', unlock: ['裝備2件道具'], traits: [{ trait: 0 }, { trait: 1 }, { trait: 9 }] }],
    items: [{ name: '無盡之刃', componentItems: [{ name: '暴風之劍', imageUrl: 'a' }, { name: '格鬥手套', imageUrl: 'b' }] }],
  }, icons, details);
  assert.deepEqual(details.champions['艾希'].traits, ['海灘流行樂', '獨行']);
  assert.deepEqual(details.champions['艾希'].unlock, ['裝備2件道具']);
  assert.equal(details.traits['獨行'].levels[0].count, 1);
  assert.equal(details.traits['海灘流行樂'].levels.length, 2); // 重複出現的空資料不會蓋掉
  assert.deepEqual(details.traits['壞資料'].levels, []);
  assert.deepEqual(details.items['無盡之刃'].from, ['暴風之劍', '格鬥手套']);
  assert.equal(icons.items['暴風之劍'], 'a');
});

test('fillFromCdragon 補上沒有羈絆的英雄', async () => {
  const { fillFromCdragon } = await import('../fetch-data.mjs');
  const details = { champions: { a: { cost: 1, traits: ['X'] }, baron: { cost: 7 }, old: { cost: 1 } }, traits: { X: { levels: [] }, Y: { levels: [] } } };
  const full = [{ champions: [{ name: 'a', traits: ['X'] }, { name: 'baron', cost: 7, traits: ['X', 'Y'] }, { name: 'old', traits: ['舊賽季羈絆'] }] }];
  fillFromCdragon(full, details);
  assert.deepEqual(details.champions.baron.traits, ['X', 'Y']);
  assert.equal(details.champions.old.traits, undefined); // 別的賽季羈絆不混進來
  assert.equal(details.traits['舊賽季羈絆'], undefined);
});

test('英雄頁英雄清單：補上 7 費英雄的羈絆', async () => {
  const { extractChampionList } = await import('../lib/opgg-html.mjs');
  const { fillFromChampList } = await import('../fetch-data.mjs');
  const payload = JSON.stringify({ champions: [
    { key: 'DA_Rakan19', name: '銳空', cost: 7, traits: [{ key: 'DA_Rakan19_UniqueTrait', name: '男團' }, { key: 'DA_Choreographer19', name: '編舞者' }] },
    { key: 'DA_Ashe19', name: '艾希', cost: 2, traits: [{ key: 'x', name: '海灘流行樂' }] },
  ] }).replace(/"/g, '\\"');
  const html = `<script>self.__next_f.push([1,"${payload}"])</script>`;
  const list = extractChampionList(html);
  assert.equal(list.length, 2);
  assert.equal(list[0].traits[0].unique, true);
  const details = { champions: { 銳空: { cost: 7 }, 艾希: { cost: 2, traits: ['海灘流行樂'] } }, traits: { 編舞者: { levels: [{ count: 2, style: 1 }] } } };
  fillFromChampList(list, details);
  assert.deepEqual(details.champions.銳空.traits, ['男團', '編舞者']);
  assert.deepEqual(details.traits.男團.levels, []);
  assert.equal(details.traits.編舞者.levels.length, 1);
});

test('陣容頁 payload：OP 評級、完整出裝；詳細頁站位；菁英推薦去重', async () => {
  const H = await import('../lib/opgg-html.mjs');
  const { dedupeElite } = await import('../fetch-data.mjs');
  const wrap = (o) => `<script>self.__next_f.push([1,"${JSON.stringify(o).replace(/"/g, '\\"')}"])</script>`;
  const tables = { champions: [{ name: '艾希' }, { name: '安妮' }], items: [{ name: '無盡之刃' }, { name: '皇冠守衛' }], traits: [] };
  const list = wrap({ tables, value: { comps: [{ id: 'abc', name: '重裝戰士 艾希', integratedTier: { tier: 'A', rank: 4 }, stats: { score: 3.87, top2Rate: 0.2773 }, level: 8, isReroll: true, units: [{ champion: 0, items: [0], star: 3, role: 'carry', isCore: true }, { champion: 1, items: [1], star: 2, role: 'tank' }] }] } });
  const exAll = H.compExtras(H.extractPayload(list, (v) => Array.isArray(v.comps)));
  const ex = H.matchExtra({ name: '重裝戰士 艾希 (重裝戰士徽章)', units: ['艾希', '安妮'] }, exAll);
  assert.equal(ex.opTier, 'A');
  assert.equal(ex.top2, 27.7);
  assert.deepEqual(ex.units[1], { name: '安妮', star: 2, role: 'tank', core: false, items: ['皇冠守衛'] });
  const cell = (champion, x, y) => ({ champion, items: [], cell: { x, y } });
  const detail = wrap({ tables, value: { comp: { level: 2, units: [{ champion: 0 }, { champion: 1 }] }, buildUp: [
    { level: 2, play: 10, units: [cell(0, 1, 1), cell(1, 4, 4)] },
    { level: 2, play: 99, units: [cell(0, 2, 2)] },
  ] } });
  const b = H.extractBoard(detail);
  assert.deepEqual(b.units, [{ name: '艾希', x: 1, y: 1 }, { name: '安妮', x: 4, y: 4 }]);
  const comps = [{ name: '重裝戰士 艾希', carries: [{ unit: '艾希', items: ['無盡之刃', '最後耳語', '死神之刃'] }] }];
  const elite = dedupeElite([
    { id: 1, title: '艾希主C', carry: { name: '艾希' }, coreItems: ['無盡之刃', '死神之刃'] },
    { id: 2, title: '汎', carry: { name: '汎' }, coreItems: [] },
    { id: 2, title: '汎', carry: { name: '汎' }, coreItems: [] },
  ], comps);
  assert.deepEqual(elite.map((e) => e.id), [2]);
  assert.equal(comps[0].elite.title, '艾希主C');
});
