'use strict';
/* Render 只給 512MB，但 Node 不知道，會等垃圾堆到超過才回收：實際只用約 150MB，10 個人同時打開網頁就衝到 480MB 以上，
   被 Render 強制重啟，那一分鐘會漏抓攻擊。
   上限要在 Node 啟動時就給才有效（執行中才設，實測沒用），所以一開始就用帶參數的方式原地換掉自己：
   同一個程序編號，不多佔記憶體，也不用改 Render 的啟動指令。已經帶過參數就不再換。換不了（Node 太舊）就照原本的跑。 */
const FLAGS = ['--max-old-space-size=320', '--max-semi-space-size=4'];
function limitMemory(proc = process) {
  if (proc.env.TT2_MEMORY_GUARD || /max[-_]old[-_]space/.test([proc.env.NODE_OPTIONS, ...proc.execArgv].join(' '))) return false;
  if (typeof proc.execve !== 'function') { console.warn('[memory] Node 太舊，不能設記憶體上限（需要 22.15 以上）'); return false; }
  try {
    // MALLOC_ARENA_MAX：壓縮、連線用的記憶體用完較容易還給系統
    proc.execve(proc.execPath, [proc.execPath, ...FLAGS, ...proc.execArgv, ...proc.argv.slice(1)], { MALLOC_ARENA_MAX: '2', ...proc.env, TT2_MEMORY_GUARD: '1' });
  } catch (e) { console.warn('[memory] 設定記憶體上限失敗，照原本的跑:', e.message); }
  return false;
}
module.exports = { limitMemory, FLAGS };
