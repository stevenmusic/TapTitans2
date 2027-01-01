// 推薦牌組的計算：主畫面把「快速篩選」「精算 100 次」的工作丟給 1 個 Worker，算 50ms 休息 50ms（單核最多約 50%）
// 算法跟 index.html 的 raidSimScreen／raidSimFinal 完全一樣（同樣的亂數種子），結果不變，只是比較快
importScripts('raidsim.js?v=55');
let fastOn = true, SKILLS = null; try { importScripts('fastsim.js?v=5'); } catch (e) { fastOn = false; }   // 快速引擎：結果跟 raidsim.js 逐位元相同；載不到就用原本的
const ready = fetch('skills.json?v=1').then(r => r.json()).then(sk => { SKILLS = sk; RaidSim.init(sk); });
// 回傳 run(seed)，run.aim(部位) 換打法。check：每個 Worker 每副牌第一次精算時拿原模擬器核對一刀，有任何不同就整個退回原模擬器（挑中的牌一定都經過精算）
const fastChecked = new Set();
function engine(opt, P, check) {
  if(opt.trackPart)opt={...opt,trackBounds:true};
  const slow = () => { let batch = {}, o = { ...opt }; const run = seed => { o.seed = seed; return batch.run ? batch.run(seed) : RaidSim.simAttack(o, P, batch); }; run.aim = tg => { o = { ...opt, targets: tg }; batch = {}; return true; }; return run; };
  if (!fastOn) return slow();
  const run = FastSim.compile(opt, P, SKILLS); if (!run) return slow();
  const k = check && opt.deck.map(d => d[0]).join();
  if (check && !fastChecked.has(k)) {
    const a = run(1000), b = RaidSim.simAttack({ ...opt, seed: 1000 }, P);
    const partOK = !opt.trackDamage || RaidSim.LOCS.every(l =>
      Math.abs((a.partDamage?.[l] || 0) - (b.partDamage?.[l] || 0)) <= 1e-9 * Math.max(1,b.total));
    if (a.total !== b.total || !partOK) { fastOn = false; console.error('fastsim 不一致，改用原模擬器', k, a.total, b.total); return slow(); }
    fastChecked.add(k);
  }
  return run;
}
// 同一組牌比好幾種打法：只編譯一次，每種打法換目標部位
function engineOf(P, base) { let run = null; return tg => run && run.aim(tg) ? run : run = engine({ ...base, targets: tg, trackPart: true }, P); }
const SCREEN_RUNS = 16, WORKER_FINAL_RUNS = RaidSim.FINAL_RUNS;
let JM = 0, JMP = {};   // JMP：每個部位單刀最多扣多少血   // 這個工作裡單刀模擬最高打多少（主畫面判斷剩血會不會影響結果、能不能沿用用）
// 節流：連續算 50ms 就休息 50ms（單一核心最多約 50%，低階筆電不會滿載）
let BUSY_MS = 50, REST_MS = 50;   // 每批由主畫面指定：前景 50/50、背景 35/35
let sliceAt = 0, lastAt = 0;
// 這一段連續算了多久：中間閒置超過 REST_MS（等主畫面送下一批）就算休息過，重新計時；不管一批多短都照實際時間休息
function trk(o) { if (o.total > JM) JM = o.total; const p = o.pd; if (p) for (const l in p) if (!(JMP[l] >= p[l])) JMP[l] = p[l]; return o; }
async function tick() { const now = performance.now(); if (!sliceAt || now - lastAt > REST_MS) sliceAt = now; if (now - sliceAt >= BUSY_MS) {
  // 休息時可能插進別批工作（前景推薦），會動到 JM、JMP 和節流設定：休息完換回自己的，不然「單刀最多扣多少血」會少記，剩血變了還誤用舊結果
  const m = JM, mp = JMP, bz = BUSY_MS, rs = REST_MS;
  await new Promise(r => setTimeout(r, REST_MS)); JM = m; JMP = mp; BUSY_MS = bz; REST_MS = rs; sliceAt = performance.now(); } lastAt = performance.now(); }
// 跟 RaidSim.simMean 一樣（同樣的亂數種子、同樣的結果），每跑一次檢查要不要休息
async function simMeanT(opt, runs, P, run = engine({ ...opt, trackPart: true }, P)) {
  const acc = { tap: 0, by: {}, total: 0 };
  for (let r = 0; r < runs; r++) {
    if (BUSY_MS < 1e9) await tick();
    const o = trk(run((opt.seed || 7) * 1000 + r + 1));
    acc.tap += o.tap / runs; acc.total += o.total / runs;
    for (const id in o.by) acc.by[id] = (acc.by[id] || 0) + o.by[id] / runs;
  }
  return acc;
}
// cap：目標部位剩下的血，傷害算到那裡為止；alts：每種打法的粗算結果（推薦好幾組時重新分配部位用）
// known：主畫面已經有的打法結果（{ 部位清單: raw }，同樣的種子、次數算的，一模一樣），不用再跑；per：每種打法的 raw、單刀最多扣多少（主畫面存起來沿用）
async function screen(P, base, cards, plans, lite, known, nr, prefix) {   // lite：配卡用的輕量版（粗算 1 次、細算 4 次）
  const capOf = (pl) => RaidSim.attackCap(base,pl.tg,pl.cap,P);
  const per = {}, eng = engineOf(P, base);
  let rough = []; for (const pl of plans) { const kk = pl.tg.join(); let raw;
    if (!lite && known && known[kk] != null) raw = known[kk];
    else if (per[kk]) raw = per[kk].raw; // 同一目標序列，傷害與標籤／上限無關
    else {
      const J0 = JM, P0j = JMP; JM = 0; JMP = {};
      const runs = lite ? 1 : nr || SCREEN_RUNS, prev = !lite && runs === 16 ? prefix?.[kk] : null;
      // 4/16 是二進位精確比例：保留相同的加總順序與第 5～16 次種子。
      const reuse = prev && Number.isFinite(prev.raw) && prev.mx >= 0 && prev.mxp;
      raw = reuse ? prev.raw * .25 : 0;
      if (reuse) { JM = prev.mx; JMP = {...prev.mxp}; }
      const run = eng(pl.tg);
      for (let r = reuse ? 4 : 0; r < runs; r++) {
        if (BUSY_MS < 1e9) await tick();
        raw += trk(run(7001+r)).total / runs;
      }
      per[kk] = { raw, mx: JM, mxp: JMP, completeBounds: !reuse || !!prev.completeBounds }; JM = Math.max(J0, JM);
      for (const l in JMP) if (!(P0j[l] >= JMP[l])) P0j[l] = JMP[l]; JMP = P0j;
    }
    rough.push({ plan: pl.label, tg: pl.tg, cap: pl.cap, raw, avg: Math.min(raw, capOf(pl)) }); }
  const alts = rough.map(x => ({ plan: x.plan, tg: x.tg, raw: x.raw }));
  if (rough.length > 2) rough = rough.sort((a, b) => b.avg - a.avg).slice(0, 2);
  if (!lite) { const b = rough.reduce((x, y) => !x || y.avg > x.avg ? y : x, null); return { cards, ...b, alts, per }; }   /* 第二段跟第一段同一組種子、同樣次數，結果一模一樣：直接用，不重跑 */
  let best = null;
  for (const pl of rough) { const r = (await simMeanT({ ...base, targets: pl.tg, seed: 7 }, 4, P, eng(pl.tg))).total; const v = Math.min(r, capOf(pl)); if (!best || v > best.avg) best = { ...pl, raw: r, avg: v }; }
  return { cards, ...best, alts };
}
async function final(P, base, o, n) {
  const cap=RaidSim.attackCap(base,o.tg,o.cap,P), batch = RaidSim.finalBatch(n || WORKER_FINAL_RUNS, cap,base.hpLimits);
  const maxPart={}; let uncapped=true;
  const run = engine({ ...base, targets: o.tg, trackPart: true, trackDamage: true }, P, true);
  do {
    if (BUSY_MS < 1e9) await tick();
    const sample=trk(run(batch.seed())); batch.add(sample);
    if(sample.total>cap) uncapped=false;
    for(const [k,d] of Object.entries(sample.partDamage||{})) {if(d>(maxPart[k]||0))maxPart[k]=d; if(d>RaidSim.capLimit(base.hpLimits?.[k]))uncapped=false;}
  } while (!batch.done());
  return {...RaidSim.finalEstimate(o, batch.result(), P.rangeQ), uncapped, maxPart};
}
// 配卡用：每種打法各跑 1 次挑最好的（不超過部位剩下的血）
async function quickPick(P, base, plans, caps) {
  let b = null; const eng = engineOf(P, base);
  for (let i = 0; i < plans.length; i++) { const tg = plans[i]; await tick(); const x = Math.min(eng(tg)(3).total, RaidSim.attackCap(base,tg,caps[i],P)); if (!b || x > b.x) b = { x, tg }; }
  return b;
}
// 極速初篩：每種打法只跑 1 次（跟 screen 第一段一樣的種子），回傳最好的打法
async function rough1(P, base, cards, plans) {
  const capOf = (pl) => RaidSim.attackCap(base,pl.tg,pl.cap,P), eng = engineOf(P, base); let best = null;
  for (const pl of plans) { const raw = (await simMeanT({ ...base, targets: pl.tg, seed: 7 }, 1, P, eng(pl.tg))).total; const v = Math.min(raw, capOf(pl)); if (!best || v > best.avg) best = { cards, plan: pl.label, tg: pl.tg, cap: pl.cap, raw, avg: v }; }
  return best;
}
async function meanOf(P, j) { return Math.min((await simMeanT({ ...j.base, targets: j.tg, seed: j.seed }, j.runs, P)).total, RaidSim.attackCap(j.base,j.tg,j.cap,P)); }
const params = new Map();
onmessage = async (e) => {
  const { id, jobs, pk } = e.data; let P = e.data.P; if (e.data.busy > 0) BUSY_MS = e.data.busy; if (e.data.rest > 0) REST_MS = e.data.rest;
  if (pk) { if (P) { params.set(pk, P); if (params.size > 6) params.delete(params.keys().next().value); } else P = params.get(pk); }   // 同一份參數主畫面只送一次（保留份數跟 RAID_SIM_P_KEEP 一樣）
  try {
    if (!P) throw new Error('缺模擬參數');
    await ready;
    const out = []; for (const j of jobs) { JM = 0; JMP = {}; const r = await (j.kind === 's' ? screen(P, j.base, j.cards, j.plans, j.lite, j.known, j.runs, j.prefix) : j.kind === 'q' ? quickPick(P, j.base, j.plans, j.caps) : j.kind === 'm' ? meanOf(P, j) : j.kind === 'e' ? simMeanT(j.opt, j.runs, P) : j.kind === 'r' ? rough1(P, j.base, j.cards, j.plans) : final(P, j.base, j.o, j.runs)); if (r && typeof r === 'object' && (j.kind === 's' || j.kind === 'f')) { r.mx = JM; r.mxp = JMP; r.completeBounds = !j.prefix || Object.values(j.prefix).every(x=>x.completeBounds); } out.push(r); }
    postMessage({ id, out });
  } catch (err) { postMessage({ id, error: String(err && err.message || err) }); }
};
