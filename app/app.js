// Hextatic 聯盟戰棋攻略：網頁版、Chrome 擴充功能、桌面版共用同一份程式
import { recipesOf, componentsOf, craftableNow, recommendComps, heroIndex, activeTraits, unitStrength, generateComps, transitions, closestComp } from './features.js';

const REMOTE = 'https://raw.githubusercontent.com/hu060822-lgtm/Hextatic-/main/app/data/';
const isExtension = location.protocol === 'chrome-extension:' || location.protocol === 'moz-extension:';
const desktop = window.hextatic?.desktop ? window.hextatic : null;
if (isExtension) document.body.classList.add('popup');
if (desktop) document.body.classList.add('desktop');

// 擴充功能與桌面版優先讀 GitHub 上最新的資料（自動更新後不必重裝），讀不到就用內建資料
const BASES = isExtension || desktop ? [REMOTE, './data/'] : ['./data/', REMOTE];
const CACHE_KEY = 'hextatic-data';
const AUTO_RELOAD_MS = 60 * 60 * 1000; // 開著的時候每小時重新檢查一次
const FILES = ['meta', 'comps', 'builds', 'items', 'augments', 'icons'];
const OPTIONAL = ['details', 'elite']; // 舊資料沒有這個檔案時不影響使用
const TYPE_LABEL = { component: '散件', synergy: '羈絆道具' };

const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 略過 */ } },
};

const TABS = ['comps', 'lab', 'forge', 'heroes', 'items', 'augments'];
const savedTab = store.get('tab', null) ?? localStorage.getItem('tab');
const state = {
  tab: TABS.includes(savedTab) ? savedTab : savedTab === 'builds' ? 'heroes' : 'comps',
  q: '',
  filters: { comps: 'all', items: 'all', augments: 'all', rarity: 'all', heroes: 'all' },
  pinned: store.get('pinned', null), // 釘選的陣容名稱
  compact: store.get('compact', false), // 精簡模式
  forge: store.get('forge', []), // 散件反查：手上的散件
  hero: null, // 英雄頁：目前打開的英雄
  lab: store.get('lab', { size: 8, anchors: [], unlock: false }), // 實驗室設定
  labResults: null,
  open: new Set(), // 展開過渡陣容的卡片
  data: null,
};

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (v) => (v == null ? '–' : `${v}%`);
const fmt = (v) => (v == null ? '–' : Number(v).toLocaleString('zh-TW'));

async function loadFrom(base, bust) {
  const q = bust ? `?t=${Date.now()}` : '';
  const out = {};
  await Promise.all(FILES.map(async (f) => {
    const res = await fetch(`${base}${f}.json${q}`, { cache: bust ? 'no-store' : 'default' });
    if (!res.ok) throw new Error(`${f}.json HTTP ${res.status}`);
    out[f] = await res.json();
  }));
  await Promise.all(OPTIONAL.map(async (f) => {
    try {
      const res = await fetch(`${base}${f}.json${q}`, { cache: bust ? 'no-store' : 'default' });
      out[f] = res.ok ? await res.json() : {};
    } catch { out[f] = {}; }
  }));
  return out;
}

// 資料至少要有陣容、裝備、海克斯三個清單才拿來用（避免半套資料把畫面弄壞）
const valid = (d) => !!d && Array.isArray(d.comps) && d.comps.length > 0 && Array.isArray(d.items) && Array.isArray(d.augments) && Array.isArray(d.builds) && !!d.meta;

async function load(bust = false) {
  let lastErr;
  for (const base of BASES) {
    try {
      const data = await loadFrom(base, bust);
      if (!valid(data)) throw new Error(`${base} 的資料格式不完整`);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch { /* 空間不足就略過 */ }
      return data;
    } catch (e) {
      lastErr = e;
    }
  }
  // 離線時用上次成功讀到的資料
  const saved = store.get(CACHE_KEY, null);
  if (valid(saved)) return saved;
  throw lastErr;
}

// ---------- 小元件 ----------

function champIcon(name) { return state.data?.icons?.champions?.[name] || null; }
function champCost(name) { return state.data?.details?.champions?.[name]?.cost || 0; }
function champLock(name) {
  const u = state.data?.details?.champions?.[name]?.unlock;
  return u ? u.flatMap((x) => String(x).split(/\n+/)).map((t) => t.trim()).filter(Boolean) : null;
}
const hasTraitData = () => Object.keys(state.data?.details?.traits || {}).length > 0;

// 羈絆列：顯示這組英雄啟動的羈絆
function traitBar(units, { all = false } = {}) {
  if (!hasTraitData()) return '';
  const list = activeTraits(units, state.data.details.champions, state.data.details.traits).filter((t) => all || t.active);
  if (!list.length) return '';
  return `<div class="traits">${list.map((t) => {
    const img = state.data.details.traits[t.name]?.image;
    const lv = t.active ? t.active.count : (t.next?.count ?? '');
    return `<span class="trait s${t.style}${t.unique ? ' unique' : ''}" title="${esc(t.name)} ${t.count}${lv ? `/${lv}` : ''}${t.next ? `（再 ${t.next.count - t.count} 隻升級）` : ''}">${img ? `<img src="${esc(img)}" alt="">` : ''}${esc(t.name)}<b>${t.count}</b></span>`;
  }).join('')}</div>`;
}

function unlockNotes(units) {
  const locked = units.filter((u) => champLock(u));
  if (!locked.length) return '';
  return `<div class="unlocks">${locked.map((u) => `<div class="unlock-row"><span class="lock-tag">🔒 ${esc(u)}</span>${champLock(u).map(esc).join('；')}</div>`).join('')}</div>`;
}

// ---------- 背景計算（Web Worker，不支援時改在主執行緒算） ----------

let worker = null;
let jobId = 0;
const jobs = new Map();
try {
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const job = jobs.get(e.data.id);
    if (!job) return;
    jobs.delete(e.data.id);
    if (e.data.error) job.reject(new Error(e.data.error)); else job.resolve(e.data.result);
  };
  worker.onerror = () => { worker = null; for (const j of jobs.values()) j.reject(new Error('worker 失敗')); jobs.clear(); };
} catch { worker = null; }

function post(type, args) {
  return new Promise((resolve, reject) => {
    const id = ++jobId;
    jobs.set(id, { resolve, reject });
    worker.postMessage({ id, type, args });
  });
}

let workerReady = null; // 這份資料已送進 worker 的 Promise
async function compute(type, args) {
  const local = () => (type === 'lab' ? generateComps({ ...labCtx(), ...args }) : transitions(args.units, labCtx()));
  if (!worker) return local();
  try {
    workerReady ||= post('init', labCtx());
    await workerReady;
    return await post(type, args);
  } catch {
    worker = null; // 背景計算失敗就改用主執行緒
    return local();
  }
}

function labCtx() {
  const d = state.data.details;
  return { champs: d.champions, traits: d.traits, strength: (state._strength ||= unitStrength(state.data.comps)) };
}

// 計算量大的結果在同一份資料內重複使用（點按鈕重繪畫面時不必重算）
const memo = new Map();
const pending = new Set(); // 背景計算中的項目
let dataGen = 0; // 資料版本，重新載入後舊的計算結果不採用
function cached(key, fn) {
  if (!memo.has(key)) memo.set(key, fn());
  return memo.get(key);
}
const heroes = () => cached('heroes', () => heroIndex(state.data.comps, state.data.builds, state.data.details));

function unlockStepHtml(u) {
  const pct = Math.round(u.progress * 100);
  const board = u.text.filter((t) => !/解鎖等級/.test(t) && !u.manual.includes(t));
  const status = !board.length ? ''
    : pct >= 100 ? '<em class="ok">✓ 這站的陣容可以達成</em>'
      : `<em class="warn">陣容達成 ${pct}%，可用羈絆紋章補足</em>`;
  const parts = [u.level ? `等級 ${u.level}` : '', ...board.map(esc)].filter(Boolean).join('・');
  const extra = u.manual.length ? `<div class="unlock-manual">⚠ 另需手動達成：${u.manual.map(esc).join('；')}</div>` : '';
  return `<div class="unlock-step"><span class="lock-tag">🔓 解鎖 ${esc(u.unit)}</span>${parts} ${status}${extra}</div>`;
}

function evolutionHtml(units) {
  const key = `evo:${units.join('|')}`;
  if (!memo.has(key)) {
    if (!pending.has(key)) {
      pending.add(key);
      const gen = dataGen;
      compute('evo', { units }).then((r) => r, () => []).then((r) => {
        pending.delete(key);
        if (gen !== dataGen) return; // 資料已更新，丟掉舊結果
        memo.set(key, r);
        render();
      });
    }
    return '<div class="evo"><p class="hint calc">⟳ 計算過渡陣容與解鎖路線中…</p></div>';
  }
  const steps = memo.get(key);
  if (!steps.length) return '<div class="evo"><p class="hint">算不出過渡陣容，請重新整理再試一次。</p></div>';
  return `<div class="evo">${steps.map((st) => `
    <div class="evo-step${st.unlocks ? ' unlock' : ''}">
      <div class="evo-label"><b>${st.size}</b><span>${st.final ? '大成' : st.unlocks ? '解鎖站' : `人口${st.maxCost ? `・≤${st.maxCost} 費` : ''}`}</span></div>
      <div class="evo-body">
        ${st.unlocks ? st.unlocks.map(unlockStepHtml).join('') : ''}
        <div class="units small">${st.units.map((u) => unitHtml(u, false).replace('class="unit', `class="unit${st.keep.includes(u) ? '' : ' temp'}`)).join('')}</div>
        ${traitBar(st.units)}
      </div>
    </div>`).join('')}
    <p class="hint">暗色的是過渡用的棋子，之後會換掉；亮的會一路留到大成。🔓 解鎖站是為了開出大成需要的英雄，達成條件後再換成下一站。</p>
  </div>`;
}

// ---------- 實驗室：自創陣容 ----------

function labView() {
  if (!hasTraitData()) return empty('還沒有羈絆資料', '下次資料更新後就能使用陣容實驗室。');
  const d = state.data.details;
  const L = state.lab;
  const names = Object.keys(d.champions).filter((n) => d.champions[n].traits?.length)
    .sort((a, b) => (d.champions[a].cost || 0) - (d.champions[b].cost || 0) || a.localeCompare(b, 'zh-Hant'));
  const results = state.labResults;
  return `<section class="lab">
    <h3 class="sec-title">// 陣容實驗室：用排列組合找羈絆最完整的組合</h3>
    <div class="lab-row"><span class="lab-label">人口</span>${[7, 8, 9, 10].map((n) => `<button type="button" class="chip" data-lab-size="${n}" aria-pressed="${L.size === n}">${n}</button>`).join('')}</div>
    <div class="lab-row"><span class="lab-label">指定英雄</span>
      <div class="lab-anchors">${L.anchors.map((a) => `<button type="button" class="hand-chip" data-lab-remove="${esc(a)}" title="移除">${esc(a)}<span>×</span></button>`).join('') || '<span class="hint" style="margin:0">（可不選，最多 3 位）</span>'}</div>
    </div>
    <div class="lab-picker">${names.map((n) => `<button type="button" class="pick${L.anchors.includes(n) ? ' on' : ''}" data-lab-add="${esc(n)}">${unitHtml(n)}</button>`).join('')}</div>
    <div class="lab-row">
      <label class="lab-check"><input type="checkbox" data-lab-unlock ${L.unlock ? 'checked' : ''}> 可以用需解鎖的英雄</label>
      <button type="button" class="go" data-lab-go>▶ 產生陣容</button>
    </div>
  </section>
  ${results ? (results.length ? results.map((r, i) => labCard(r, i)).join('') : empty('找不到符合的組合', '換幾位指定英雄，或允許需解鎖的英雄試試。')) : ''}`;
}

function labCard(r, i) {
  const near = closestComp(r.units, state.data.comps);
  const novelty = !near || near.overlap <= Math.floor(r.units.length / 2)
    ? '<span class="tag new">全新組合</span>'
    : `<span class="tag">近似：${esc(near.comp.name)}（${near.overlap} 隻相同）</span>`;
  const key = `lab:${r.units.join('|')}`;
  return `<article class="card t-C lab-card">
    <div class="card-head"><span class="tier tier-C">EXP</span><h2>${r.core ? `${esc(r.core)}核心` : `實驗陣容 ${i + 1}`}</h2><span class="rank">${String(i + 1).padStart(2, '0')}</span></div>
    <div class="lab-tags">${novelty}<span class="tag">羈絆分數 ${r.score.toFixed(1)}</span></div>
    ${traitBar(r.units)}
    <div class="units">${r.units.map((u) => unitHtml(u, state.lab.anchors.includes(u))).join('')}</div>
    ${unlockNotes(r.units)}
    <button type="button" class="evo-btn" data-evo="${esc(key)}" aria-expanded="${state.open.has(key)}">${state.open.has(key) ? '▾ 收起過渡陣容' : '▸ 過渡陣容與解鎖路線'}</button>
    ${state.open.has(key) ? evolutionHtml(r.units) : ''}
  </article>`;
}

async function runLab() {
  const gen = dataGen;
  try {
    const r = await compute('lab', { size: state.lab.size, anchors: state.lab.anchors, allowUnlock: state.lab.unlock, results: 6 });
    if (gen === dataGen) state.labResults = r;
  } catch (e) {
    console.error(e);
    state.labResults = [];
  }
}
function itemDetail(name) { return state.data?.details?.items?.[name] || null; }
function augDesc(name) { return state.data?.details?.augments?.[name]?.desc || ''; }
const typeLabel = (t) => TYPE_LABEL[t] || t;
function itemIcon(name) { return state.data?.icons?.items?.[name] || null; }

function unitHtml(name, carry = false) {
  const src = champIcon(name);
  const pic = src
    ? `<img src="${esc(src)}" alt="" loading="lazy" data-ph="${esc(name[0] || '?')}">`
    : `<div class="ph">${esc(name[0] || '?')}</div>`;
  const cost = champCost(name);
  const lock = champLock(name);
  return `<div class="unit${carry ? ' carry' : ''}${cost ? ` c${Math.min(cost, 6)}` : ''}${lock ? ' locked' : ''}" title="${esc(name)}${cost ? `（${cost} 費）` : ''}${lock ? `\n需解鎖：${esc(lock.join(' '))}` : ''}">${pic}<span>${esc(name)}</span></div>`;
}

function itemHtml(name) {
  const src = itemIcon(name);
  const d = itemDetail(name);
  const tip = [name, d?.from?.length ? `合成：${d.from.join(' + ')}` : '', d?.desc || ''].filter(Boolean).join('\n');
  return src
    ? `<span class="item" title="${esc(tip)}"><img src="${esc(src)}" alt="" loading="lazy">${esc(name)}</span>`
    : `<span class="item noimg" title="${esc(tip)}">${esc(name)}</span>`;
}

function recipeHtml(name) {
  const from = itemDetail(name)?.from;
  if (!from?.length) return '';
  return `<div class="recipe">${from.map((c) => {
    const src = itemIcon(c);
    return src ? `<img src="${esc(src)}" alt="${esc(c)}" title="${esc(c)}" loading="lazy">` : `<span>${esc(c)}</span>`;
  }).join('<b>+</b>')}</div>`;
}

const tierBadge = (t) => `<span class="tier tier-${esc(t)}">${esc(t)}</span>`;
const match = (q, ...fields) => !q || fields.flat().some((f) => String(f ?? '').toLowerCase().includes(q));

function empty(title, hint = '') {
  return `<div class="empty"><strong>${esc(title)}</strong>${esc(hint)}</div>`;
}

// ---------- 各分頁 ----------

const views = {
  comps: {
    filters: () => chips('comps', [['all', '全部'], ['S', 'S'], ['A', 'A'], ['B', 'B'], ['C', 'C']]),
    render(q) {
      const f = state.filters.comps;
      const list = state.data.comps.filter((c) => (f === 'all' || c.tier === f)
        && match(q, c.name, c.units, c.carries.map((x) => x.items)))
        .sort((a, b) => (b.name === state.pinned) - (a.name === state.pinned));
      const elite = eliteSection(q);
      if (!list.length && !elite) return empty('找不到符合的陣容', '試試其他關鍵字或評級。');
      return list.map((c) => compCard(c)).join('') + elite;
    },
  },

  forge: {
    filters: () => '',
    render: () => forgeView(),
  },

  lab: {
    filters: () => '',
    render: () => labView(),
  },

  heroes: {
    filters: () => (state.hero ? '' : chips('heroes', [['all', '全部'], ['carry', '主力'], ['1', '1費'], ['2', '2費'], ['3', '3費'], ['4', '4費'], ['5', '5費'], ['7', '7費']])),
    render: (q) => (state.hero ? heroDetail(state.hero) : heroGrid(q)),
  },

  _compRender: {
    render(c) {
        const carryNames = new Set(c.carries.map((x) => x.unit));
        const pinned = c.name === state.pinned;
        return `<article class="card t-${esc(c.tier)}${pinned ? ' pinned' : ''}" data-comp="${esc(c.name)}">
          <div class="card-head">${tierBadge(c.tier)}<h2>${esc(c.name)}</h2>
            <button class="pin-btn" type="button" data-pin="${esc(c.name)}" aria-pressed="${pinned}" title="${pinned ? '取消釘選' : '釘選這個陣容（精簡模式會顯示它）'}" aria-label="釘選陣容">
              <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M16 9V4h1V2H7v2h1v5l-2 2v2h5.2v7h1.6v-7H18v-2l-2-2z"/></svg>${pinned ? '已釘選' : ''}</button>
            <span class="rank">${esc(String(c.rank ?? '').padStart(2, '0'))}</span></div>
          ${c.elite ? `<div class="elite-tag" title="菁英推薦也收錄了這個陣容：${esc(c.elite.title)}">★ 菁英推薦 ${esc(c.elite.tier || '')}${c.elite.opMark ? '・OP' : ''}</div>` : ''}
          <div class="stats${c.opTier || c.score != null ? ' stats5' : ''}">
            ${c.opTier || c.score != null ? `<span title="OP.GG 綜合評級與分數（綜合平均名次、前四率、吃雞率與選擇率）">OP 評級<b>${c.opTier ? `<i class="op-tier tier-${esc(c.opTier)}">${esc(c.opTier)}</i>` : ''}${c.score != null ? esc(c.score.toFixed(2)) : ''}</b></span>` : ''}
            <span>AVG 平均名次<b>${esc(c.avgPlace ?? '–')}</b></span>
            <span>TOP4 前四<b>${pct(c.top4)}</b></span>
            <span>WIN 吃雞<b>${pct(c.winRate)}</b></span>
            <span>GAMES 場次<b>${fmt(c.games)}</b></span>
          </div>
          ${traitBar(c.units)}
          <div class="units">${c.units.map((u) => unitHtml(u, carryNames.has(u))).join('')}</div>
          ${c.carries.length ? `<div class="carries">${c.carries.map((x) => `
            <div class="carry-row"><span class="who">${esc(x.unit)}</span><div class="items">${x.items.map(itemHtml).join('')}</div></div>`).join('')}
          </div>` : ''}
          ${c.board || c.lineup ? `<button type="button" class="evo-btn" data-setup="${esc(c.name)}" aria-expanded="${state.open.has(`setup:${c.name}`)}">${state.open.has(`setup:${c.name}`) ? '▾ 收起站位與出裝' : '▸ 推薦站位與完整出裝'}</button>
          ${state.open.has(`setup:${c.name}`) ? setupHtml(c) : ''}` : ''}
          ${unlockNotes(c.units)}
          ${hasTraitData() ? `<button type="button" class="evo-btn" data-evo="${esc(c.name)}" aria-expanded="${state.open.has(c.name)}">${state.open.has(c.name) ? '▾ 收起過渡陣容' : '▸ 過渡陣容與解鎖路線'}</button>
          ${state.open.has(c.name) ? evolutionHtml(c.units) : ''}` : ''}
        </article>`;
    },
  },

  items: {
    filters() {
      const sections = [...new Set(state.data.items.map((i) => i.type || i.section).filter(Boolean))];
      return chips('items', [['all', '全部'], ...sections.map((s) => [s, typeLabel(s)])]);
    },
    render(q) {
      const f = state.filters.items;
      const list = state.data.items
        .filter((i) => (f === 'all' || (i.type || i.section) === f) && match(q, i.name, i.holders))
        .sort((a, b) => (a.avgPlace ?? 9) - (b.avgPlace ?? 9));
      if (!list.length) return empty('找不到符合的裝備');
      return `<table>
        <thead><tr><th>裝備</th><th class="num">平均名次</th><th class="num">前四率</th><th class="num">場次</th></tr></thead>
        <tbody>${list.map((i, idx) => `<tr>
          <td>${itemHtml(i.name)}${recipeHtml(i.name)}${i.holders.length ? `<div class="holders">常見：${i.holders.map(esc).join('、')}</div>` : ''}</td>
          <td class="num${idx < 10 ? ' hot' : ''}">${esc(i.avgPlace ?? '–')}</td>
          <td class="num">${pct(i.top4)}</td>
          <td class="num">${fmt(i.games)}</td>
        </tr>`).join('')}</tbody>
      </table>`;
    },
  },

  augments: {
    filters() {
      return chips('augments', [['all', '全部評級'], ['OP', 'OP'], ['S', 'S'], ['A', 'A'], ['B', 'B'], ['C', 'C']])
        + chips('rarity', [['all', '全部稀有度'], ['銀色', '銀色'], ['金色', '金色'], ['稜彩', '稜彩']]);
    },
    render(q) {
      const { augments: tf, rarity: rf } = state.filters;
      const list = state.data.augments.filter((a) => (tf === 'all' || a.tier === tf)
        && (rf === 'all' || a.rarity === rf) && match(q, a.name, augDesc(a.name)));
      if (!list.length) return empty('找不到符合的海克斯');
      const groups = new Map();
      for (const a of list) {
        if (!groups.has(a.tier)) groups.set(a.tier, []);
        groups.get(a.tier).push(a);
      }
      return [...groups].map(([tier, arr]) => `<section class="aug-group">
        <h3>${tierBadge(tier)} ${arr.length} 個海克斯</h3>
        <div class="aug-list">${arr.map((a) => {
          const src = itemIcon(a.name);
          const desc = augDesc(a.name);
          return `<details class="aug r-${esc(a.rarity)}"${desc ? '' : ' data-nodesc'}><summary>${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : ''}<span>${esc(a.name)}</span><span class="rar">${esc(a.rarity)}</span></summary>${desc ? `<p>${esc(desc)}</p>` : ''}</details>`;
        }).join('')}</div>
      </section>`).join('');
    },
  },
};

const compCard = (c) => views._compRender.render(c);

// ---------- 推薦站位與完整出裝 ----------

const STARS = (n) => (n > 1 ? `<span class="stars s${n}">${'★'.repeat(Math.min(n, 4))}</span>` : '');
const ROLE = { carry: '主力', tank: '坦克' };

/** 六角棋盤：y=4 最前排（畫在最上面），y=1 最後排；偶數排往右錯開半格 */
function hexBoard(board, lineup = []) {
  const byPos = new Map(board.units.map((u) => [`${u.x},${u.y}`, u]));
  const info = new Map(lineup.map((u) => [u.name, u]));
  const rows = [4, 3, 2, 1].map((y, r) => `<div class="hex-row${r % 2 ? ' shift' : ''}">${[1, 2, 3, 4, 5, 6, 7].map((x) => {
    const u = byPos.get(`${x},${y}`);
    if (!u) return '<div class="hex blank"></div>';
    const d = info.get(u.name);
    const src = champIcon(u.name);
    const cost = champCost(u.name);
    return `<div class="hex${cost ? ` c${Math.min(cost, 6)}` : ''}${d?.role === 'carry' ? ' carry' : ''}" title="${esc(u.name)}${d?.items?.length ? `：${esc(d.items.join('、'))}` : ''}">
      ${src ? `<img src="${esc(src)}" alt="" loading="lazy" data-ph="${esc(u.name[0])}">` : `<div class="ph">${esc(u.name[0])}</div>`}
      ${d ? STARS(d.star) : ''}
      ${d?.items?.length ? `<span class="hex-items">${d.items.map((i) => (itemIcon(i) ? `<img src="${esc(itemIcon(i))}" alt="${esc(i)}" loading="lazy">` : '')).join('')}</span>` : ''}
    </div>`;
  }).join('')}</div>`).join('');
  return `<div class="board" aria-label="推薦站位"><div class="board-front">▲ 前排（面對敵人）</div>${rows}</div>`;
}

function setupHtml(c) {
  const lineup = c.lineup || [];
  const withItems = lineup.filter((u) => u.items.length);
  const others = lineup.filter((u) => !u.items.length);
  return `<div class="setup">
    ${c.board ? `<h4 class="setup-title">// 推薦站位（${esc(c.board.level)} 人口）</h4>${hexBoard(c.board, lineup)}` : ''}
    ${lineup.length ? `<h4 class="setup-title">// 完整出裝${c.level ? `・${esc(c.level)} 級成形` : ''}${c.reroll ? '・重抽陣容' : ''}</h4>
    <div class="lineup">${withItems.map((u) => `
      <div class="lineup-row">${unitHtml(u.name, u.role === 'carry')}
        <div class="lineup-info"><div class="lineup-name">${esc(u.name)} ${STARS(u.star)}${ROLE[u.role] ? `<span class="tag">${ROLE[u.role]}</span>` : ''}</div>
        <div class="items">${u.items.map(itemHtml).join('')}</div></div>
      </div>`).join('')}
    </div>
    ${others.length ? `<p class="hint lineup-others">不需裝備：${others.map((u) => `${esc(u.name)}${u.star > 1 ? ` ${'★'.repeat(u.star)}` : ''}`).join('、')}</p>` : ''}` : ''}
  </div>`;
}

// ---------- 菁英推薦（OP.GG 統計以外的陣容） ----------

function eliteSection(q) {
  const f = state.filters.comps;
  const list = (Array.isArray(state.data.elite) ? state.data.elite : [])
    .filter((e) => (f === 'all' || e.tier === f) && match(q, e.title, e.carry?.name, e.coreItems));
  if (!list.length) return '';
  return `<h3 class="sec-title">// 菁英推薦：高牌階玩家整理的其他陣容（已濾掉和上面重複的）</h3>
  ${list.map((e) => `<article class="card t-${esc(e.tier || 'C')} elite-card">
    <div class="card-head">${tierBadge(e.tier || '–')}<h2>${esc(e.title)}</h2>${e.opMark ? '<span class="tag hot">OP</span>' : ''}</div>
    <div class="elite-body">${e.carry?.name ? unitHtml(e.carry.name, true) : ''}
      <div><div class="lineup-name">主力 ${esc(e.carry?.name || '')}${e.reroll ? '<span class="tag">重抽</span>' : ''}${e.damage ? `<span class="tag">${esc(e.damage)}</span>` : ''}</div>
      ${e.coreItems.length ? `<div class="items">${e.coreItems.map(itemHtml).join('')}</div>` : ''}</div>
    </div>
    ${e.carry?.name && state.data.details?.champions?.[e.carry.name]?.traits?.length ? `<button type="button" class="evo-btn" data-elite-lab="${esc(e.carry.name)}">▶ 用實驗室排出以 ${esc(e.carry.name)} 為核心的完整陣容</button>` : ''}
  </article>`).join('')}`;
}
const findComp = (name) => state.data.comps.find((c) => c.name === name);

// ---------- 精簡模式：只顯示釘選的陣容 ----------

function compactView() {
  const c = state.pinned && findComp(state.pinned);
  if (state.pinned && !c) {
    return empty(`「${state.pinned}」已不在最新的熱門陣容裡`, '資料更新後這個陣容掉出榜外了，到「陣容」分頁重新釘選一個吧。');
  }
  if (!c) {
    return empty('還沒有釘選陣容', '到「陣容」分頁按卡片上的圖釘，選好這局要玩的陣容。');
  }
  const carryNames = new Set(c.carries.map((x) => x.unit));
  return `<article class="compact-card t-${esc(c.tier)}">
    <div class="compact-head">${tierBadge(c.tier)}<strong>${esc(c.name)}</strong><span class="compact-avg">AVG ${esc(c.avgPlace ?? '–')}</span></div>
    <div class="units small">${c.units.map((u) => unitHtml(u, carryNames.has(u))).join('')}</div>
    <div class="compact-items">${c.carries.map((x) => `
      <div class="carry-row"><span class="who">${esc(x.unit)}</span><div class="items icons-only">${x.items.map(itemHtml).join('')}</div></div>`).join('')}
    </div>
  </article>`;
}

// ---------- 散件反查 ----------

function forgeView() {
  const recipes = recipesOf(state.data.details);
  if (!Object.keys(recipes).length) return empty('還沒有合成資料', '下次資料更新後就能使用散件反查。');
  const comps = componentsOf(recipes, state.data.items);
  const counts = state.forge.reduce((m, x) => ((m[x] = (m[x] || 0) + 1), m), {});
  const craft = craftableNow(state.forge, recipes, state.data.items);
  const recs = recommendComps(state.forge, state.data.comps, recipes);
  const icon = (n, cls = '') => {
    const src = itemIcon(n);
    return src ? `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy">` : `<span class="ph-item ${cls}">${esc(n.slice(0, 2))}</span>`;
  };
  return `<section class="forge">
    <div class="forge-head"><h3>// 點選你手上的散件</h3>
      <button class="chip" type="button" data-forge-clear ${state.forge.length ? '' : 'disabled'}>清空</button></div>
    <div class="forge-grid">${comps.map((n) => `
      <button type="button" class="forge-slot${counts[n] ? ' on' : ''}" data-forge-add="${esc(n)}" title="${esc(n)}（左鍵加一、右鍵減一）">
        ${icon(n)}${counts[n] ? `<span class="cnt">${counts[n]}</span>` : ''}<span class="nm">${esc(n)}</span>
      </button>`).join('')}
    </div>
    ${state.forge.length ? `<div class="forge-hand">手上：${state.forge.map((n, i) => `<button type="button" class="hand-chip" data-forge-remove="${i}" title="移除 ${esc(n)}">${icon(n)}<span>×</span></button>`).join('')}</div>` : ''}
  </section>
  ${state.forge.length ? `
  <section class="card t-A">
    <div class="card-head"><h2>現在能合的裝備</h2><span class="rank">${String(craft.length).padStart(2, '0')}</span></div>
    ${craft.length ? `<div class="craft-list">${craft.map((x) => `
      <div class="craft-row">${itemHtml(x.name)}<span class="recipe">${x.from.map((f) => icon(f)).join('<b>+</b>')}</span>
        <span class="craft-avg">${x.avgPlace != null ? `AVG ${esc(x.avgPlace)}` : ''}</span></div>`).join('')}</div>`
      : '<p class="hint">這些散件還合不出成裝，再多拿一個試試。</p>'}
  </section>
  <section class="card t-S">
    <div class="card-head"><h2>適合走的陣容</h2></div>
    ${recs.length ? recs.map((r) => `
      <div class="rec-row">
        <div class="rec-title">${tierBadge(r.comp.tier)}<strong>${esc(r.comp.name)}</strong>
          <span class="rec-score">能合 ${r.made.length} 件${r.half.length ? `・差一件材料 ${r.half.length} 件` : ''}</span>
          <button class="pin-btn" type="button" data-pin="${esc(r.comp.name)}" aria-pressed="${r.comp.name === state.pinned}" title="釘選這個陣容">
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M16 9V4h1V2H7v2h1v5l-2 2v2h5.2v7h1.6v-7H18v-2l-2-2z"/></svg></button></div>
        <div class="items">${r.made.map((w) => itemHtml(w.item)).join('')}${r.half.map((w) => itemHtml(w.item).replace('class="item', 'class="item dim')).join('')}</div>
        <button type="button" class="evo-btn" data-forge-open="${esc(r.comp.name)}" aria-expanded="${state.open.has(`forge:${r.comp.name}`)}">${state.open.has(`forge:${r.comp.name}`) ? '▾ 收起陣容' : '▸ 打開陣容看細節'}</button>
        ${state.open.has(`forge:${r.comp.name}`) ? `<div class="rec-detail">${compCard(r.comp)}</div>` : ''}
      </div>`).join('') : '<p class="hint">還找不到適合的陣容。</p>'}
  </section>` : '<p class="hint center">選幾個散件，就會列出能合的裝備和適合的陣容。</p>'}`;
}

// ---------- 英雄頁 ----------

function heroGrid(q) {
  const f = state.filters.heroes;
  const list = heroes().filter((h) => {
    if (f === 'carry' && !h.carryIn) return false;
    if (/^\d$/.test(f) && (f === '7' ? h.cost < 6 : h.cost !== Number(f))) return false;
    return match(q, h.name, h.builds.map((b) => b.items));
  });
  if (!list.length) return empty('找不到這位英雄', '換個關鍵字或費用試試。');
  return `<div class="hero-grid">${list.map((h) => `
    <button type="button" class="hero-tile" data-hero="${esc(h.name)}" title="${esc(h.name)}">
      ${unitHtml(h.name, h.carryIn > 0)}
      <span class="hero-sub">${h.comps.length ? `${h.comps.length} 陣容` : '未上榜'}</span>
    </button>`).join('')}</div>`;
}

function heroDetail(name) {
  const h = heroes().find((x) => x.name === name);
  if (!h) { state.hero = null; return heroGrid(''); }
  const comps = [...h.comps].sort((a, b) => (a.avgPlace ?? 9) - (b.avgPlace ?? 9));
  return `<button type="button" class="back" data-hero-back>← 所有英雄</button>
  <article class="card t-S hero-card">
    <div class="card-head hero-head">${unitHtml(h.name, h.carryIn > 0)}
      <div><h2>${esc(h.name)}</h2><p class="hero-meta">${h.cost ? `${h.cost} 費・` : ''}出現在 ${h.comps.length} 個陣容${h.carryIn ? `・其中 ${h.carryIn} 個當主力` : ''}</p>
      ${(state.data.details?.champions?.[h.name]?.traits || []).length ? `<p class="hero-traits">${state.data.details.champions[h.name].traits.map(esc).join('・')}</p>` : ''}</div></div>
    ${unlockNotes([h.name])}
    ${h.builds.length ? `<div class="carries">${h.builds.map((x, i) => `
      <div class="carry-row"><span class="who">${i === 0 ? '推薦' : `備選 ${i}`}</span><div class="items">${x.items.map(itemHtml).join('')}</div></div>
      <div class="holders">用於：${x.comps.map(esc).join('、')}${x.bestAvg != null ? `（最佳平均名次 ${esc(x.bestAvg)}）` : ''}</div>`).join('')}
    </div>` : '<p class="hint">這位英雄在熱門陣容中通常不帶主力裝備。</p>'}
  </article>
  <h3 class="sec-title">// 出現的陣容</h3>
  ${comps.length ? comps.map((c) => compCard(findComp(c.name))).join('') : '<p class="hint">目前的熱門陣容裡沒有這位英雄。可以到「實驗室」指定這位英雄，產生以這位英雄為核心的陣容。</p>'}`;
}

function chips(key, options) {
  return '<div class="chip-group">' + options.map(([v, label]) => `<button class="chip" type="button" data-filter="${esc(key)}" data-value="${esc(v)}" aria-pressed="${state.filters[key] === v}">${esc(label)}</button>`).join('') + '</div>';
}

// ---------- 主流程 ----------

function render() {
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === state.tab)));
  document.body.classList.toggle('compact', state.compact);
  $('#compact').setAttribute('aria-pressed', String(state.compact));
  if (!state.data) return;
  if (state.compact) {
    $('#filters').innerHTML = '';
    $('#view').innerHTML = compactView();
  } else {
    const v = views[state.tab];
    $('#filters').innerHTML = v.filters();
    $('#view').innerHTML = v.render(state.q.trim().toLowerCase());
  }
  fitWindow();
}

// 桌面版精簡模式：視窗高度貼合內容
let lastFit = 0;
function fitWindow() {
  if (!desktop) return;
  if (state.compact) {
    requestAnimationFrame(() => {
      const h = Math.ceil(document.querySelector('.top').offsetHeight + $('#view').scrollHeight + 24);
      if (h !== lastFit) { lastFit = h; desktop.control('compact', h); }
    });
  } else if (lastFit) {
    lastFit = 0;
    desktop.control('compact', 0);
  }
}

function renderMeta() {
  const m = state.data.meta;
  const t = m.updatedAt ? new Date(m.updatedAt).toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short' }) : '–';
  $('#meta').textContent = `${m.set ? `S${m.set} · ` : ''}版本 ${m.patch || '–'} · 更新於 ${t}`;
  if (m.sources?.comps) $('#source').href = m.sources.comps.replace(/\.md$/, '');
}

let toastTimer;
function toast(text) {
  let el = $('#toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 6000);
}

async function init(bust = false, quiet = false) {
  const btn = $('#refresh');
  btn.classList.add('spin');
  try {
    const data = await load(bust);
    if (quiet && state.data && data.meta?.updatedAt === state.data.meta?.updatedAt) return;
    const prev = state.data?.meta;
    state.data = data;
    if (prev && prev.updatedAt !== data.meta?.updatedAt) {
      toast(prev.patch && data.meta?.patch && prev.patch !== data.meta.patch
        ? `▲ 偵測到改版：攻略資料已更新到 ${data.meta.patch}`
        : '▲ 攻略資料已更新');
    }
    state._strength = null;
    state.labResults = null;
    memo.clear();
    pending.clear();
    dataGen++;
    workerReady = null; // 新資料要重新送進 worker
    renderMeta();
    render();
  } catch (e) {
    console.error(e);
    if (quiet && state.data) return;
    $('#meta').textContent = '尚未取得資料';
    $('#view').innerHTML = empty('目前讀不到攻略資料', '資料會由 GitHub Actions 自動抓取，第一次更新完成後即可使用。請稍後按右上角重新載入。');
  } finally {
    btn.classList.remove('spin');
  }
}

document.querySelector('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  if (state.tab === b.dataset.tab && state.hero) state.hero = null;
  state.tab = b.dataset.tab;
  store.set('tab', state.tab);
  render();
  window.scrollTo(0, 0);
});

// 內容區的按鈕：釘選、散件、英雄
$('#view').addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.pin != null) {
    state.pinned = state.pinned === t.dataset.pin ? null : t.dataset.pin;
    store.set('pinned', state.pinned);
  } else if (t.dataset.forgeAdd != null) {
    if (state.forge.length < 20) state.forge.push(t.dataset.forgeAdd);
    store.set('forge', state.forge);
  } else if (t.dataset.forgeRemove != null) {
    state.forge.splice(Number(t.dataset.forgeRemove), 1);
    store.set('forge', state.forge);
  } else if (t.hasAttribute('data-forge-clear')) {
    state.forge = [];
    store.set('forge', state.forge);
  } else if (t.dataset.setup != null) {
    const k = `setup:${t.dataset.setup}`;
    if (state.open.has(k)) state.open.delete(k); else state.open.add(k);
  } else if (t.dataset.eliteLab != null) {
    state.lab.anchors = [t.dataset.eliteLab];
    store.set('lab', state.lab);
    state.tab = 'lab';
    store.set('tab', state.tab);
    state.labResults = null;
    window.scrollTo(0, 0);
    render();
    runLab().then(render);
    return;
  } else if (t.dataset.forgeOpen != null) {
    const k = `forge:${t.dataset.forgeOpen}`;
    if (state.open.has(k)) state.open.delete(k); else state.open.add(k);
  } else if (t.dataset.evo != null) {
    const k = t.dataset.evo;
    if (state.open.has(k)) state.open.delete(k);
    else state.open.add(k); // 還沒算過會先顯示「計算中」，背景算完自動更新
  } else if (t.dataset.labSize != null) {
    state.lab.size = Number(t.dataset.labSize); store.set('lab', state.lab);
  } else if (t.dataset.labAdd != null) {
    const n = t.dataset.labAdd;
    if (state.lab.anchors.includes(n)) state.lab.anchors = state.lab.anchors.filter((x) => x !== n);
    else if (state.lab.anchors.length < 3) state.lab.anchors.push(n);
    store.set('lab', state.lab);
  } else if (t.dataset.labRemove != null) {
    state.lab.anchors = state.lab.anchors.filter((x) => x !== t.dataset.labRemove); store.set('lab', state.lab);
  } else if (t.hasAttribute('data-lab-go')) {
    t.textContent = '計算中…';
    t.disabled = true;
    runLab().then(render);
    return;
  } else if (t.dataset.hero != null) {
    state.hero = t.dataset.hero;
    window.scrollTo(0, 0);
  } else if (t.hasAttribute('data-hero-back')) {
    state.hero = null;
  } else return;
  render();
});
$('#view').addEventListener('change', (e) => {
  if (e.target.matches('[data-lab-unlock]')) { state.lab.unlock = e.target.checked; store.set('lab', state.lab); }
});
// 右鍵減少散件
$('#view').addEventListener('contextmenu', (e) => {
  const t = e.target.closest('[data-forge-add]');
  if (!t) return;
  e.preventDefault();
  const i = state.forge.lastIndexOf(t.dataset.forgeAdd);
  if (i !== -1) { state.forge.splice(i, 1); store.set('forge', state.forge); render(); }
});
$('#compact').addEventListener('click', () => {
  state.compact = !state.compact;
  store.set('compact', state.compact);
  render();
});
$('#filters').addEventListener('click', (e) => {
  const b = e.target.closest('[data-filter]');
  if (!b) return;
  state.filters[b.dataset.filter] = b.dataset.value;
  render();
});
let searchTimer;
$('#q').addEventListener('input', (e) => {
  state.q = e.target.value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(render, 120); // 打字時不每個字都重畫
});
$('#q').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && e.target.value) { e.target.value = ''; state.q = ''; render(); }
});
$('#refresh').addEventListener('click', () => init(true));

// 圖片讀不到時：英雄換成文字頭像，其餘直接移除（不用 inline onerror，符合擴充功能 CSP）
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.closest('#view')) return;
  if (img.dataset.ph) {
    const ph = document.createElement('div');
    ph.className = 'ph';
    ph.textContent = img.dataset.ph;
    img.replaceWith(ph);
  } else {
    img.parentElement?.classList.add('noimg');
    img.remove();
  }
}, true);

// ---------- 桌面版視窗控制 ----------

function setupDesktop() {
  if (!desktop) return;
  const box = $('#desk');
  box.hidden = false;
  box.innerHTML = `
    <label class="opacity" title="透明度（Ctrl+Shift+↑/↓）"><span class="sr-only">透明度</span>
      <input id="op" type="range" min="30" max="100" step="5"></label>
    <button class="icon-btn" id="pin" type="button" title="永遠置頂" aria-label="永遠置頂" aria-pressed="true">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M16 9V4h1V2H7v2h1v5l-2 2v2h5.2v7h1.6v-7H18v-2l-2-2z"/></svg></button>
    <button class="icon-btn" id="ghost" type="button" title="滑鼠穿透（Ctrl+Shift+X 解除）" aria-label="滑鼠穿透" aria-pressed="false">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M13.64 21.97a.99.99 0 0 1-1.33-.47l-2.18-4.74-2.51 2.02A.99.99 0 0 1 6 18V3a1 1 0 0 1 1.64-.77l11.32 9.48a1 1 0 0 1-.56 1.77l-3.66.37 2.17 4.73a1 1 0 0 1-.47 1.33l-2.8 1.06z"/></svg></button>
    <button class="icon-btn" id="mini" type="button" title="隱藏（Ctrl+Shift+T 叫回）" aria-label="隱藏">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M5 11h14v2H5z"/></svg></button>
    <button class="icon-btn" id="quit" type="button" title="結束" aria-label="結束">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg></button>`;
  $('#op').addEventListener('input', (e) => desktop.control('opacity', Number(e.target.value) / 100));
  $('#pin').addEventListener('click', (e) => desktop.control('alwaysOnTop', e.currentTarget.getAttribute('aria-pressed') !== 'true'));
  $('#ghost').addEventListener('click', () => desktop.control('clickThrough', true));
  $('#mini').addEventListener('click', () => desktop.control('hide'));
  $('#quit').addEventListener('click', () => desktop.control('close'));
  desktop.onUpdate?.((u) => {
    const bar = $('#update');
    bar.hidden = false;
    if (u.state === 'downloading') bar.innerHTML = `▲ 正在下載新版本${u.version ? ` ${esc(u.version)}` : ''}${u.percent != null ? `（${u.percent}%）` : ''}…`;
    else if (u.state === 'ready') bar.innerHTML = `▲ 新版本 ${esc(u.version)} 已下載，關閉程式時會自動安裝 <button type="button" data-update="install">立即重啟更新</button>`;
    else if (u.state === 'manual') bar.innerHTML = `▲ 有新版本 ${esc(u.version)}，免安裝版請手動下載 <button type="button" data-update="open">前往下載</button>`;
  });
  $('#update').addEventListener('click', (e) => {
    const b = e.target.closest('[data-update]');
    if (b) desktop.control(b.dataset.update === 'install' ? 'installUpdate' : 'openReleases');
  });
  desktop.onState((s) => {
    $('#op').value = Math.round(s.opacity * 100);
    $('#pin').setAttribute('aria-pressed', String(s.alwaysOnTop));
    $('#ghost').setAttribute('aria-pressed', String(s.clickThrough));
    document.body.classList.toggle('ghost', s.clickThrough);
  });
}

setupDesktop();
init();
setInterval(() => init(true, true), AUTO_RELOAD_MS);
