// 暫時性診斷：找羈絆資料與解鎖條件的格式
import { unescapePayload } from '../lib/opgg-html.mjs';
const UA = 'Hextatic-TFT-Helper/1.0 (open-source TFT guide widget)';
for (const u of ['https://op.gg/zh-tw/tft/meta-trends/comps', 'https://op.gg/zh-tw/tft/set/19']) {
  const t = unescapePayload(await (await fetch(u, { headers: { 'User-Agent': UA } })).text());
  console.log('==', u, t.length);
  const i = t.indexOf('"style":');
  if (i > 0) {
    const s = t.lastIndexOf('{"key":"', i - 1500 > 0 ? t.indexOf('{"key":"', i - 1500) : i);
    console.log('TRAIT', t.slice(Math.max(0, i - 1500), i + 1500).replace(/\s+/g, ' '));
  }
  let k = 0; let n = 0;
  while ((k = t.indexOf('unlock', k + 1)) !== -1 && n < 4) { console.log('UNLOCK', t.slice(Math.max(0, k - 300), k + 400).replace(/\s+/g, ' ')); n++; }
  const a = t.indexOf('"key":"DA_Ashe19"');
  console.log('ASHE', t.slice(a - 10, a + 1800).replace(/\s+/g, ' '));
  await new Promise((r) => setTimeout(r, 1000));
}
