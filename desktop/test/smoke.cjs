// Windows 實機冒煙測試：啟動打包好的 .exe，檢查視窗行為與介面，並輸出截圖
// 用法：node test/smoke.cjs <exe 路徑> <截圖資料夾>
const { _electron } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const [exe, outDir = 'shots'] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log(`${ok ? '✅' : '❌'} ${name}${extra ? `：${extra}` : ''}`); };

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const app = await _electron.launch({ executablePath: exe, timeout: 60000 });
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', (e) => errors.push(e.message));
  await win.waitForSelector('article.card', { timeout: 30000 });
  await win.waitForTimeout(2500); // 等圖片載入

  const bw = await app.evaluate(({ BrowserWindow, globalShortcut }) => {
    const w = BrowserWindow.getAllWindows()[0];
    return {
      top: w.isAlwaysOnTop(), opacity: w.getOpacity(), bounds: w.getBounds(), frame: w.isResizable(),
      hotkeys: ['CommandOrControl+Shift+T', 'CommandOrControl+Shift+X', 'CommandOrControl+Shift+Up', 'CommandOrControl+Shift+Down'].map((k) => globalShortcut.isRegistered(k)),
    };
  });
  check('視窗永遠置頂', bw.top);
  check('透明度設定', bw.opacity > 0.3 && bw.opacity <= 1, String(bw.opacity));
  check('全域快捷鍵已註冊', bw.hotkeys.every(Boolean), JSON.stringify(bw.hotkeys));
  check('視窗在螢幕內', bw.bounds.width >= 340 && bw.bounds.height >= 320, JSON.stringify(bw.bounds));

  const meta = await win.textContent('#meta');
  check('讀到攻略資料', /版本 \d/.test(meta), meta);
  const cards = await win.locator('article.card').count();
  check('陣容卡片', cards >= 3, `${cards} 張`);
  const imgs = await win.evaluate(() => {
    const all = [...document.querySelectorAll('#view img')];
    return { total: all.length, loaded: all.filter((i) => i.complete && i.naturalWidth > 0).length, sample: all.slice(0, 2).map((i) => i.src) };
  });
  check('英雄與裝備圖片載入', imgs.loaded > 0, `${imgs.loaded}/${imgs.total}，例：${imgs.sample.join(' ')}`);
  await win.screenshot({ path: path.join(outDir, '1-comps.png') });

  for (const [tab, file] of [['builds', '2-builds'], ['items', '3-items'], ['augments', '4-augments']]) {
    await win.click(`[data-tab=${tab}]`);
    await win.waitForTimeout(1500);
    const n = await win.locator('#view > *').count();
    check(`分頁「${tab}」有內容`, n > 0, `${n} 個區塊`);
    await win.screenshot({ path: path.join(outDir, `${file}.png`) });
  }
  // 海克斯說明可以點開
  const firstAug = win.locator('details.aug:not([data-nodesc]) summary').first();
  if (await firstAug.count()) {
    await firstAug.click();
    check('海克斯說明可展開', await win.locator('details.aug[open] p').count() > 0);
    await win.screenshot({ path: path.join(outDir, '5-augment-desc.png') });
  }

  // 透明度滑桿
  await win.click('[data-tab=comps]');
  await win.fill('#op', '60');
  await win.dispatchEvent('#op', 'input');
  await win.waitForTimeout(300);
  const op = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getOpacity());
  check('透明度滑桿可調整', Math.abs(op - 0.6) < 0.02, String(op));

  // 滑鼠穿透：開啟後再用 IPC 關閉
  await win.click('#ghost');
  await win.waitForTimeout(300);
  check('滑鼠穿透開啟', await win.evaluate(() => document.body.classList.contains('ghost')));
  await win.screenshot({ path: path.join(outDir, '6-clickthrough.png') });
  await win.evaluate(() => window.hextatic.control('clickThrough', false));
  await win.waitForTimeout(300);
  check('滑鼠穿透可關閉', !(await win.evaluate(() => document.body.classList.contains('ghost'))));

  // 搜尋
  await win.fill('#q', '無盡');
  await win.waitForTimeout(300);
  const found = await win.locator('article.card').count();
  check('搜尋裝備', found > 0 && found < cards, `${found} 張`);

  check('沒有頁面錯誤', errors.length === 0, errors.join(' | '));
  await app.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n結果：${results.length - failed}/${results.length} 通過`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('❌ 測試中斷：', e); process.exit(1); });
