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
