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
