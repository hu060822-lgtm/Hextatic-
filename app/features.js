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
  return [...map.values()].sort((a, b) => a.cost - b.cost || b.comps.length - a.comps.length || a.name.localeCompare(b.name, 'zh-Hant'));
}

// ---------- 自創陣容（排列組合） ----------

// 羈絆門檻的顏色等級（OP.GG style：1 銅、2 銀、3 金、4 稜彩/彩、5 傳說）
const STYLE_VALUE = { 0: 0, 1: 1, 2: 2.6, 3: 5, 4: 7.5, 5: 9 };

/** 計算一組英雄啟動的羈絆 */
export function activeTraits(units, champs, traits) {
  const count = new Map();
  for (const u of units) for (const t of champs[u]?.traits || []) count.set(t, (count.get(t) || 0) + 1);
  const out = [];
  for (const [name, n] of count) {
    const levels = (traits[name]?.levels || []).slice().sort((a, b) => a.count - b.count);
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
    keep = null, keepBonus = 0, beam = 60, results = 8, strengthWeight = 2, decay = 0.72,
  } = opt;
  const ctx = { champs, traits, strength, strengthWeight, keep, keepBonus, decay, anchors: new Set(anchors), unlockPenalty: allowUnlock ? 0.4 : 99 };
  const pool = (opt.pool || Object.keys(champs)).filter((u) => champs[u]?.traits?.length
    && (champs[u].cost || 1) <= maxCost && (allowUnlock || !champs[u].unlock || anchors.includes(u)));
  let states = [{ units: [...new Set(anchors)].filter((u) => champs[u]), score: 0 }];
  states[0].score = scoreBoard(states[0].units, ctx);
  while (states[0].units.length < size) {
    const next = new Map();
    for (const s of states) {
      const have = new Set(s.units);
      const traitsHave = new Set(s.units.flatMap((u) => champs[u].traits));
      // 優先考慮和現有羈絆有關的英雄；盤面還空的時候全部都考慮
      const cands = pool.filter((u) => !have.has(u) && (traitsHave.size === 0 || champs[u].traits.some((t) => traitsHave.has(t)) || (strength[u] ?? 0) > 0.5 || keep?.has(u)));
      for (const u of cands) {
        const units = [...s.units, u].sort();
        const key = units.join('|');
        if (next.has(key)) continue;
        next.set(key, { units, score: scoreBoard(units, ctx) });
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

/** 過渡陣容：從大成陣容往回推 4、6、8 人口該怎麼排 */
export function transitions(finalUnits, opt) {
  const { champs, traits, strength = {}, steps = [4, 6, 8] } = opt;
  const finalSet = new Set(finalUnits);
  const out = [];
  for (const n of steps.filter((x) => x < finalUnits.length)) {
    const cap = COST_CAP[n] ?? 5;
    const [best] = searchBoards({
      size: n, champs, traits, strength, maxCost: cap, allowUnlock: false,
      keep: finalSet, keepBonus: 1.6, beam: 40, results: 1, strengthWeight: 0.6,
    });
    if (best) out.push({ size: n, maxCost: cap, units: best.units, traits: best.traits, keep: best.units.filter((u) => finalSet.has(u)) });
  }
  out.push({ size: finalUnits.length, maxCost: null, units: finalUnits, traits: activeTraits(finalUnits, champs, traits), keep: finalUnits });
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
