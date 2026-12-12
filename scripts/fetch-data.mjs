#!/usr/bin/env node
// 從 OP.GG 的 .md 資料頁抓取聯盟戰棋資料，寫進 app/data/
//
// 用法：
//   node scripts/fetch-data.mjs            抓取並寫入資料
//   node scripts/fetch-data.mjs --check    只檢查是否需要更新（版本變了或距上次更新 >= 3 天）
//   node scripts/fetch-data.mjs --dry      抓取並驗證，但不寫檔
//
// 在 GitHub Actions 中會把 `needs_update`、`reason`、`patch` 寫到 $GITHUB_OUTPUT。

import { readFile, writeFile, mkdir, appendFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  parseTables, parseTitle, parsePatch, parseSet, num, columnIndex,
  parseCarryItems, splitList,
} from './lib/markdown.mjs';
import { extractAssets, mergeAssets, extractTables, cleanDescription, extractChampionList, extractPayload, compExtras, matchExtra, extractBoard, extractElite } from './lib/opgg-html.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'app', 'data');
const REFRESH_DAYS = Number(process.env.REFRESH_DAYS || 3);
const LOCALE = process.env.OPGG_LOCALE || 'zh-tw';
const UA = 'Hextatic-TFT-Helper/1.0 (open-source TFT guide widget)';

const PAGES = {
  comps: 'tft/meta-trends/comps.md',
  augments: 'tft/meta-trends/augments.md',
  items: 'tft/meta-trends/item.md',
};

// 只用來補圖片、羈絆的額外 HTML 頁面（有就用，404 就略過）
const EXTRA_PAGES = ['tft/meta-trends/champion', 'tft/game-guide/champions'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchText(url, { retries = 3, accept = 'text/markdown, text/plain, */*' } = {}) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      // 30 秒沒回應就重試，避免網站卡住時整個排程一直掛著
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      lastErr = e;
      await sleep(1500 * (i + 1));
    }
  }
  throw new Error(`抓取失敗 ${url}: ${lastErr?.message}`);
}

/** 先抓繁中版，失敗或內容不像表格就退回英文版 */
async function fetchOpgg(page) {
  const urls = [`https://op.gg/${LOCALE}/${page}`, `https://op.gg/${page}`];
  let lastErr;
  for (const url of urls) {
    try {
      const md = await fetchText(url);
      if (!md.includes('|')) throw new Error('內容沒有表格');
      return { url, md };
    } catch (e) {
      lastErr = e;
      console.warn(`⚠ ${e.message}`);
    }
    await sleep(800);
  }
  throw lastErr;
}

// ---------- 解析 ----------

export function buildComps(md) {
  const table = parseTables(md).find((t) => t.rows.length && t.headers.length >= 8);
  if (!table) throw new Error('找不到陣容表格');
  const h = table.headers;
  const ci = {
    rank: columnIndex(h, ['排名', 'rank'], 0),
    name: columnIndex(h, ['陣容', 'comp'], 1),
    tier: columnIndex(h, ['評級', 'tier'], 2),
    avg: columnIndex(h, ['平均', 'avg'], 3),
    top4: columnIndex(h, ['前四', 'top 4', 'top4'], 4),
    win: columnIndex(h, ['勝率', 'win'], 5),
    pick: columnIndex(h, ['選擇', 'pick'], 6),
    games: columnIndex(h, ['場', 'games'], 7),
    units: columnIndex(h, ['單位', 'units'], 8),
    items: columnIndex(h, ['道具', 'items'], 9),
  };
  return table.rows
    .filter((r) => r.length >= 9)
    .map((r) => ({
      rank: num(r[ci.rank]),
      name: r[ci.name],
      tier: (r[ci.tier] || '').toUpperCase(),
      avgPlace: num(r[ci.avg]),
      top4: num(r[ci.top4]),
      winRate: num(r[ci.win]),
      pickRate: num(r[ci.pick]),
      games: num(r[ci.games]),
      units: splitList(r[ci.units]),
      carries: parseCarryItems(r[ci.items]),
    }));
}

const TIER_ORDER = ['OP', 'S', 'A', 'B', 'C', 'D'];

export function buildAugments(md) {
  const out = [];
  for (const t of parseTables(md)) {
    const headingTier = TIER_ORDER.find((x) => new RegExp(`(^|[^A-Z])${x}(?![A-Z])`).test(t.heading.toUpperCase()));
    const tierIdx = columnIndex(t.headers, ['評級', 'tier'], -1);
    if (!headingTier && tierIdx === -1) continue;
    const nameIdx = columnIndex(t.headers, ['海克斯', '強化', 'augment', '名稱'], 0);
    const rarIdx = columnIndex(t.headers, ['稀有', 'rarity'], 1);
    for (const r of t.rows) {
      if (!r[nameIdx]) continue;
      const tier = tierIdx !== -1 ? (r[tierIdx] || '').toUpperCase() : headingTier;
      out.push({ name: r[nameIdx], rarity: normalizeRarity(r[rarIdx]), tier });
    }
  }
  if (!out.length) throw new Error('找不到海克斯表格');
  return out;
}

export function normalizeRarity(s = '') {
  const v = s.toLowerCase();
  if (/prismatic|稜彩|稜鏡|彩色|三/.test(v)) return '稜彩';
  if (/gold|金/.test(v)) return '金色';
  if (/silver|銀/.test(v)) return '銀色';
  return s || '';
}

export function buildItems(md) {
  const out = [];
  for (const t of parseTables(md)) {
    const h = t.headers;
    if (h.length < 6) continue;
    const ci = {
      rank: columnIndex(h, ['排名', 'rank'], 0),
      name: columnIndex(h, ['道具', '裝備', 'item'], 1),
      type: columnIndex(h, ['類型', '種類', 'type'], 2),
      avg: columnIndex(h, ['平均', 'avg'], 3),
      top4: columnIndex(h, ['前四', 'top 4', 'top4'], 4),
      win: columnIndex(h, ['勝率', 'win'], 5),
      games: columnIndex(h, ['場', 'games'], 6),
      holders: columnIndex(h, ['持有', '使用', '常見', 'holder'], 7),
    };
    for (const r of t.rows) {
      if (!r[ci.name]) continue;
      out.push({
        rank: num(r[ci.rank]),
        name: r[ci.name],
        type: r[ci.type] || '',
        section: t.heading,
        avgPlace: num(r[ci.avg]),
        top4: num(r[ci.top4]),
        winRate: num(r[ci.win]),
        games: num(r[ci.games]),
        holders: splitList(r[ci.holders]),
      });
    }
  }
  if (!out.length) throw new Error('找不到裝備表格');
  return out;
}

/** 從陣容資料整理出「英雄 → 最常見的裝備組合」 */
export function buildChampionBuilds(comps) {
  const map = new Map();
  for (const c of comps) {
    for (const { unit, items } of c.carries) {
      if (!items.length) continue;
      const key = items.join(' / ');
      const entry = map.get(unit) || { unit, builds: new Map() };
      const b = entry.builds.get(key) || { items, comps: [], games: 0, bestAvg: Infinity };
      b.comps.push(c.name);
      b.games += c.games || 0;
      b.bestAvg = Math.min(b.bestAvg, c.avgPlace ?? Infinity);
      entry.builds.set(key, b);
      map.set(unit, entry);
    }
  }
  return [...map.values()]
    .map((e) => ({
      unit: e.unit,
      builds: [...e.builds.values()]
        .sort((a, b) => a.bestAvg - b.bestAvg || b.games - a.games)
        .map((b) => ({ ...b, bestAvg: Number.isFinite(b.bestAvg) ? b.bestAvg : null })),
    }))
    .sort((a, b) => (a.builds[0].bestAvg ?? 9) - (b.builds[0].bestAvg ?? 9));
}

// ---------- OP.GG 圖片與說明（從網頁內嵌資料取得，取不到就略過） ----------

async function fetchOpggAssets() {
  const list = [];
  let compsPayload = null; // 陣容頁內嵌的完整陣容資料（OP 評級、每位英雄的出裝與星級）
  let assetsChampList = null; // 英雄頁的英雄清單（含羈絆名稱）
  const tablesList = []; // 每一頁的 tables 各自獨立（羈絆編號只在同一頁內有效）
  for (const page of [...Object.values(PAGES), ...EXTRA_PAGES]) {
    const url = `https://op.gg/${LOCALE}/${page.replace(/\.md$/, '')}`;
    try {
      const html = await fetchText(url, { retries: 2, accept: 'text/html,application/xhtml+xml' });
      if (page === PAGES.comps) compsPayload = extractPayload(html, (v) => Array.isArray(v.comps));
      list.push(extractAssets(html));
      const t = extractTables(html);
      const champList = extractChampionList(html);
      if (champList.length > (assetsChampList?.length || 0)) assetsChampList = champList;
      if (t?.champions?.length) {
        tablesList.push(t);
        console.log(`${page}：tables 英雄 ${t.champions.length}、羈絆 ${t.traits?.length || 0}、裝備 ${t.items?.length || 0}`);
      }
    } catch (e) {
      console.warn(`⚠ 無法取得 OP.GG 圖片資料：${e.message}`);
    }
    await sleep(800);
  }
  const assets = mergeAssets(...list);
  assets.tables = tablesList;
  assets.champList = assetsChampList || [];
  assets.compsPayload = compsPayload;
  if (assetsChampList) console.log(`英雄頁：${assetsChampList.length} 位英雄`);
  return assets;
}

/** 從 tables 補上英雄羈絆、解鎖條件、羈絆門檻、裝備合成 */
export function enrichFromTables(tables, icons, details) {
  if (!tables) return;
  const traits = Array.isArray(tables.traits) ? tables.traits : [];
  for (const t of traits) {
    if (!t?.name) continue;
    const levels = (Array.isArray(t.levels) ? t.levels : Object.values(t.levels || {}))
      .filter((l) => l && Number.isFinite(l.count) && l.count > 0)
      .map((l) => ({ count: l.count, style: Number(l.style) || 0 }));
    const prev = details.traits[t.name];
    // 同一個羈絆可能出現不只一次，保留有門檻資料的那筆
    details.traits[t.name] = {
      levels: levels.length ? levels : prev?.levels || [],
      desc: prev?.desc || cleanDescription(t.description),
      image: prev?.image || t.imageUrl || null,
    };
  }
  for (const c of tables.champions || []) {
    if (!c?.name) continue;
    const d = details.champions[c.name] || {};
    if (Number.isFinite(c.cost)) d.cost = c.cost;
    const names = (Array.isArray(c.traits) ? c.traits : []).map((x) => traits[x?.trait]?.name).filter(Boolean);
    if (names.length) d.traits = names;
    if (Array.isArray(c.unlock) && c.unlock.length) d.unlock = c.unlock.map(cleanDescription);
    details.champions[c.name] = d;
    if (c.imageUrl && !icons.champions[c.name]) icons.champions[c.name] = c.imageUrl;
  }
  for (const it of tables.items || []) {
    if (!it?.name) continue;
    const parts = (Array.isArray(it.componentItems) ? it.componentItems : []).filter((x) => x?.name);
    if (parts.length === 2) {
      details.items[it.name] = { ...details.items[it.name], from: parts.map((x) => x.name) };
      for (const p of parts) if (p.imageUrl) icons.items[p.name] = p.imageUrl;
    }
    if (it.description && !details.items[it.name]?.desc) details.items[it.name] = { ...details.items[it.name], desc: cleanDescription(it.description) };
    if (it.imageUrl) icons.items[it.name] = it.imageUrl;
  }
}

/** 整理成介面用的 icons.json（名稱 → 圖片）與 details.json（費用、說明、合成） */
export function buildAssets(opgg, cdragonItems, cdragonChamps) {
  const icons = { champions: {}, items: {} };
  const details = { champions: {}, items: {}, augments: {}, traits: {} };
  for (const [n, url] of Object.entries(cdragonChamps || {})) icons.champions[n] = url;
  for (const [n, url] of Object.entries(cdragonItems || {})) icons.items[n] = url;
  const keyToName = {};
  for (const [n, v] of Object.entries(opgg.items)) if (v.key) keyToName[v.key] = n;
  for (const [n, v] of Object.entries(opgg.champions)) {
    icons.champions[n] = v.image; // OP.GG 優先
    if (v.cost) details.champions[n] = { cost: v.cost };
  }
  for (const [n, v] of Object.entries(opgg.items)) {
    icons.items[n] = v.image;
    const d = {};
    if (v.desc) d.desc = v.desc;
    if (v.from) d.from = v.from.map((k) => keyToName[k] || k);
    if (Object.keys(d).length) details.items[n] = d;
  }
  for (const [n, v] of Object.entries(opgg.augments)) {
    icons.items[n] = v.image;
    if (v.desc) details.augments[n] = { desc: v.desc };
  }
  return { icons, details };
}

// ---------- 圖示備援（Community Dragon，取不到就略過） ----------

function cdragonAsset(p) {
  if (!p) return null;
  return 'https://raw.communitydragon.org/latest/game/' + p.toLowerCase().replace(/\.(tex|dds)$/, '.png');
}

async function fetchIcons() {
  try {
    const lang = LOCALE.replace('-', '_').toLowerCase();
    const res = await fetch(`https://raw.communitydragon.org/latest/cdragon/tft/${lang}.json`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const items = {};
    // 依版本由新到舊排列每個賽季的英雄，之後挑出與目前陣容最吻合的賽季
    const sets = Object.entries(json.sets || {})
      .map(([k, v]) => [Number(k) || 0, (v.champions || []).filter((c) => c.name && (c.squareIcon || c.icon)), v.traits || []])
      .sort((a, b) => b[0] - a[0]);
    const full = sets.map(([, champions, traits]) => ({ champions, traits }));
    for (const it of json.items || []) {
      if (it.name && it.icon && !items[it.name]) items[it.name] = cdragonAsset(it.icon);
    }
    return { sets: full.map((x) => x.champions), full, items };
  } catch (e) {
    console.warn(`⚠ 無法取得 Community Dragon 圖示：${e.message}`);
    return { sets: [], full: [], items: {} };
  }
}

/**
 * 用 OP.GG 英雄頁的英雄清單補上羈絆（tables 裡沒有的英雄，例如 7 費英雄）。
 * 專屬羈絆（UniqueTrait）不在羈絆清單時新增為「上場就啟動」的羈絆。
 */
export function fillFromChampList(list, details, icons = null) {
  const filled = [];
  const added = [];
  for (const c of list || []) {
    if (!details.champions[c.name] && c.cost > 0) { // 其他地方都沒出現的英雄
      details.champions[c.name] = { cost: c.cost };
      if (icons && c.image && !icons.champions[c.name]) icons.champions[c.name] = c.image;
      added.push(c.name);
    }
    const d = details.champions[c.name];
    if (!d || d.traits?.length) continue;
    const names = c.traits.map((t) => t.name);
    for (const t of c.traits) {
      if (!details.traits[t.name]) details.traits[t.name] = { levels: [], desc: '', image: t.image || null };
    }
    d.traits = names;
    if (!d.cost && c.cost) d.cost = c.cost;
    if (!d.unlock && c.unlock) d.unlock = c.unlock.map(cleanDescription);
    filled.push(`${c.name}（${names.join('/')}）`);
  }
  if (added.length) console.log(`從 OP.GG 英雄頁新增英雄：${added.join('、')}`);
  if (filled.length) console.log(`從 OP.GG 英雄頁補上羈絆：${filled.join('、')}`);
}

/**
 * OP.GG 沒給羈絆的英雄（通常是沒上榜的英雄），用 Community Dragon 同賽季資料補上羈絆與費用。
 * 只接受 OP.GG 本賽季羈絆清單裡有的羈絆。
 */
export function fillFromCdragon(full, details) {
  if (!full?.length) return;
  const known = new Set(Object.keys(details.champions));
  const set = [...full].sort((a, b) => b.champions.filter((c) => known.has(c.name)).length - a.champions.filter((c) => known.has(c.name)).length)[0];
  if (!set) return;
  const byName = new Map(set.champions.map((c) => [c.name, c]));
  const filled = [];
  const skipped = [];
  for (const [name, d] of Object.entries(details.champions)) {
    if (d.traits?.length) continue;
    const c = byName.get(name);
    const traits = (c?.traits || []).filter(Boolean);
    if (!traits.length) continue;
    // 只接受 OP.GG 本賽季羈絆清單裡有的羈絆，避免把別的賽季（同名英雄）的羈絆混進來
    if (!traits.every((t) => details.traits[t])) {
      skipped.push(`${name}（${traits.join('/')}）`);
      continue;
    }
    d.traits = traits;
    if (!d.cost && Number.isFinite(c.cost)) d.cost = c.cost;
    filled.push(name);
  }
  if (filled.length) console.log(`從 Community Dragon 補上羈絆：${filled.join('、')}`);
  if (skipped.length) console.log(`Community Dragon 的羈絆不在本賽季清單，略過：${skipped.join('、')}`);
}

/** 先用與陣容棋子重疊最多的賽季，再用其他賽季補缺 */
export function pickChampionIcons(sets, unitNames) {
  const want = new Set(unitNames);
  const ranked = [...sets].sort((a, b) => b.filter((c) => want.has(c.name)).length - a.filter((c) => want.has(c.name)).length);
  const champions = {};
  for (const champs of ranked) {
    for (const c of champs) {
      if (!champions[c.name]) champions[c.name] = cdragonAsset(c.squareIcon || c.icon);
    }
  }
  return champions;
}

async function fetchRiotVersion() {
  try {
    const res = await fetch('https://ddragon.leagueoflegends.com/api/versions.json', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) });
    const list = await res.json();
    return list[0] || null;
  } catch {
    return null;
  }
}

// ---------- 主流程 ----------

async function readMeta() {
  try {
    return JSON.parse(await readFile(path.join(DATA_DIR, 'meta.json'), 'utf8'));
  } catch {
    return null;
  }
}

async function setOutput(obj) {
  if (!process.env.GITHUB_OUTPUT) return;
  const lines = Object.entries(obj).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
  await appendFile(process.env.GITHUB_OUTPUT, lines);
}

/** 判斷是否要更新：版本改變，或距離上次更新已滿 REFRESH_DAYS 天 */
export function decideUpdate(meta, { patch, riotVersion }, now = Date.now()) {
  if (!meta?.updatedAt) return { needs: true, reason: '尚無資料' };
  if (patch && meta.patch !== patch) return { needs: true, reason: `OP.GG 版本 ${meta.patch} → ${patch}` };
  if (riotVersion && meta.riotVersion && meta.riotVersion !== riotVersion) {
    return { needs: true, reason: `Riot 版本 ${meta.riotVersion} → ${riotVersion}` };
  }
  const ageH = (now - Date.parse(meta.updatedAt)) / 36e5;
  // 預留 1 小時緩衝，避免排程時間微小誤差讓更新延後一整輪
  if (ageH >= REFRESH_DAYS * 24 - 1) return { needs: true, reason: `距上次更新已 ${(ageH / 24).toFixed(1)} 天` };
  return { needs: false, reason: `版本未變（${meta.patch}），距上次更新 ${(ageH / 24).toFixed(1)} 天` };
}

async function check() {
  const meta = await readMeta();
  const [{ md }, riotVersion] = await Promise.all([fetchOpgg(PAGES.comps), fetchRiotVersion()]);
  const patch = parsePatch(md);
  const d = decideUpdate(meta, { patch, riotVersion });
  console.log(`${d.needs ? '🔄 需要更新' : '✅ 不需更新'}：${d.reason}`);
  await setOutput({ needs_update: d.needs, reason: d.reason, patch: patch || '' });
}

/** 每個陣容的詳細頁抓推薦站位（一頁一頁慢慢抓，失敗就略過） */
async function fetchBoards(ids) {
  const out = {};
  let ok = 0;
  for (const [name, id] of ids) {
    try {
      const html = await fetchText(`https://op.gg/${LOCALE}/tft/meta-trends/comps/${id}`, { retries: 2, accept: 'text/html,application/xhtml+xml' });
      const b = extractBoard(html);
      if (b) { out[name] = b; ok++; }
    } catch (e) {
      console.warn(`⚠ 站位抓取失敗 ${name}：${e.message}`);
    }
    await sleep(1000);
  }
  console.log(`推薦站位：${ok}/${ids.length} 個陣容`);
  return out;
}

/** 菁英推薦：濾掉跟 OP.GG 統計陣容重複的（同一個主力、核心裝備重疊 2 件以上，或名稱相同） */
export function dedupeElite(elite, comps) {
  const seen = new Set();
  const out = [];
  for (const e of elite) {
    const key = `${e.title}|${e.carry?.name}`;
    if (seen.has(e.id) || seen.has(key)) continue;
    seen.add(e.id); seen.add(key);
    const dup = comps.find((c) => c.name.replace(/\s+/g, '') === e.title.replace(/\s+/g, '')
      || c.carries.some((x) => x.unit === e.carry?.name && x.items.filter((i) => e.coreItems.includes(i)).length >= 2));
    if (dup) { dup.elite = { tier: e.tier, title: e.title, opMark: e.opMark }; continue; }
    out.push(e);
  }
  return out;
}

async function fetchElite() {
  try {
    const html = await fetchText(`https://op.gg/${LOCALE}/tft/challenger-picks`, { retries: 2, accept: 'text/html,application/xhtml+xml' });
    const list = extractElite(html);
    console.log(`菁英推薦：${list.length} 個陣容`);
    return list;
  } catch (e) {
    console.warn(`⚠ 無法取得菁英推薦：${e.message}`);
    return [];
  }
}

async function run({ dry }) {
  const comps$ = fetchOpgg(PAGES.comps);
  const augments$ = comps$.then(() => sleep(800)).then(() => fetchOpgg(PAGES.augments));
  const items$ = augments$.then(() => sleep(800)).then(() => fetchOpgg(PAGES.items));
  const assets$ = items$.then(() => sleep(800)).then(fetchOpggAssets);
  const [compsPage, augPage, itemPage, opggAssets, rawIcons, riotVersion] = await Promise.all([
    comps$, augments$, items$, assets$, fetchIcons(), fetchRiotVersion(),
  ]);

  const comps = buildComps(compsPage.md);
  const augments = buildAugments(augPage.md);
  const items = buildItems(itemPage.md);
  const builds = buildChampionBuilds(comps);

  // 陣容補充資料：OP 綜合評級與分數、每位英雄的完整出裝與星級
  const extras = compExtras(opggAssets.compsPayload);
  let extraHit = 0;
  for (const c of comps) {
    const x = matchExtra(c, extras);
    if (!x) continue;
    extraHit++;
    Object.assign(c, { opTier: x.opTier, opRank: x.opRank, score: x.score, top2: x.top2, level: x.level, reroll: x.reroll, difficulty: x.difficulty, lineup: x.units, opggId: x.id });
  }
  console.log(`陣容補充資料：${extraHit}/${comps.length}`);
  // 推薦站位（各陣容詳細頁）
  const boards = await fetchBoards(comps.filter((c) => c.opggId).map((c) => [c.name, c.opggId]));
  for (const c of comps) if (boards[c.name]) c.board = boards[c.name];
  // 菁英推薦（濾掉和統計陣容重複的；重複的在統計陣容上標記）
  const elite = dedupeElite(await fetchElite(), comps);
  console.log(`菁英推薦（去重後）：${elite.length}、與統計陣容重疊 ${comps.filter((c) => c.elite).length}`);
  const allUnits = [...new Set(comps.flatMap((c) => c.units))];
  const { icons, details } = buildAssets(opggAssets, rawIcons.items, pickChampionIcons(rawIcons.sets, allUnits));
  // 有羈絆資料最多的頁面先處理，其他頁補上缺的英雄
  const tablesList = [...(opggAssets.tables || [])].sort((a, b) => (b.traits?.length || 0) - (a.traits?.length || 0));
  for (const t of tablesList) enrichFromTables(t, icons, details);
  fillFromChampList(opggAssets.champList, details, icons);
  fillFromCdragon(rawIcons.full, details);
  const noTraits = Object.entries(details.champions).filter(([, c]) => !c.traits?.length).map(([n]) => n);
  if (noTraits.length) {
    console.warn(`⚠ 沒有羈絆資料的英雄：${noTraits.join('、')}`);
    for (const t of tablesList) for (const c of t.champions || []) if (noTraits.includes(c.name)) console.log('  原始資料：', JSON.stringify({ ...c, imageUrl: undefined }).slice(0, 300));
  }
  // 只保留用得到的圖示，讓 icons.json 保持輕量
  const used = new Set([...items.map((i) => i.name), ...augments.map((a) => a.name), ...comps.flatMap((c) => c.carries.flatMap((x) => x.items))]);
  for (const k of Object.keys(details.items)) for (const c of details.items[k].from || []) used.add(c); // 合成用的散件
  icons.items = Object.fromEntries(Object.entries(icons.items).filter(([k]) => used.has(k)));
  icons.champions = Object.fromEntries(Object.entries(icons.champions).filter(([k]) => allUnits.includes(k) || details.champions[k] || builds.some((b) => b.unit === k)));
  const patch = parsePatch(compsPage.md) || parsePatch(itemPage.md) || parsePatch(augPage.md);

  if (comps.length < 3 || augments.length < 10 || items.length < 5) {
    throw new Error(`資料量異常（陣容 ${comps.length}、海克斯 ${augments.length}、裝備 ${items.length}），不覆蓋舊資料`);
  }

  const meta = {
    patch,
    set: parseSet(compsPage.md),
    riotVersion,
    updatedAt: new Date().toISOString(),
    title: parseTitle(compsPage.md),
    sources: { comps: compsPage.url, augments: augPage.url, items: itemPage.url },
    counts: { comps: comps.length, augments: augments.length, items: items.length, champions: builds.length },
  };

  console.log(`版本 ${patch}｜陣容 ${comps.length}｜海克斯 ${augments.length}｜裝備 ${items.length}｜英雄出裝 ${builds.length}`);
  console.log('前三陣容：', comps.slice(0, 3).map((c) => `${c.tier} ${c.name}`).join('、'));
  const count = (arr, f) => Object.entries(arr.reduce((m, x) => ((m[f(x)] = (m[f(x)] || 0) + 1), m), {})).map(([k, v]) => `${k}:${v}`).join(' ');
  console.log('海克斯評級：', count(augments, (a) => a.tier), '｜稀有度：', count(augments, (a) => a.rarity || '(空)'));
  const units = new Set(comps.flatMap((c) => c.units));
  const itemNames = new Set([...items.map((i) => i.name), ...comps.flatMap((c) => c.carries.flatMap((x) => x.items))]);
  const hit = (set, map) => `${[...set].filter((n) => map[n]).length}/${set.size}`;
  console.log(`羈絆 ${Object.keys(details.traits).length}（有門檻 ${Object.values(details.traits).filter((t) => t.levels.length).length}）、有羈絆資料的英雄 ${Object.values(details.champions).filter((c) => c.traits).length}、需解鎖英雄 ${Object.values(details.champions).filter((c) => c.unlock).length}、合成配方 ${Object.values(details.items).filter((i) => i.from).length}`);
  console.log(`OP.GG 圖片：英雄 ${Object.keys(opggAssets.champions).length}、裝備 ${Object.keys(opggAssets.items).length}、海克斯 ${Object.keys(opggAssets.augments).length}`);
  console.log(`圖示對應：英雄 ${hit(units, icons.champions)}、裝備 ${hit(itemNames, icons.items)}、海克斯 ${hit(new Set(augments.map((a) => a.name)), icons.items)}`);
  console.log('範例：', JSON.stringify({ comp: comps[0], augment: augments[0], item: items[0] }).slice(0, 900));
  if (dry) return;

  await mkdir(DATA_DIR, { recursive: true });
  const w = (name, data) => writeFile(path.join(DATA_DIR, name), JSON.stringify(data, null, 1) + '\n');
  await Promise.all([
    w('comps.json', comps),
    w('augments.json', augments),
    w('items.json', items),
    w('builds.json', builds),
    w('icons.json', icons),
    w('details.json', details),
    w('elite.json', elite),
  ]);
  await w('meta.json', meta); // 最後寫 meta，代表整組資料完成
  console.log('✅ 已寫入 app/data/');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = new Set(process.argv.slice(2));
  (args.has('--check') ? check() : run({ dry: args.has('--dry') })).catch((e) => {
    console.error('❌', e.message);
    process.exit(1);
  });
}
