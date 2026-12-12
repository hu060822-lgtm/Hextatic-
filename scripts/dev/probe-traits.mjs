// 暫時性診斷：tables 的結構
import { extractTables } from '../lib/opgg-html.mjs';
const UA = 'Hextatic-TFT-Helper/1.0 (open-source TFT guide widget)';
const html = await (await fetch('https://op.gg/zh-tw/tft/meta-trends/comps', { headers: { 'User-Agent': UA } })).text();
const t = extractTables(html);
if (!t) { console.log('NO TABLES'); process.exit(0); }
console.log('KEYS', Object.keys(t).map((k) => `${k}:${Array.isArray(t[k]) ? t[k].length : typeof t[k]}`).join(' '));
for (const k of Object.keys(t)) {
  if (k === 'champions') continue;
  const v = Array.isArray(t[k]) ? t[k][0] : t[k];
  console.log('SAMPLE', k, JSON.stringify(v).slice(0, 1500));
}
const ch = t.champions;
console.log('CHAMP', JSON.stringify({ ...ch[0], ability: undefined }).slice(0, 800));
console.log('UNLOCKS', ch.filter((c) => c.unlock).length, '/', ch.length, JSON.stringify(ch.filter((c) => c.unlock).slice(0, 5).map((c) => [c.name, c.cost, c.unlock])));
console.log('COSTS', JSON.stringify(ch.reduce((m, c) => ((m[c.cost] = (m[c.cost] || 0) + 1), m), {})));
