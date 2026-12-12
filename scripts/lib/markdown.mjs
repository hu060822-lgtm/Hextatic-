// 解析 OP.GG 提供的 .md 資料頁（純文字 markdown 表格）

/** 把一行 `| a | b |` 拆成儲存格 */
export function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

function isSeparator(line) {
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line.trim());
}

/**
 * 找出文件中的所有表格，並記下每個表格前最近的標題。
 * @returns {{heading: string, headings: string[], headers: string[], rows: string[][]}[]}
 */
export function parseTables(md) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const tables = [];
  const headingStack = []; // index = level - 1
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const h = /^(#{1,6})\s+(.*)$/.exec(line.trim());
    if (h) {
      const level = h[1].length;
      headingStack.length = level - 1;
      headingStack[level - 1] = h[2].trim();
      continue;
    }
    if (line.trim().startsWith('|') && i + 1 < lines.length && isSeparator(lines[i + 1])) {
      const headers = splitRow(line);
      const rows = [];
      let j = i + 2;
      while (j < lines.length && lines[j].trim().startsWith('|')) {
        rows.push(splitRow(lines[j]));
        j++;
      }
      const headings = headingStack.filter(Boolean);
      tables.push({ heading: headings[headings.length - 1] || '', headings, headers, rows });
      i = j - 1;
    }
  }
  return tables;
}

export function parseTitle(md) {
  const m = /^#\s+(.+)$/m.exec(md);
  return m ? m[1].trim() : '';
}

/** 從標題或內文抓出版本號，例如 19.1c */
export function parsePatch(md) {
  const title = parseTitle(md);
  const re = /(?<![\d.])(\d{1,2}\.\d{1,2}[a-z]?)(?![\d.])/i;
  const t = re.exec(title);
  if (t) return t[1];
  const body = /(?:patch|版本|版)\s*[:：]?\s*(\d{1,2}\.\d{1,2}[a-z]?)(?![\d.])/i.exec(md);
  if (body) return body[1];
  const body2 = /(\d{1,2}\.\d{1,2}[a-z]?)\s*(?:版本|版)/.exec(md);
  return body2 ? body2[1] : null;
}

export function parseSet(md) {
  const title = parseTitle(md);
  const m = /(?:set|棋組|賽季|sett|sæt)\s*(\d{1,2})/i.exec(title);
  return m ? Number(m[1]) : null;
}

/** "58.54%" -> 58.54；"65,006" -> 65006；無法解析回傳 null */
export function num(s) {
  if (s == null) return null;
  const n = Number(String(s).replace(/[,%\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** 依照標題關鍵字找欄位，找不到就用預設位置 */
export function columnIndex(headers, keywords, fallback) {
  const lower = headers.map((h) => h.toLowerCase());
  for (const kw of keywords) {
    const idx = lower.findIndex((h) => h.includes(kw.toLowerCase()));
    if (idx !== -1) return idx;
  }
  return fallback;
}

/**
 * 拆裝備清單：
 *   "鬼索的狂暴之刃、海妖之怒和無盡之刃" / "Infinity Edge, Last Whisper, and Deathblade"
 */
export function splitItems(text) {
  if (!text) return [];
  let s = text.trim();
  // 英文：逗號 + and
  if (/[a-z]/i.test(s) && !/[一-鿿]/.test(s)) {
    return s
      .split(/\s*,\s*(?:and\s+)?|\s+and\s+/i)
      .map((x) => x.trim())
      .filter(Boolean);
  }
  const parts = s.split(/[、，,]/).map((x) => x.trim()).filter(Boolean);
  if (parts.length) {
    const last = parts.pop();
    const k = last.lastIndexOf('和');
    if (k > 0 && k < last.length - 1) {
      parts.push(last.slice(0, k).trim(), last.slice(k + 1).trim());
    } else {
      parts.push(last);
    }
  }
  return parts.filter(Boolean);
}

/** "汎: A、B和C; 札克: D、E和F" -> [{unit:'汎', items:[...]}, ...] */
export function parseCarryItems(text) {
  if (!text) return [];
  return text
    .split(/\s*[;；]\s*/)
    .map((seg) => {
      const m = /^(.+?)\s*[:：]\s*(.+)$/.exec(seg.trim());
      if (!m) return null;
      return { unit: m[1].trim(), items: splitItems(m[2]) };
    })
    .filter(Boolean);
}

export function splitList(text) {
  if (!text) return [];
  return text.split(/\s*[,，、]\s*/).map((x) => x.trim()).filter(Boolean);
}
