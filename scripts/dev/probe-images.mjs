// 暫時性診斷：看 OP.GG 頁面上的圖片網址格式
const UA = 'Hextatic-TFT-Helper/1.0 (open-source TFT guide widget)';
for (const u of ['https://op.gg/zh-tw/tft/meta-trends/comps', 'https://op.gg/zh-tw/tft/meta-trends/augments', 'https://op.gg/zh-tw/tft/meta-trends/item']) {
  const html = await (await fetch(u, { headers: { 'User-Agent': UA } })).text();
  console.log('==', u, html.length);
  const imgs = [...html.matchAll(/<img[^>]*>/g)].map((m) => m[0]);
  console.log('img tags', imgs.length);
  for (const t of imgs.slice(0, 25)) console.log(t.slice(0, 300));
  const urls = [...new Set([...html.matchAll(/https?:\/\/[^"'\s)\\]+\.(?:png|webp|jpg)/g)].map((m) => m[0]))];
  console.log('image urls', urls.length);
  console.log(urls.filter((x) => /champ|item|augment|tft/i.test(x)).slice(0, 40).join('\n'));
  await new Promise((r) => setTimeout(r, 1000));
}
