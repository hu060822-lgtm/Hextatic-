// 背景計算：陣容實驗室與過渡陣容的排列組合在這裡跑，畫面不會卡住
import { generateComps, transitions } from './features.js';

let ctx = null;
self.onmessage = (e) => {
  const { id, type, args } = e.data;
  try {
    if (type === 'init') { ctx = args; self.postMessage({ id, result: true }); return; }
    if (!ctx) throw new Error('尚未載入資料');
    const result = type === 'lab' ? generateComps({ ...ctx, ...args })
      : type === 'evo' ? transitions(args.units, { ...ctx, style: args.style })
        : null;
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
