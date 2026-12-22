#!/usr/bin/env node
/* 快速引擎（raid-sim/fastsim.js）要跟原模擬器（raid-sim/raidsim.js）逐位元相同。改其中一個就要跑。
   用法：node tools/fastsim-check.js [秒數，預設 40] [亂數種子]
   隨機卡組、等級、盤面、部位、剩血（含一刀之內破甲、打成骨架）、加成、詛咒、校正，每組比 6 個種子的總傷、點擊、每張卡、每個部位扣血。
   每張卡、每個支援的參數都要真的比到；有任何一個數字不同就失敗。 */
const path = require('path'), D = path.resolve(__dirname, '../raid-sim');
const S = require(D + '/raidsim.js'), F = require(D + '/fastsim.js'), SK = require(D + '/skills.json'), cal = require(D + '/calibration.json');
S.init(SK);
const SEC = Number(process.argv[2]) || 40; let q = (Number(process.argv[3]) || Date.now()) >>> 0 || 1; const seed0 = q;
const R = () => { q ^= q << 13; q >>>= 0; q ^= q >>> 17; q ^= q << 5; q >>>= 0; return q / 4294967296; };
const pick = a => a[Math.floor(R() * a.length)], some = (a, n) => { a = a.slice(); const o = []; while (o.length < n && a.length) o.push(a.splice(Math.floor(R() * a.length), 1)[0]); return o; };
const LOCS = S.LOCS, IDS = Object.keys(SK), PC = { ...S.P0, ...(cal.P || cal) };
const same = (x, y) => Object.is(x.total, y.total) && Object.is(x.tap, y.tap) && Object.keys({ ...x.by, ...y.by }).every(k => Object.is(x.by[k], y.by[k])) && Object.keys({ ...x.pd, ...y.pd }).every(k => x.pd[k] === y.pd[k]);
let n = 0, bad = 0, nul = 0, broke = 0; const seen = {}, end = Date.now() + SEC * 1000;
while (Date.now() < end && bad < 5) {
  // 每張卡輪流當第一張，保證都比到
  const first = IDS[n % IDS.length], ids = [first, ...some(IDS.filter(c => c !== first), 2)], deck = some(ids, 3).map(c => [c, 1 + Math.floor(R() * 90) + (R() < 0.3 ? R() : 0)]);
  const board = {}, hp = {}, hpMax = {}, miss = {}, tau = 2000 + R() * 8000, low = R() < 0.5, unit = tau * 600;
  for (const l of LOCS) { const y = pick(['armor', 'armor', 'body', 'body', 'body', 'skeleton', 'banned']);
    board[l] = { layer: y, cursed: (y === 'armor' || y === 'banned') && R() < 0.4, ...(y === 'banned' ? { under: pick(['armor', 'body', 'skeleton', undefined]) } : {}) };
    if (y === 'armor' || y === 'body') { const sz = () => R() < 0.08 ? 0 : low ? unit * R() * R() * 6 : unit * 1e4; hp[l] = [y === 'armor' ? sz() : 0, sz()]; if (R() < 0.7) hpMax[l] = hp[l].map(x => x * (1 + R() * 2)); if (R() < 0.7) miss[l] = R() < 0.5 ? [R(), R()] : R(); if (R() < 0.1) delete hp[l]; } }
  const open = LOCS.filter(l => board[l].layer === 'armor' || board[l].layer === 'body'); if (!open.length) continue;
  const buff = {}; ['burstChance', 'burstDamage', 'affChance', 'affDamage', 'affDuration', 'supportEffect', 'all'].forEach(k => { if (R() < 0.2) buff[k] = pick([0.1, 0.3, 0.5]); });
  const opt = { deck, board, targets: some(open, R() < 0.4 ? 1 : 1 + Math.floor(R() * open.length)), taps: R() < 0.1 ? 700 : 600, dur: R() < 0.1 ? 35 : 30, tau, mirror: R() < 0.5 ? 0.35 : 0, buff, trackPart: R() < 0.9,
    curse: R() < 0.6 ? { type: pick(['Burst', 'Afflicted', 'Body']), per: 0.06 } : null, necro: R() < 0.7 ? { armor: R(), body: R(), head: R(), chest: R(), limb: R(), enemy: R() } : undefined };
  if (R() < 0.85) { opt.hp = hp; if (R() < 0.7) opt.hpMax = hpMax; } if (R() < 0.7) opt.miss = miss;
  const P = { ...PC, tapK: 0.9 + R() * 0.2, k: Object.fromEntries(IDS.map(c => [c, 0.7 + R() * 0.8])), plagueOpen: R() < 0.3, plagueSpreadP: pick([0.5, 1, undefined]), affChanceMax: R() < 0.5, sandsGlobal: R() < 0.7, bubbleDur: pick([1.85, 0]), sandsNoExt: true, cbsK: null, pcK: null };
  const dk = ids.slice().sort().join('+'); if (R() < 0.3) P.deckK = { [dk]: R() < 0.5 ? [0.9 + R() * 0.2, R() * 0.1, 0.4] : 1.07 };
  if (R() < 0.6) opt.logCal = { k: Object.fromEntries(ids.map(c => [c, 0.8 + R() * 0.4])), card: Object.fromEntries(ids.map(c => [c, 0.8 + R() * 0.4])), tap: 0.9 + R() * 0.2, factor: 0.9 + R() * 0.2, deck: R() < 0.5 ? [1.02, 0.03, 0.4] : 1.01 };
  const f = F.compile(opt, P, SK); n++; if (!f) { nul++; continue; } ids.forEach(c => { seen[c] = (seen[c] || 0) + 1; });
  const seeds = [1000, 1001, 7001, 1 + Math.floor(R() * 4e9), 3, 1000], a = seeds.map(f);   // 最後重跑第一個種子：前面的刀不能留下痕跡
  seeds.forEach((sd, i) => { const y = S.simAttack({ ...opt, seed: sd }, P); if (!same(a[i], y)) { if (bad++ < 5) console.log('✗ 不同', sd, i, JSON.stringify({ deck, tg: opt.targets, buff, board }), a[i].total, y.total); } });
  // 換打法（aim）：跟重新編譯、跟原模擬器都一樣；換回來也一樣
  const tg2 = some(open, 1 + Math.floor(R() * open.length)); f.aim(tg2); const y2 = S.simAttack({ ...opt, targets: tg2, seed: 7001 }, P), ok2 = same(f(7001), y2); f.aim(opt.targets);
  if (!ok2 || !same(f(1000), a[0])) { if (bad++ < 5) console.log('✗ 換打法後不同', JSON.stringify({ deck, tg: opt.targets, tg2 })); }
  if (opt.hp && low) broke++;
}
const miss = IDS.filter(c => !(seen[c] > 20));
console.log(`比了 ${n} 組（種子 ${seed0}），剩血少會破甲的 ${broke} 組，不支援改用原模擬器的 ${nul} 組，最少的卡比了 ${Math.min(...IDS.map(c => seen[c] || 0))} 次`);
// 不支援的條件要乖乖交回原模擬器
const o0 = { deck: [['MoonBeam', 50]], board: Object.fromEntries(LOCS.map(l => [l, { layer: 'body' }])), targets: ['Head', 'ChestUpper'], taps: 600, dur: 30, tau: 1 }, P1 = { ...PC, sandsNoExt: true, cbsK: null, pcK: null };
const refuse = [[{ ...o0, replayParts: [{ part: 'Head', damage: 1 }] }, P1], [{ ...o0, targets: [] }, P1], ...[{ layerFixed: true }, { additive: false }, { fuseStack: 1 }, { totemMode: 'x' }, { sandsNoExt: false }, { cbAffected: true }, { plagueMode: 'stacks' }, { flakRedirect: true }].map(x => [o0, { ...P1, ...x }])].filter(([o, P]) => F.compile(o, P, SK));
if (refuse.length) console.log('✗ 有不支援的條件沒交回原模擬器', refuse.length);
if (miss.length) console.log('✗ 比太少：' + miss.join('、'));
if (bad || miss.length || refuse.length || nul) process.exit(1); console.log('✓ 逐位元相同');
