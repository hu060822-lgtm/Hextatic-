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

  for (const [tab, file] of [['items', '3-items'], ['augments', '4-augments']]) {
    await win.click(`[data-tab=${tab}]`);
    await win.waitForTimeout(1500);
    const n = await win.locator('#view > *').count();
    check(`分頁「${tab}」有內容`, n > 0, `${n} 個區塊`);
    await win.screenshot({ path: path.join(outDir, `${file}.png`) });
  }
  // 新功能：海克斯三選一助手（在海克斯分頁點「選」加入比較）
  await win.click('[data-tab=augments]');
  await win.waitForTimeout(500);
  for (const i of [0, 1, 2]) await win.locator('details.aug [data-aug-pick][aria-pressed="false"]').first().click();
  await win.waitForTimeout(300);
  const ranks = await win.locator('.aug-rank > li').count();
  check('海克斯三選一助手排出推薦', ranks === 3, `${ranks} 個`);
  check('點「選」不會展開說明', await win.locator('details.aug[open]').count() === 0);
  await win.locator('.aug-helper').screenshot({ path: path.join(outDir, '17-augment-pick.png') });
  await win.click('[data-aug-clear]');

  // 海克斯說明可以點開
  const firstAug = win.locator('details.aug:not([data-nodesc]) summary').first();
  if (await firstAug.count()) {
    await firstAug.click();
    check('海克斯說明可展開', await win.locator('details.aug[open] p').count() > 0);
    await win.screenshot({ path: path.join(outDir, '5-augment-desc.png') });
  }

  // 新功能：過渡陣容
  await win.click('[data-tab=comps]');
  await win.waitForTimeout(800);
  const evoBtn = win.locator('[data-evo]').first();
  if (await evoBtn.count()) {
    await evoBtn.click();
    await win.waitForSelector('.evo-step', { timeout: 15000 }).catch(() => {});
    const steps = await win.locator('.evo-step').count();
    check('過渡陣容', steps >= 3, `${steps} 階段`);
    await win.locator('article.card').first().screenshot({ path: path.join(outDir, '11-evolution.png') });
    await win.locator('[data-evo]').first().click();
    // 有需解鎖英雄的陣容：要出現解鎖站
    const lockedCard = win.locator('article.card:has(.unlocks)').first();
    if (await lockedCard.count()) {
      await lockedCard.locator('[data-evo]').click();
      await win.waitForSelector('.evo-step.unlock', { timeout: 20000 }).catch(() => {});
      const u = await win.locator('.unlock-step').count();
      check('解鎖站（依解鎖條件規劃）', u >= 1, `${u} 個解鎖條件`);
      await win.locator('article.card:has(.evo-step.unlock)').first().screenshot({ path: path.join(outDir, '14-unlock.png') });
      await win.locator('article.card:has(.evo-step.unlock) [data-evo]').first().click();
    }
  } else check('過渡陣容按鈕', false, '沒有羈絆資料');

  // 推薦站位與完整出裝、菁英推薦
  await win.click('[data-tab=comps]');
  await win.waitForTimeout(500);
  const setupBtn = win.locator('[data-setup]').first();
  if (await setupBtn.count()) {
    await setupBtn.click();
    await win.waitForTimeout(400);
    const hexes = await win.locator('.board .hex:not(.blank)').count();
    const rows = await win.locator('.lineup-row').count();
    check('推薦站位與完整出裝', hexes >= 4 || rows >= 2, `站位 ${hexes} 隻、出裝 ${rows} 位`);
    await win.locator('article.card:has(.setup)').first().screenshot({ path: path.join(outDir, '15-setup.png') });
    await win.locator('[data-setup]').first().click();
  } else console.log('⏭ 推薦站位與完整出裝：桌面版讀的是 GitHub 上的資料，新欄位要等合併後的資料更新才會出現，這次略過');
  const opN = await win.locator('.op-tier').count();
  if (opN) check('OP 評級', true, `${opN} 個陣容`); else console.log('⏭ OP 評級：遠端資料尚未更新，略過');
  const eliteN = await win.locator('.elite-card').count();
  if (eliteN) check('菁英推薦', true, `${eliteN} 個（已去重）`); else console.log('⏭ 菁英推薦：遠端資料尚未更新，略過');

  // 新功能：陣容規劃器（自己排英雄、星級、裝備，存檔）
  await win.click('[data-tab=planner]');
  await win.waitForSelector('.plan-picker', { timeout: 10000 }).catch(() => {});
  await win.selectOption('[data-plan-import]', { index: 1 }).catch(() => {});
  await win.waitForTimeout(500);
  const planUnits = await win.locator('.plan-hex:not(.blank)').count();
  check('規劃器：從熱門陣容匯入到棋盤', planUnits >= 5, `${planUnits} 隻`);
  await win.locator('[data-plan-add]').last().click();
  await win.click('[data-plan-star="3"]');
  await win.locator('[data-plan-item]:not([disabled])').first().click();
  const planOk = await win.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('planner') || '[]');
    const last = p[p.length - 1];
    return { n: p.length, star: last?.star, items: last?.items?.length };
  });
  check('規劃器：新增英雄、調星級、裝備', planOk.n === planUnits + 1 && planOk.star === 3 && planOk.items === 1, JSON.stringify(planOk));
  check('規劃器：羈絆計算', await win.locator('.plan-head .trait').count() > 0);
  await win.fill('#plan-name', '冒煙測試');
  await win.click('[data-plan-save]');
  check('規劃器：儲存陣容', await win.locator('.plan-row').count() >= 1);
  await win.screenshot({ path: path.join(outDir, '16-planner.png'), fullPage: true });

  // 新功能：陣容實驗室
  await win.click('[data-tab=lab]');
  await win.waitForTimeout(500);
  await win.click('[data-lab-go]');
  await win.waitForSelector('.lab-card', { timeout: 20000 }).catch(() => {});
  const labCards = await win.locator('.lab-card').count();
  check('陣容實驗室產生自創陣容', labCards >= 3, `${labCards} 組`);
  await win.screenshot({ path: path.join(outDir, '12-lab.png') });
  if (labCards) {
    await win.locator('.lab-card').first().scrollIntoViewIfNeeded();
    await win.locator('.lab-card').first().screenshot({ path: path.join(outDir, '13-lab-card.png') });
  }

  // 新功能：英雄頁
  await win.click('[data-tab=heroes]');
  await win.waitForTimeout(800);
  const heroes = await win.locator('.hero-tile').count();
  check('英雄列表', heroes > 10, `${heroes} 位`);
  await win.screenshot({ path: path.join(outDir, '7-heroes.png') });
  await win.locator('.hero-tile').first().click();
  await win.waitForTimeout(1200);
  check('英雄頁顯示出現的陣容', await win.locator('article.card').count() > 1);
  await win.screenshot({ path: path.join(outDir, '8-hero-detail.png') });

  // 新功能：散件反查
  await win.click('[data-tab=forge]');
  await win.waitForTimeout(800);
  const slots = await win.locator('[data-forge-add]').count();
  check('散件格子', slots >= 8, `${slots} 種`);
  for (const i of [0, 1, 0, 2]) await win.locator('[data-forge-add]').nth(i).click();
  await win.waitForTimeout(1200);
  const craftRows = await win.locator('.craft-row').count();
  const recRows = await win.locator('.rec-row').count();
  check('散件反查：能合的裝備', craftRows > 0, `${craftRows} 件`);
  check('散件反查：推薦陣容', recRows > 0, `${recRows} 組`);
  await win.screenshot({ path: path.join(outDir, '9-forge.png') });

  // 新功能：釘選＋精簡模式（視窗縮小貼合內容）
  await win.click('[data-tab=comps]');
  await win.waitForTimeout(500);
  await win.locator('article.card [data-pin]').nth(1).click();
  await win.waitForTimeout(300);
  check('釘選陣容並排到最上面', await win.locator('article.card').first().evaluate((el) => el.classList.contains('pinned')));
  const hBefore = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds().height);
  await win.click('#compact');
  await win.waitForTimeout(1500);
  const hCompact = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds().height);
  check('精簡模式縮小視窗', hCompact < hBefore, `${hBefore} → ${hCompact}`);
  await win.screenshot({ path: path.join(outDir, '10-compact.png') });
  await win.click('#compact');
  await win.waitForTimeout(800);
  const hAfter = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds().height);
  check('離開精簡模式恢復大小', Math.abs(hAfter - hBefore) < 4, `${hAfter}`);

  // 精簡模式直接打開釘選陣容的詳細介面
  await win.click('#compact');
  await win.waitForTimeout(800);
  await win.click('[data-open-pinned]');
  await win.waitForSelector('article.card.pinned .evo-step', { timeout: 20000 }).catch(() => {});
  const hOpen = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds().height);
  check('從精簡模式打開釘選陣容詳細', (await win.locator('article.card.pinned .evo-step').count()) > 0 && Math.abs(hOpen - hBefore) < 4, `視窗 ${hOpen}`);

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
