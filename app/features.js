// 散件反查、英雄頁用的純計算函式（介面與測試共用）

/** 從 details.items 取出合成表：{ 成裝: [散件, 散件] } */
export function recipesOf(details) {
  const out = {};
  for (const [name, d] of Object.entries(details?.items || {})) {
    if (Array.isArray(d.from) && d.from.length === 2) out[name] = d.from;
  }
  return out;
}

/** 所有出現在配方裡的散件，依出現次數排序（常用的在前） */
export function componentsOf(recipes, items = []) {
  const count = new Map();
  for (const from of Object.values(recipes)) for (const c of from) count.set(c, (count.get(c) || 0) + 1);
  for (const i of items) if (i.type === 'component' && !count.has(i.name)) count.set(i.name, 0);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}

function toBag(list) {
  const bag = new Map();
  for (const x of list) bag.set(x, (bag.get(x) || 0) + 1);
  return bag;
}

function take(bag, from) {
  const need = toBag(from);
  for (const [c, n] of need) if ((bag.get(c) || 0) < n) return false;
  for (const [c, n] of need) bag.set(c, bag.get(c) - n);
  return true;
}

/** 手上散件現在就能合的成裝（每件單獨判斷），依平均名次排序 */
export function craftableNow(selected, recipes, itemStats = []) {
  const avg = new Map(itemStats.map((i) => [i.name, i.avgPlace ?? 9]));
  return Object.entries(recipes)
    .filter(([, from]) => take(toBag(selected), from))
    .map(([name, from]) => ({ name, from, avgPlace: avg.get(name) ?? null }))
    .sort((a, b) => (a.avgPlace ?? 9) - (b.avgPlace ?? 9));
}

/**
 * 推薦陣容：看每個陣容主力需要的成裝，用手上散件依序能合出幾件。
 * 分數 = 合得出的件數 + 已經有一半材料的件數 × 0.3，同分看平均名次。
 */
export function recommendComps(selected, comps, recipes, limit = 6) {
  if (!selected.length) return [];
  const scored = comps.map((c) => {
    const bag = toBag(selected);
    const wanted = c.carries.flatMap((x) => x.items.map((item) => ({ unit: x.unit, item }))).filter((w) => recipes[w.item]);
    const made = [];
    const rest = [];
    for (const w of wanted) (take(bag, recipes[w.item]) ? made : rest).push(w);
    const half = rest.filter((w) => recipes[w.item].some((p) => (bag.get(p) || 0) > 0));
    return { comp: c, made, half, score: made.length + half.length * 0.3 };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || (a.comp.avgPlace ?? 9) - (b.comp.avgPlace ?? 9))
    .slice(0, limit);
}

/** 英雄索引：每位英雄出現的陣容、出裝、費用 */
export function heroIndex(comps, builds, details) {
  const map = new Map();
  const get = (name) => {
    if (!map.has(name)) map.set(name, { name, cost: details?.champions?.[name]?.cost || 0, comps: [], carryIn: 0, builds: [] });
    return map.get(name);
  };
  for (const c of comps) {
    const carries = new Set(c.carries.map((x) => x.unit));
    for (const u of c.units) {
      const h = get(u);
      h.comps.push({ name: c.name, tier: c.tier, avgPlace: c.avgPlace, rank: c.rank, carry: carries.has(u) });
      if (carries.has(u)) h.carryIn++;
    }
  }
  for (const b of builds) get(b.unit).builds = b.builds;
  // 沒出現在熱門陣容的英雄也要列出來（例如 7 費英雄）
  for (const name of Object.keys(details?.champions || {})) get(name);
  return [...map.values()].sort((a, b) => a.cost - b.cost || b.comps.length - a.comps.length || a.name.localeCompare(b.name, 'zh-Hant'));
}

// ---------- 自創陣容（排列組合） ----------

// 羈絆門檻的顏色等級（OP.GG style：1 銅、2 銀、3 金、4 稜彩/彩、5 傳說）
const STYLE_VALUE = { 0: 0, 1: 1, 2: 2.6, 3: 5, 4: 7.5, 5: 9 };

// 每個羈絆排序好的門檻只算一次（排列組合時這個函式會被呼叫上萬次）
const levelCache = new WeakMap();
function sortedLevels(traits, name) {
  let m = levelCache.get(traits);
  if (!m) levelCache.set(traits, (m = new Map()));
  if (!m.has(name)) {
    const lv = traits[name]?.levels;
    m.set(name, Array.isArray(lv) ? lv.slice().sort((a, b) => a.count - b.count) : []);
  }
  return m.get(name);
}

/** 計算一組英雄啟動的羈絆 */
export function activeTraits(units, champs, traits) {
  const count = new Map();
  for (const u of units) for (const t of champs[u]?.traits || []) count.set(t, (count.get(t) || 0) + 1);
  const out = [];
  for (const [name, n] of count) {
    const levels = sortedLevels(traits, name);
    if (!levels.length) { // 沒有門檻資料的通常是英雄專屬羈絆，上場就啟動
      out.push({ name, count: n, active: { count: 1, style: 0, unique: true }, next: null, style: 0, unique: true });
      continue;
    }
    let active = null;
    let next = null;
    for (const l of levels) {
      if (n >= l.count) active = l;
      else if (!next) next = l;
    }
    out.push({ name, count: n, active, next, style: active?.style || 0 });
  }
  return out.sort((a, b) => b.style - a.style || b.count - a.count);
}

/** 每位英雄的強度分數：依 OP.GG 陣容資料，出現在越好的陣容、越常當主力，分數越高（0~1） */
export function unitStrength(comps) {
  const acc = new Map();
  for (const c of comps) {
    const w = Math.log10((c.games || 100) + 10);
    const carries = new Set(c.carries.map((x) => x.unit));
    for (const u of c.units) {
      const a = acc.get(u) || { sum: 0, w: 0, carry: 0 };
      a.sum += (c.avgPlace ?? 4.5) * w;
      a.w += w;
      if (carries.has(u)) a.carry += 1;
      acc.set(u, a);
    }
  }
  const out = {};
  for (const [u, a] of acc) {
    const avg = a.sum / a.w; // 越低越好，約 3.8~5
    out[u] = Math.max(0, Math.min(1, (5 - avg) / 1.2)) + Math.min(0.3, a.carry * 0.05);
  }
  return out;
}

function scoreBoard(units, ctx) {
  let score = 0;
  const values = [];
  for (const t of activeTraits(units, ctx.champs, ctx.traits)) {
    if (!t.active) {
      score -= 0.25 * t.count; // 沒開的羈絆算浪費
      continue;
    }
    if (t.unique) { score += 0.3; continue; }
    // 剛好卡在門檻最好，多出來的人沒有加成
    values.push((STYLE_VALUE[t.style] ?? t.style) - 0.3 * (t.count - t.active.count));
  }
  // 羈絆越多加成遞減：鼓勵一個深羈絆搭配幾個小羈絆，而不是什麼都開 2
  values.sort((a, b) => b - a).forEach((v, i) => { score += v * ctx.decay ** i; });
  for (const u of units) {
    score += (ctx.strength[u] ?? 0.15) * ctx.strengthWeight;
    if (ctx.keep?.has(u)) score += ctx.keepBonus || 0;
    if (ctx.champs[u]?.unlock && !ctx.anchors?.has(u)) score -= ctx.unlockPenalty;
  }
  return score;
}

/**
 * 用 beam search 找羈絆最好的組合。
 * @param {object} opt
 *   size 人口、anchors 一定要放的英雄、pool 可選的英雄、champs/traits 資料、strength 強度分數
 *   allowUnlock 是否可用需解鎖英雄、maxCost 費用上限、keep 想保留的英雄（過渡用）
 */
export function searchBoards(opt) {
  const {
    size, anchors = [], champs, traits, strength = {}, allowUnlock = false, maxCost = 99,
    keep = null, keepBonus = 0, beam = 60, results = 8, strengthWeight = 2, decay = 0.72, extra = null, wide = false,
  } = opt;
  const ctx = { champs, traits, strength, strengthWeight, keep, keepBonus, decay, anchors: new Set(anchors), unlockPenalty: allowUnlock ? 0.4 : 99 };
  const pool = (opt.pool || Object.keys(champs)).filter((u) => champs[u]?.traits?.length
    && (champs[u].cost || 1) <= maxCost && (allowUnlock || !champs[u].unlock || anchors.includes(u)));
  let states = [{ units: [...new Set(anchors)].filter((u) => champs[u]), score: 0 }];
  states[0].score = scoreBoard(states[0].units, ctx) + (extra ? extra(states[0].units) : 0);
  while (states[0].units.length < size) {
    const next = new Map();
    for (const s of states) {
      const have = new Set(s.units);
      const traitsHave = new Set(s.units.flatMap((u) => champs[u].traits));
      // 優先考慮和現有羈絆有關的英雄；盤面還空的時候全部都考慮
      let cands = pool.filter((u) => !have.has(u) && (wide || traitsHave.size === 0 || champs[u].traits.some((t) => traitsHave.has(t)) || (strength[u] ?? 0) > 0.5 || keep?.has(u)));
      // 相關英雄用完時改成全部考慮，避免盤面湊不滿人口
      if (!cands.length) cands = pool.filter((u) => !have.has(u));
      for (const u of cands) {
        const units = [...s.units, u].sort();
        const key = units.join('|');
        if (next.has(key)) continue;
        next.set(key, { units, score: scoreBoard(units, ctx) + (extra ? extra(units) : 0) });
      }
    }
    if (!next.size) break;
    states = [...next.values()].sort((a, b) => b.score - a.score).slice(0, beam);
  }
  // 去掉太相似的（只差 1 個英雄）
  const picked = [];
  for (const s of states) {
    if (picked.every((p) => s.units.filter((u) => !p.units.includes(u)).length >= 2)) picked.push(s);
    if (picked.length >= results) break;
  }
  return picked.map((s) => ({ ...s, traits: activeTraits(s.units, champs, traits) }));
}

/** 和 OP.GG 現有陣容比對：重疊最多的那個 */
export function closestComp(units, comps) {
  let best = null;
  for (const c of comps) {
    const overlap = c.units.filter((u) => units.includes(u)).length;
    if (!best || overlap > best.overlap) best = { comp: c, overlap };
  }
  return best;
}

// 各人口通常能買到的最高費用
const COST_CAP = { 3: 2, 4: 2, 5: 3, 6: 3, 7: 4, 8: 4, 9: 5, 10: 7 };

/**
 * 把 OP.GG 的解鎖條件文字轉成可以在盤面上檢查的條件。
 * 回傳 { level, checks: [{ kind, ... }], manual: [文字] }
 *   kind 'traitsActive'：啟動 N 項以上非唯一羈絆
 *   kind 'traitUnits'：場上 N 名不同的某些羈絆英雄
 *   kind 'traitOn'：場上要有某羈絆的英雄（並盡量啟動）
 *   kind 'unitOn'：場上要有某位英雄（例如 2 星安妮）
 * 盤面無法判斷的部分（道具、金錢、擊殺數…）放在 manual，只顯示文字。
 */
export function parseUnlock(lines, champs, traits, self = '') {
  const out = { level: 0, checks: [], manual: [] };
  if (!Array.isArray(lines)) return out;
  const traitNames = Object.keys(traits).sort((a, b) => b.length - a.length);
  const champNames = Object.keys(champs).filter((n) => n !== self).sort((a, b) => b.length - a.length);
  const found = (text, names) => {
    const hit = [];
    let rest = text;
    for (const n of names) if (rest.includes(n)) { hit.push(n); rest = rest.split(n).join('\u0000'); }
    return hit;
  };
  // 一筆資料可能用換行串了好幾個條件，拆開來各自判斷
  for (const text of lines.flatMap((l) => String(l).split(/\n+/)).map((t) => t.trim()).filter(Boolean)) {
    const lv = text.match(/解鎖等級[:：]\s*(\d+)/);
    if (lv) { out.level = Number(lv[1]); continue; }
    const lvAbove = text.match(/等級\s*(\d+)\s*以上/); // 例如「在等級8以上時連贏4場戰鬥」
    if (lvAbove) out.level = Math.max(out.level, Number(lvAbove[1]));
    const act = text.match(/啟動\s*(\d+)\s*項以上(?:非唯一)?特性/);
    if (act) { out.checks.push({ kind: 'traitsActive', count: Number(act[1]), text }); continue; }
    const ts = found(text, traitNames);
    const cs = found(text, champNames);
    const cnt = text.match(/(\d+)\s*(?:名|個|位)(?:不同|不重複)/);
    if (cnt && ts.length) { out.checks.push({ kind: 'traitUnits', count: Number(cnt[1]), traits: ts, text }); continue; }
    if (cs.length) { out.checks.push({ kind: 'unitOn', units: cs, text }); continue; }
    if (ts.length) { out.checks.push({ kind: 'traitOn', traits: ts, text }); continue; }
    out.manual.push(text);
  }
  return out;
}

/** 檢查盤面達成解鎖條件的程度：回傳 0~1（1 = 盤面部分全部達成） */
export function unlockProgress(units, req, champs, traits) {
  if (!req?.checks?.length) return 1;
  let sum = 0;
  for (const c of req.checks) {
    if (c.kind === 'traitsActive') {
      const n = activeTraits(units, champs, traits).filter((t) => t.active && !t.unique).length;
      sum += Math.min(1, n / c.count);
    } else if (c.kind === 'traitUnits') {
      const n = units.filter((u) => (champs[u]?.traits || []).some((t) => c.traits.includes(t))).length;
      sum += Math.min(1, n / c.count);
    } else if (c.kind === 'unitOn') {
      sum += c.units.some((u) => units.includes(u)) ? 1 : 0;
    } else if (c.kind === 'traitOn') {
      const at = activeTraits(units, champs, traits).filter((t) => c.traits.includes(t.name));
      sum += at.length ? 1 : 0; // 場上有這個羈絆的英雄就算達成
    }
  }
  return sum / req.checks.length;
}

/** 挑過渡的人口：從 4 開始，加入解鎖需要的人口，中間差太多再補一站 */
function pickSteps(finalSize, unlockSizes) {
  const set = new Set([4, ...unlockSizes.filter((n) => n >= 3 && n <= finalSize)]);
  const sorted = () => [...set].filter((n) => n < finalSize || unlockSizes.includes(n)).sort((a, b) => a - b);
  for (let guard = 0; guard < 4; guard++) {
    const list = [...sorted(), finalSize];
    let added = false;
    for (let i = 0; i < list.length - 1; i++) {
      if (list[i + 1] - list[i] > 2) { set.add(list[i] + 2); added = true; break; }
    }
    if (!added) break;
  }
  return sorted();
}

/**
 * 過渡陣容：從大成陣容往回推每個階段該怎麼排。
 * 大成裡有需要解鎖的英雄時，會多一站「解鎖陣容」：在需要的等級湊出解鎖條件，
 * 解鎖後再換成大成。人口依解鎖條件彈性調整（不固定 4／6／8）。
 */
// 過渡方案：平衡、穩血（每站盡量強）、省錢（盡早買大成棋子、少換棋）
export const EVO_STYLES = {
  balanced: { keepBonus: 1.6, strengthWeight: 0.6, prevBonus: 0.5 },
  strong: { keepBonus: 0.7, strengthWeight: 1.5, prevBonus: 0.3 },
  econ: { keepBonus: 4, strengthWeight: 0.3, prevBonus: 2.5 },
};

export function transitions(finalUnits, opt) {
  const { champs, traits, strength = {} } = opt;
  const style = EVO_STYLES[opt.style] || EVO_STYLES.balanced;
  let prev = new Set(); // 上一站的棋子：留著不換比較省
  const finalSet = new Set(finalUnits);
  const finalSize = finalUnits.length;
  // 大成裡需要解鎖的英雄
  const locks = finalUnits.filter((u) => champs[u]?.unlock).map((u) => {
    const req = parseUnlock(champs[u].unlock, champs, traits, u);
    const need = req.checks.reduce((m, c) => Math.max(m, c.kind === 'traitUnits' ? c.count : c.kind === 'traitsActive' ? Math.ceil(c.count * 0.9) : 1), 0);
    const size = Math.min(finalSize, Math.max(req.level || 0, need, 4));
    return { unit: u, req, size };
  });
  const steps = opt.steps || pickSteps(finalSize, locks.map((l) => l.size));
  const out = [];
  const unlocked = new Set(); // 前面階段已解鎖的英雄，後面可以使用
  for (const n of steps) {
    const cap = COST_CAP[n] ?? 5;
    const here = locks.filter((l) => l.size === n && !unlocked.has(l.unit));
    // 這一站可用的英雄：一般英雄 + 已解鎖的大成英雄
    const pool = Object.keys(champs).filter((u) => !champs[u].unlock || unlocked.has(u));
    const base = {
      size: n, champs, traits, strength, pool, allowUnlock: true, maxCost: here.length ? Math.max(cap, 5) : cap,
      keep: finalSet, keepBonus: style.keepBonus, beam: 40, results: 1, strengthWeight: style.strengthWeight,
    };
    const stay = (units) => style.prevBonus * units.filter((u) => prev.has(u)).length;
    if (here.length) {
      // 解鎖站：分數加上解鎖條件達成度，達成越多越好
      const reqs = here.map((l) => l.req);
      const wide = reqs.some((r) => r.checks.some((c) => c.kind === 'traitsActive')); // 要開很多羈絆時考慮所有英雄
      const progress = (units) => reqs.reduce((m, r) => Math.min(m, unlockProgress(units, r, champs, traits)), 1);
      const run = (w, extraOpt) => searchBoards({ ...base, wide, ...extraOpt, extra: (units) => stay(units) + reqs.reduce((sum, r) => sum + w * unlockProgress(units, r, champs, traits), 0) })[0];
      let best = run(12, { beam: wide ? 80 : 60 });
      // 沒完全達成時，放寬「留大成英雄」與強度的權重再找一次，以解鎖為優先
      if (best && progress(best.units) < 1) {
        const alt = run(40, { beam: wide ? 200 : 100, strengthWeight: 0.1, keepBonus: Math.min(0.4 * style.keepBonus / 1.6, style.keepBonus) });
        if (alt && progress(alt.units) > progress(best.units)) best = alt;
      }
      if (best) {
        const unlocks = here.map((l) => ({ unit: l.unit, level: l.req.level, text: champs[l.unit].unlock.flatMap((x) => String(x).split(/\n+/)).map((t) => t.trim()).filter(Boolean), progress: unlockProgress(best.units, l.req, champs, traits), manual: l.req.manual }));
        out.push({ size: n, maxCost: base.maxCost, units: best.units, traits: best.traits, keep: best.units.filter((u) => finalSet.has(u)), unlocks });
        prev = new Set(best.units);
      }
      here.forEach((l) => unlocked.add(l.unit));
      continue;
    }
    if (n >= finalSize) continue;
    const [best] = searchBoards({ ...base, extra: prev.size ? stay : null });
    if (best) {
      out.push({ size: n, maxCost: cap, units: best.units, traits: best.traits, keep: best.units.filter((u) => finalSet.has(u)) });
      prev = new Set(best.units);
    }
  }
  out.push({ size: finalSize, maxCost: null, units: finalUnits, traits: activeTraits(finalUnits, champs, traits), keep: finalUnits, final: true });
  // 每一站相對上一站：要買進、要賣掉的棋子
  out.forEach((st, i) => {
    const before = new Set(i ? out[i - 1].units : []);
    st.buy = st.units.filter((u) => !before.has(u));
    st.sell = i ? out[i - 1].units.filter((u) => !st.units.includes(u)) : [];
  });
  return out;
}

/**
 * 自創陣容：以每個羈絆為核心各跑一次排列組合，再挑分數高、彼此差異大的組合。
 * 回傳的每個結果帶 core（核心羈絆名稱）。
 */
export function generateComps(opt) {
  const { champs, traits, strength = {}, size = 8, anchors = [], allowUnlock = false, results = 6 } = opt;
  const usable = (u) => champs[u]?.traits?.length && (allowUnlock || !champs[u].unlock || anchors.includes(u));
  const anchorTraits = new Set(anchors.flatMap((u) => champs[u]?.traits || []));
  const out = [];
  for (const [name, t] of Object.entries(traits)) {
    const levels = (t.levels || []).slice().sort((a, b) => a.count - b.count);
    if (levels.length < 2) continue;
    // 指定英雄時，只用和指定英雄有關的羈絆當核心（另外保留幾個最強的羈絆）
    const members = Object.keys(champs).filter((u) => champs[u].traits?.includes(name) && usable(u))
      .sort((a, b) => (strength[b] ?? 0) - (strength[a] ?? 0));
    const target = levels.filter((l) => l.count <= Math.min(size - anchors.length + members.filter((m) => anchors.includes(m)).length, members.length)).pop();
    if (!target || target.count < 2) continue;
    if (anchors.length && !anchorTraits.has(name) && target.count < 4) continue;
    const seed = [...new Set([...anchors, ...members.filter((m) => !anchors.includes(m)).slice(0, Math.max(0, target.count - members.filter((m) => anchors.includes(m)).length))])];
    if (seed.length > size) continue;
    const [best] = searchBoards({ ...opt, size, anchors: seed, allowUnlock, beam: 24, results: 1 });
    if (best) {
      // 回報時只把使用者指定的英雄當作 anchor
      best.core = name;
      out.push(best);
    }
  }
  out.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const s of out) {
    if (picked.every((p) => s.units.filter((u) => !p.units.includes(u)).length >= 3)) picked.push(s);
    if (picked.length >= results) break;
  }
  return picked;
}

// ---------- 陣容規劃器 ----------

export const MAX_ITEMS = 3;
const STAR_COPIES = { 1: 1, 2: 3, 3: 9 };

/** 徽章（紋章）給的羈絆：「重裝戰士徽章」→「重裝戰士」，只認資料裡真的有的羈絆 */
export function emblemTrait(item, traits) {
  const m = /^(.+?)(徽章|紋章)$/.exec(String(item || ''));
  return m && traits?.[m[1]] ? m[1] : null;
}

/**
 * 規劃器的羈絆：同名英雄只算一次；徽章會替持有者加上羈絆（已經有的不重複算）
 * units: [{ name, items }]
 */
export function plannerTraits(units, champs, traits) {
  const merged = {};
  for (const u of units) {
    const base = champs[u.name]?.traits || [];
    const set = new Set([...(merged[u.name]?.traits || base)]);
    for (const it of u.items || []) {
      const t = emblemTrait(it, traits);
      if (t) set.add(t);
    }
    merged[u.name] = { traits: [...set] };
  }
  return activeTraits(Object.keys(merged), merged, traits);
}

/** 升到這個星級要花的金幣（1 星 1 隻、2 星 3 隻、3 星 9 隻） */
export function planCost(units, champs) {
  return units.reduce((s, u) => s + (champs[u.name]?.cost || 0) * (STAR_COPIES[u.star] || 1), 0);
}

/** 棋盤上第一個空格：從前排開始，中間優先 */
export function firstEmptyHex(units) {
  const used = new Set(units.map((u) => `${u.x},${u.y}`));
  for (const y of [4, 3, 2, 1]) for (const x of [4, 3, 5, 2, 6, 1, 7]) if (!used.has(`${x},${y}`)) return { x, y };
  return null;
}

/** 把熱門陣容（推薦站位＋完整出裝）轉成規劃器格式，沒有站位資料的自動排位 */
export function planFromComp(comp) {
  const lineup = comp.lineup?.length ? comp.lineup
    : comp.units.map((name) => ({ name, star: 1, items: comp.carries.find((c) => c.unit === name)?.items || [] }));
  const spots = new Map((comp.board?.units || []).map((u) => [u.name, u]));
  const out = [];
  for (const u of lineup) {
    const pos = spots.get(u.name);
    spots.delete(u.name);
    const at = pos && !out.some((o) => o.x === pos.x && o.y === pos.y) ? pos : firstEmptyHex(out);
    if (!at) break;
    out.push({ name: u.name, star: Math.min(Math.max(u.star || 1, 1), 3), items: (u.items || []).slice(0, MAX_ITEMS), x: at.x, y: at.y });
  }
  return out;
}

/** 檢查讀進來的規劃（localStorage、舊版資料）格式，壞掉的格子丟掉 */
export function sanitizePlan(units) {
  if (!Array.isArray(units)) return [];
  const seen = new Set();
  return units.filter((u) => {
    if (!u || typeof u.name !== 'string' || !(u.x >= 1 && u.x <= 7 && u.y >= 1 && u.y <= 4)) return false;
    const k = `${u.x},${u.y}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).map((u) => ({
    name: u.name, x: u.x | 0, y: u.y | 0,
    star: [1, 2, 3].includes(u.star) ? u.star : 1,
    items: Array.isArray(u.items) ? u.items.filter((i) => typeof i === 'string').slice(0, MAX_ITEMS) : [],
  }));
}

// ---------- 海克斯三選一助手 ----------

const AUG_TIER = { OP: 10, S: 8, A: 6, B: 4, C: 2, D: 1 };

/**
 * 依 OP.GG 評級＋和目前陣容的關聯，替手上的 2~3 個海克斯排名並說明理由
 * opt: { augments: [{name,tier,rarity}], descs: {name: {desc}}, champs, traits,
 *        comp: { units: [名稱], items: {英雄: [裝備]}, reroll } | null }
 */
export function adviseAugments(picks, opt) {
  const { augments = [], descs = {}, champs = {}, traits = {}, comp = null } = opt;
  const traitNames = Object.keys(traits);
  let compTraits = new Map();
  if (comp?.units?.length) {
    const list = plannerTraits(comp.units.map((name) => ({ name, items: comp.items?.[name] || [] })), champs, traits);
    compTraits = new Map(list.map((t) => [t.name, t]));
  }
  const units = new Set(comp?.units || []);
  return picks.map((name) => {
    const a = augments.find((x) => x.name === name) || { name };
    const text = `${name}\n${descs[name]?.desc || ''}`;
    const reasons = [];
    let score = AUG_TIER[a.tier] ?? 3;
    reasons.push(a.tier ? `OP.GG 評級 ${a.tier}` : '沒有評級資料');
    if (comp?.units?.length) {
      const named = traitNames.filter((t) => text.includes(t));
      const mine = named.filter((t) => compTraits.has(t));
      for (const t of mine) {
        const info = compTraits.get(t);
        const bonus = info.active ? 4 + Math.min(info.active.style || 0, 3) : 2;
        score += bonus;
        reasons.push(info.active ? `強化你已啟動的「${t}」（${info.count} 隻）` : `你的陣容有 ${info.count} 隻「${t}」，再補就能啟動`);
      }
      if (named.length && !mine.length) {
        score -= 5;
        reasons.push(`需要「${named.slice(0, 2).join('、')}」，你的陣容沒有`);
      }
      const heroes = [...units].filter((u) => text.includes(u));
      if (heroes.length) { score += 3; reasons.push(`跟你的 ${heroes.slice(0, 2).join('、')} 有關`); }
      if (comp.reroll && /3星|三星|重抽|刷新|複製/.test(text)) { score += 2; reasons.push('適合重抽陣容'); }
      if (!comp.reroll && /經驗|等級|升級/.test(text)) { score += 1; reasons.push('幫助升人口'); }
    }
    return { name, tier: a.tier || null, rarity: a.rarity || null, score, reasons };
  }).sort((x, y) => y.score - x.score);
}
