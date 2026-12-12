// 暫時性診斷：看 OP.GG 頁面上的圖片和名稱怎麼對應
const UA = 'Hextatic-TFT-Helper/1.0 (open-source TFT guide widget)';
for (const [u, key] of [['https://op.gg/zh-tw/tft/meta-trends/comps', 'tiles/ashe.jpg'], ['https://op.gg/zh-tw/tft/meta-trends/augments', 'pandoras-items.jpg'], ['https://op.gg/zh-tw/tft/meta-trends/item', 'DA_InfinityEdge.png']]) {
  const html = await (await fetch(u, { headers: { 'User-Agent': UA } })).text();
  console.log('==', u);
  const imgs = [...html.matchAll(/<img[^>]*c-tft-api[^>]*>/g)].map((m) => m[0]);
  console.log('cdn img tags', imgs.length);
  for (const t of imgs.slice(0, 8)) console.log('TAG', t.slice(0, 400));
  let i = 0, n = 0;
  while ((i = html.indexOf(key, i + 1)) !== -1 && n < 3) { console.log('CTX', JSON.stringify(html.slice(Math.max(0, i - 400), i + 150))); n++; }
  await new Promise((r) => setTimeout(r, 1000));
}
