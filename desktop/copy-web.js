// 打包前把 ../app（網頁版）複製到 desktop/web，桌面版與網頁版共用同一份介面
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'app');
const dst = path.join(__dirname, 'web');
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
fs.mkdirSync(path.join(__dirname, 'build'), { recursive: true });
fs.copyFileSync(path.join(src, 'icons', 'icon-256.png'), path.join(__dirname, 'build', 'icon.png'));
console.log('已複製 app/ → desktop/web/');
