// 從 OP.GG 網頁內嵌的資料（Next.js payload）取出英雄、裝備、海克斯的圖片與說明
//
// 網頁裡會有像這樣的物件（字串經過跳脫）：
//   {\"key\":\"DA_Ashe19\",\"name\":\"艾希\",\"imageUrl\":\"https://c-tft-api.op.gg/...\",\"cost\":2,...}

/** 把 payload 的跳脫字元還原成一般 JSON 文字 */
export function unescapePayload(html) {
  return html.replace(/\\\\/g, '\u0000').replace(/\\"/g, '"').replace(/\u0000/g, '\\');
}

/** 從 start（必須是 '{'）往後找出對應的 '}'，會略過字串內容 */
export function sliceObject(text, start, max = 20000) {
  let depth = 0;
  let inStr = false;
  for (let i = start; i < text.length && i - start < max; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

const KIND = [
  ['champion', /\/tft-champion\//],
  ['item', /\/tft-item\//],
  ['augment', /\/tft-augment\//],
];

export function cleanDescription(s) {
  if (!s) return '';
  return s
    .replace(/%i:[A-Za-z]+%/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * @returns {{champions: Object<string, object>, items: Object<string, object>, augments: Object<string, object>}}
 */
export function extractAssets(html) {
  const text = unescapePayload(html);
  const out = { champions: {}, items: {}, augments: {} };
  const re = /\{"key":"/g;
  let m;
  while ((m = re.exec(text))) {
    const raw = sliceObject(text, m.index);
    if (!raw) continue;
    let obj;
    try {
      obj = JSON.parse(raw);
    } catch {
      continue;
    }
    const image = obj.tileImageUrl || obj.imageUrl;
    if (!obj.name || typeof image !== 'string' || !image.includes('c-tft-api.op.gg')) continue;
    const kind = KIND.find(([, r]) => r.test(image))?.[0];
    if (!kind) continue;
    const bucket = kind === 'champion' ? out.champions : kind === 'item' ? out.items : out.augments;
    const prev = bucket[obj.name] || {};
    const entry = { ...prev, key: obj.key, image: prev.image || image };
    if (kind === 'champion' && Number.isFinite(obj.cost)) entry.cost = obj.cost;
    if (obj.description && !prev.desc) entry.desc = cleanDescription(obj.description);
    if (kind === 'augment' && obj.tier) entry.rarity = obj.tier;
    if (kind === 'item' && Array.isArray(obj.compositions) && obj.compositions.length) entry.from = obj.compositions;
    bucket[obj.name] = entry;
  }
  return out;
}

/** 合併多個頁面抓到的資料，前面的優先 */
export function mergeAssets(...list) {
  const out = { champions: {}, items: {}, augments: {} };
  for (const a of list) {
    for (const k of Object.keys(out)) {
      for (const [name, v] of Object.entries(a?.[k] || {})) {
        out[k][name] = { ...v, ...out[k][name] };
      }
    }
  }
  return out;
}

/** 取出頁面 payload 裡的 tables（champions、traits…），找不到回傳 null */
export function extractTables(html) {
  const text = unescapePayload(html);
  let i = text.indexOf('"tables":{');
  while (i !== -1) {
    const raw = sliceObject(text, i + '"tables":'.length, 5_000_000);
    if (raw) {
      try { return JSON.parse(raw); } catch { /* 換下一個 */ }
    }
    i = text.indexOf('"tables":{', i + 1);
  }
  return null;
}

/** 從 start（'{' 或 '['）往後找出對應的結尾，會略過字串內容 */
function sliceJson(text, start, max) {
  let depth = 0;
  let inStr = false;
  for (let i = start; i < text.length && i - start < max; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{' || ch === '[') depth++;
    else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/**
 * OP.GG 英雄頁（meta-trends/champion）的英雄清單：每位英雄直接帶羈絆名稱。
 * 回傳 [{ name, cost, traits: [{ name, unique }], unlock }]，找不到回傳 []
 */
export function extractChampionList(html) {
  const text = unescapePayload(html);
  let best = [];
  let i = text.indexOf('"champions":[{');
  while (i !== -1) {
    const raw = sliceJson(text, i + '"champions":'.length, 5_000_000);
    if (raw) {
      try {
        const arr = JSON.parse(raw);
        const list = arr.filter((c) => c?.name && Array.isArray(c.traits) && c.traits.some((t) => t?.name)).map((c) => ({
          name: c.name,
          cost: Number.isFinite(c.cost) ? c.cost : null,
          image: c.imageUrl || null,
          traits: c.traits.filter((t) => t?.name).map((t) => ({ name: t.name, unique: /UniqueTrait/i.test(t.key || ''), image: t.imageUrl || null })),
          unlock: Array.isArray(c.unlock) && c.unlock.length ? c.unlock : null,
        }));
        if (list.length > best.length) best = list;
      } catch { /* 換下一個 */ }
    }
    i = text.indexOf('"champions":[{', i + 1);
  }
  return best;
}

/** 找出含 tables 的 payload 物件（{ tables, value }），符合 test(value) 的第一個 */
export function extractPayload(html, test = () => true) {
  const text = unescapePayload(html);
  let i = text.indexOf('"tables":{');
  while (i !== -1) {
    // 往前找包住 "tables" 的那個 '{'
    let st = -1;
    let depth = 0;
    for (let k = i - 1; k >= 0; k--) {
      const c = text[k];
      if (c === '}' || c === ']') depth++;
      else if (c === '{' || c === '[') {
        if (depth === 0) { st = k; break; }
        depth--;
      }
    }
    if (st >= 0 && text[st] === '{') {
      const raw = sliceJson(text, st, 8_000_000);
      if (raw) {
        try {
          const o = JSON.parse(raw);
          if (o?.tables && o?.value && test(o.value)) return o;
        } catch { /* 換下一個 */ }
      }
    }
    i = text.indexOf('"tables":{', i + 1);
  }
  return null;
}

/** 陣容頁 payload → { 陣容名稱: { id, opTier, opRank, score, level, reroll, difficulty, top2, units:[{name,star,role,core,items}] } } */
export function compExtras(payload) {
  const out = {};
  if (!payload?.value?.comps) return out;
  const T = payload.tables;
  const champ = (i) => T.champions?.[i]?.name;
  const item = (i) => T.items?.[i]?.name;
  for (const c of payload.value.comps) {
    if (!c?.name) continue;
    (out[c.name] ||= []).push({
      id: c.id || null,
      opTier: c.integratedTier?.tier || null,
      opRank: c.integratedTier?.rank ?? null,
      score: Number.isFinite(c.stats?.score) ? c.stats.score : null,
      top2: Number.isFinite(c.stats?.top2Rate) ? Math.round(c.stats.top2Rate * 1000) / 10 : null,
      level: c.level || null,
      reroll: !!c.isReroll,
      difficulty: c.difficulty ?? null,
      units: (c.units || []).map((u) => ({
        name: champ(u.champion),
        star: u.star || 1,
        role: u.role || null,
        core: !!u.isCore,
        items: (u.items || []).map(item).filter(Boolean),
      })).filter((u) => u.name),
    });
  }
  return out;
}

/**
 * 幫統計陣容找對應的補充資料：名稱相同（忽略括號裡的「徽章」等說明）中，棋子重疊最多的那個；
 * 名稱對不上時，棋子幾乎一樣（最多差 1 隻）也算。
 */
export function matchExtra(comp, extras) {
  const strip = (n) => String(n).replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, '');
  const all = Object.entries(extras).flatMap(([name, arr]) => arr.map((x) => ({ name, x })));
  const overlap = (x) => x.units.filter((u) => comp.units.includes(u.name)).length;
  const ranked = all.map((e) => ({ ...e, ov: overlap(e.x), same: strip(e.name) === strip(comp.name) }))
    .sort((a, b) => b.same - a.same || b.ov - a.ov);
  const best = ranked[0];
  if (!best) return null;
  if (best.same && best.ov >= Math.min(comp.units.length, 4)) return best.x;
  const close = ranked.filter((e) => e.ov >= comp.units.length - 1).sort((a, b) => b.ov - a.ov)[0];
  return close ? close.x : null;
}

/**
 * 陣容詳細頁 → 推薦站位：在 buildUp 裡找和大成等級相同、棋子重疊最多（同分看場次）的盤面。
 * 回傳 { level, units:[{ name, x, y }] }；x 1~7、y 1~4（4 是最前排）
 */
export function extractBoard(html) {
  const p = extractPayload(html, (v) => Array.isArray(v.buildUp) && v.comp);
  if (!p) return null;
  const T = p.tables;
  const V = p.value;
  const final = new Set((V.comp.units || []).map((u) => u.champion));
  const level = V.comp.level || final.size;
  const boards = [V.late, ...(V.buildUp || [])].filter((b) => b?.units?.length && b.units.every((u) => u.cell));
  const pick = (lv) => boards.filter((b) => b.level === lv)
    .map((b) => ({ b, ov: b.units.filter((u) => final.has(u.champion)).length }))
    .sort((a, b) => b.ov - a.ov || (b.b.play || 0) - (a.b.play || 0))[0];
  const best = pick(level) || pick(level + 1) || pick(level - 1);
  if (!best || best.ov < Math.min(final.size, 4)) return null;
  return {
    level: best.b.level,
    units: best.b.units.map((u) => ({ name: T.champions?.[u.champion]?.name, x: u.cell.x, y: u.cell.y })).filter((u) => u.name),
  };
}

/** 菁英推薦頁 → [{ id, title, tier, opMark, reroll, damage, carry:{name,cost,traits}, coreItems:[名稱] }] */
export function extractElite(html) {
  const text = unescapePayload(html);
  // 道具代碼 → 名稱（頁面裡的 resolvedItems 與道具清單都有 key/name）
  const itemName = new Map();
  for (const m of text.matchAll(/\{"key":"(TFT_Item_[A-Za-z0-9_]+)","apiName":"[^"]*","name":"([^"]+)"/g)) itemName.set(m[1], m[2]);
  let best = [];
  let i = text.indexOf('"comps":[{"id":');
  while (i !== -1) {
    const raw = sliceJson(text, i + '"comps":'.length, 2_000_000);
    if (raw) {
      try {
        const arr = JSON.parse(raw).filter((c) => c?.title && c?.thumbnailChampion);
        if (arr.length > best.length) best = arr;
      } catch { /* 換下一個 */ }
    }
    i = text.indexOf('"comps":[{"id":', i + 1);
  }
  return best.map((c) => ({
    id: c.id,
    title: c.title,
    tier: c.tierLabel || c.tier || null,
    opMark: !!c.op_mark,
    reroll: !!c.is_reroll,
    damage: c.damage_type || null,
    carry: { name: c.thumbnailChampion.name, cost: c.thumbnailChampion.cost || null, traits: (c.thumbnailChampion.traits || []).map((t) => t.name).filter(Boolean) },
    coreItems: (c.core_items || []).map((k) => itemName.get(k) || null).filter(Boolean),
  }));
}
