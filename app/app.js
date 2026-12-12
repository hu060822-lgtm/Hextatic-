// Hextatic 聯盟戰棋攻略：網頁版與 Chrome 擴充功能共用同一份程式

const REMOTE = 'https://raw.githubusercontent.com/hu060822-lgtm/Hextatic-/main/app/data/';
const isExtension = location.protocol === 'chrome-extension:' || location.protocol === 'moz-extension:';
if (isExtension) document.body.classList.add('popup');

// 擴充功能優先讀 GitHub 上最新的資料（自動更新後不必重裝），讀不到就用內建資料
const BASES = isExtension ? [REMOTE, './data/'] : ['./data/', REMOTE];
const FILES = ['meta', 'comps', 'builds', 'items', 'augments', 'icons'];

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
  return out;
}

async function load(bust = false) {
  let lastErr;
  for (const base of BASES) {
    try {
      return await loadFrom(base, bust);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

// ---------- 小元件 ----------

function champIcon(name) { return state.data?.icons?.champions?.[name] || null; }
function itemIcon(name) { return state.data?.icons?.items?.[name] || null; }

function unitHtml(name, carry = false) {
  const src = champIcon(name);
  const pic = src
    ? `<img src="${esc(src)}" alt="" loading="lazy" data-ph="${esc(name[0] || '?')}">`
    : `<div class="ph">${esc(name[0] || '?')}</div>`;
  return `<div class="unit${carry ? ' carry' : ''}" title="${esc(name)}">${pic}<span>${esc(name)}</span></div>`;
}

function itemHtml(name) {
  const src = itemIcon(name);
  return src
    ? `<span class="item"><img src="${esc(src)}" alt="" loading="lazy">${esc(name)}</span>`
    : `<span class="item noimg">${esc(name)}</span>`;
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
        return `<article class="card">
          <div class="card-head">${tierBadge(c.tier)}<h2>${esc(c.name)}</h2><span class="rank">#${esc(c.rank)}</span></div>
          <div class="stats">
            <span>平均名次 <b>${esc(c.avgPlace ?? '–')}</b></span>
            <span>前四率 <b>${pct(c.top4)}</b></span>
            <span>吃雞率 <b>${pct(c.winRate)}</b></span>
            <span>場次 <b>${fmt(c.games)}</b></span>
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
      return list.map((b) => `<article class="card">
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
      return chips('items', [['all', '全部'], ...sections.map((s) => [s, s])]);
    },
    render(q) {
      const f = state.filters.items;
      const list = state.data.items
        .filter((i) => (f === 'all' || (i.type || i.section) === f) && match(q, i.name, i.holders))
        .sort((a, b) => (a.avgPlace ?? 9) - (b.avgPlace ?? 9));
      if (!list.length) return empty('找不到符合的裝備');
      return `<table>
        <thead><tr><th>裝備</th><th class="num">平均名次</th><th class="num">前四率</th><th class="num">場次</th></tr></thead>
        <tbody>${list.map((i) => `<tr>
          <td>${itemHtml(i.name)}${i.holders.length ? `<div class="holders">常見：${i.holders.map(esc).join('、')}</div>` : ''}</td>
          <td class="num">${esc(i.avgPlace ?? '–')}</td>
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
        && (rf === 'all' || a.rarity === rf) && match(q, a.name));
      if (!list.length) return empty('找不到符合的海克斯');
      const groups = new Map();
      for (const a of list) {
        if (!groups.has(a.tier)) groups.set(a.tier, []);
        groups.get(a.tier).push(a);
      }
      return [...groups].map(([tier, arr]) => `<section class="aug-group">
        <h3>${tierBadge(tier)} ${arr.length} 個</h3>
        <div class="aug-list">${arr.map((a) => {
          const src = itemIcon(a.name);
          return `<div class="aug r-${esc(a.rarity)}">${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : ''}<span>${esc(a.name)}</span><span class="rar">${esc(a.rarity)}</span></div>`;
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

async function init(bust = false) {
  const btn = $('#refresh');
  btn.classList.add('spin');
  try {
    state.data = await load(bust);
    renderMeta();
    render();
  } catch (e) {
    console.error(e);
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

init();
