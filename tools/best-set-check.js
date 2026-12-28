#!/usr/bin/env node
/* 挑 n 組（卡片不重複、部位剩血有限）合計最高的搜尋 raidBestSet：
   1. 隨機小題目跟全部試過的答案比，合計要一樣
   2. 王快死、的真實題目要在時間內算完（以前沒有上限，會窮舉到推薦永遠算不完）
   用法：node tools/best-set-check.js [index.html 路徑] */
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(process.argv[2] || path.resolve(__dirname, '../index.html'), 'utf8');
const a = src.indexOf('async function raidBestSetLong(') >= 0 ? src.indexOf('async function raidBestSetLong(') : src.indexOf('async function raidBestSet('), b = src.indexOf('async function raidSimPickPool(', a);
const LIMIT = 8000;
const make = (per = 6) => new Function('raidMainTick', 'raidMainYield', `const RAID_ATTACKS_PER_CYCLE=${per};` + "const RAID_MIRROR_CARD='MirrorForce';" + src.slice(a, b) + ';return raidBestSet;');
const run = async (pool, n, hp, rm, ms = LIMIT, per = 6) => { const left = hp && { ...hp }, t0 = Date.now();
  const tick = async () => { if (Date.now() - t0 > ms) throw Error('太久'); }, best = make(per)(tick, tick);
  const take = o => { if (!left || o.reserve || o.flakLater) return { g: o.avg, d: null }; const tg = o.tg, per = o.avg / tg.length; let g = 0; const d = {}; tg.forEach(k => { const u = Math.min(per, left[k] || 0); g += u; d[k] = u; left[k] = (left[k] || 0) - u; }); return { g, d }; };
  const untake = t => { if (t.d) Object.entries(t.d).forEach(([k, u]) => { left[k] += u; }); };
  const res = await best(pool, n, take, untake, left, rm); return { res, ms: Date.now() - t0 }; };
const worth = (L, hp) => { const left = { ...hp }; let s = 0; L.forEach(o => { if (!hp || o.reserve || o.flakLater) { s += o.avg; return; } const per = o.avg / o.tg.length; o.tg.forEach(k => { const u = Math.min(per, left[k] || 0); s += u; left[k] -= u; }); }); return s; };
let q = 7; const R = () => { q ^= q << 13; q >>>= 0; q ^= q >>> 17; q ^= q << 5; q >>>= 0; return q / 4294967296; };
const LOCS = ['Head', 'ChestUpper', 'ArmUpperLeft', 'ArmUpperRight', 'HandLeft', 'HandRight', 'LegUpperLeft', 'LegUpperRight'];
const some = (x, n) => { x = x.slice(); const o = []; while (o.length < n) o.push(x.splice(Math.floor(R() * x.length), 1)[0]); return o; };
const puzzle = (N, cards, low) => { const open = some(LOCS, 1 + Math.floor(R() * 6)), hp = Object.fromEntries(open.map(k => [k, (low ? 100 : 3000) * (0.1 + R() * 3)])), C = ['MirrorForce', ...Array.from({ length: cards - 1 }, (_, i) => 'c' + i)];
  const pool = Array.from({ length: N }, () => { const cs = some(C, 3), tg = some(open, 1 + Math.floor(R() * open.length)), k = R(); const o = { cards: cs, tg, avg: 50 + R() * 400 }; if (k < 0.06) { o.reserve = 'void'; cs[0] = 'CrushingVoid'; } else if (k < 0.1) { o.flakLater = true; cs[0] = 'FlakShot'; } else o.avg = Math.min(o.avg, tg.reduce((t, x) => t + hp[x], 0)); return o; }).sort((x, y) => y.avg - x.avg);
  return { pool, hp }; };
const brute = (pool, n, hp, rm) => { let bl = 0, bv = -1; const go = (i, L, used) => { if (!rm || L.some(o => o.cards.includes('MirrorForce'))) { const v = worth(L, hp); if (L.length > bl || L.length === bl && v > bv) { bl = L.length; bv = v; } } if (L.length === n) return; for (let j = i; j < pool.length; j++) if (!pool[j].cards.some(c => used.has(c))) go(j + 1, [...L, pool[j]], new Set([...used, ...pool[j].cards])); }; go(0, [], new Set()); return [bl, bv]; };
(async () => {
  let bad = 0; const N = 1500;
  for (let i = 0; i < N; i++) { const { pool, hp } = puzzle(6 + Math.floor(R() * 12), 9 + Math.floor(R() * 10), R() < 0.7), n = 1 + Math.floor(R() * 4), rm = R() < 0.3, h = R() < 0.1 ? null : hp;
    const { res } = await run(pool, n, h, rm), [bl, bv] = brute(pool, n, h, rm);
    if (res.length !== bl || Math.abs(worth(res, h) - Math.max(0, bv)) > 1e-6 * (1 + bv) || new Set(res.flatMap(o => o.cards)).size !== res.length * 3) { if (bad++ < 3) console.log('✗ 不是最好的', i, n, rm, res.length, bl, worth(res, h), bv); } }
  console.log(`小題目 ${N} 題，錯 ${bad}`);
  let worst = 0, fail = 0;
  for (const f of require('./fixtures/best-set-low.json')) {   // 真實資料：王剩 6～8% 血，舊版跑幾分鐘都算不完
    const pool = f.pool.map(([c, t, avg, r]) => ({ cards: c.split('+'), tg: t.split('+'), avg, ...(r === 'flak' ? { flakLater: true } : r ? { reserve: r } : {}) })).sort((x, y) => y.avg - x.avg);
    try { worst = Math.max(worst, (await run(pool, f.n, f.hp, f.mirror)).ms); } catch (e) { fail++; } }
  console.log(`王快死的真實題目：最久 ${worst}ms，超過 ${LIMIT / 1000} 秒沒算完 ${fail} 題`);
  // 累積超過一輪的刀數（漏打一輪）：一次窮舉會永遠算不完，改成分批挑再換組。小題目當作一輪 2～3 刀，跟全部試過的答案比
  let gap = 0, tot = 0, lost = 0, M = 400;
  for (let i = 0; i < M; i++) { const { pool, hp } = puzzle(8 + Math.floor(R() * 10), 11 + Math.floor(R() * 8), false), rm = R() < 0.5 && pool.some(o => o.cards.includes('MirrorForce')), n = 4 + Math.floor(R() * 2);
    const { res } = await run(pool, n, hp, rm, LIMIT, 3), [bl, bv] = brute(pool, n, hp, rm);
    if (rm && !res.some(o => o.cards.includes('MirrorForce')) || new Set(res.flatMap(o => o.cards)).size !== res.length * 3) lost++;
    const g = Math.max(0, 1 - worth(res, hp) / bv); gap = Math.max(gap, g); tot += g; }
  console.log(`超過一輪 ${M} 題：漏鏡子力或卡片重複 ${lost}，合計平均少 ${(tot / M * 100).toFixed(2)}%、最多少 ${(gap * 100).toFixed(2)}%`);
  let longMs = 0; for (const f of require('./fixtures/best-set-low.json')) { const pool = f.pool.map(([c, t, avg, r]) => ({ cards: c.split('+'), tg: t.split('+'), avg, ...(r === 'flak' ? { flakLater: true } : r ? { reserve: r } : {}) })).sort((x, y) => y.avg - x.avg);
    try { const { res, ms } = await run(pool, 12, f.hp, f.mirror); longMs = Math.max(longMs, ms); if (f.mirror && !res.some(o => o.cards.includes('MirrorForce'))) lost++; } catch (e) { fail++; } }
  console.log(`真實題目挑 12 組：最久 ${longMs}ms`);
  if (lost || tot / M > 0.02) bad++;
  if (bad || fail) process.exit(1); console.log('✓ 通過');
})();
