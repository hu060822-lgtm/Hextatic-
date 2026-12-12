// Hextatic 聯盟戰棋攻略：網頁版與 Chrome 擴充功能共用同一份程式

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
const OPTIONAL = ['details']; // 舊資料沒有這個檔案時不影響使用
const TYPE_LABEL = { component: '散件', synergy: '羈絆道具' };

const state = {
  tab: localStorage.getItem('tab') || 'comps',
  q: '',
  filters: { comps: 'all', items: 'all', augments: 'all', rarity: 'all' },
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

async function load(bust = false) {
  let lastErr;
  for (const base of BASES) {
    try {
      const data = await loadFrom(base, bust);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(data)); } catch { /* 空間不足就略過 */ }
      return data;
    } catch (e) {
      lastErr = e;
    }
  }
  // 離線時用上次成功讀到的資料
  const cached = localStorage.getItem(CACHE_KEY);
  if (cached) return JSON.parse(cached);
  throw lastErr;
}

// ---------- 小元件 ----------

function champIcon(name) { return state.data?.icons?.champions?.[name] || null; }
function champCost(name) { return state.data?.details?.champions?.[name]?.cost || 0; }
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
  return `<div class="unit${carry ? ' carry' : ''}${cost ? ` c${Math.min(cost, 6)}` : ''}" title="${esc(name)}${cost ? `（${cost} 費）` : ''}">${pic}<span>${esc(name)}</span></div>`;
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
        && match(q, c.name, c.units, c.carries.map((x) => x.items)));
      if (!list.length) return empty('找不到符合的陣容', '試試其他關鍵字或評級。');
      return list.map((c) => {
        const carryNames = new Set(c.carries.map((x) => x.unit));
        return `<article class="card t-${esc(c.tier)}">
          <div class="card-head">${tierBadge(c.tier)}<h2>${esc(c.name)}</h2><span class="rank">${esc(String(c.rank ?? '').padStart(2, '0'))}</span></div>
          <div class="stats">
            <span>AVG 平均名次<b>${esc(c.avgPlace ?? '–')}</b></span>
            <span>TOP4 前四<b>${pct(c.top4)}</b></span>
            <span>WIN 吃雞<b>${pct(c.winRate)}</b></span>
            <span>GAMES 場次<b>${fmt(c.games)}</b></span>
          </div>
          <div class="units">${c.units.map((u) => unitHtml(u, carryNames.has(u))).join('')}</div>
          ${c.carries.length ? `<div class="carries">${c.carries.map((x) => `
            <div class="carry-row"><span class="who">${esc(x.unit)}</span><div class="items">${x.items.map(itemHtml).join('')}</div></div>`).join('')}
          </div>` : ''}
        </article>`;
      }).join('');
    },
  },

  builds: {
    filters: () => '',
    render(q) {
      const list = state.data.builds.filter((b) => match(q, b.unit, b.builds.map((x) => x.items)));
      if (!list.length) return empty('找不到這位英雄的出裝', '只會列出熱門陣容中的主力英雄。');
      return list.map((b) => `<article class="card t-S">
        <div class="card-head">${unitHtml(b.unit, true)}<h2>${esc(b.unit)}</h2></div>
        <div class="carries">${b.builds.map((x, i) => `
          <div class="carry-row">
            <span class="who">${i === 0 ? '推薦' : `備選 ${i}`}</span>
            <div class="items">${x.items.map(itemHtml).join('')}</div>
          </div>
          <div class="holders">用於：${x.comps.map(esc).join('、')}（最佳平均名次 ${esc(x.bestAvg ?? '–')}）</div>`).join('')}
        </div>
      </article>`).join('');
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

function chips(key, options) {
  return '<div class="chip-group">' + options.map(([v, label]) => `<button class="chip" type="button" data-filter="${esc(key)}" data-value="${esc(v)}" aria-pressed="${state.filters[key] === v}">${esc(label)}</button>`).join('') + '</div>';
}

// ---------- 主流程 ----------

function render() {
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === state.tab)));
  if (!state.data) return;
  const v = views[state.tab];
  $('#filters').innerHTML = v.filters();
  $('#view').innerHTML = v.render(state.q.trim().toLowerCase());
}

function renderMeta() {
  const m = state.data.meta;
  const t = m.updatedAt ? new Date(m.updatedAt).toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short' }) : '–';
  $('#meta').textContent = `${m.set ? `S${m.set} · ` : ''}版本 ${m.patch || '–'} · 更新於 ${t}`;
  if (m.sources?.comps) $('#source').href = m.sources.comps.replace(/\.md$/, '');
}

async function init(bust = false, quiet = false) {
  const btn = $('#refresh');
  btn.classList.add('spin');
  try {
    const data = await load(bust);
    if (quiet && state.data && data.meta?.updatedAt === state.data.meta?.updatedAt) return;
    state.data = data;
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
  state.tab = b.dataset.tab;
  localStorage.setItem('tab', state.tab);
  render();
});
$('#filters').addEventListener('click', (e) => {
  const b = e.target.closest('[data-filter]');
  if (!b) return;
  state.filters[b.dataset.filter] = b.dataset.value;
  render();
});
$('#q').addEventListener('input', (e) => { state.q = e.target.value; render(); });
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
