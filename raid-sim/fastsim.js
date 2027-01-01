/* 快速引擎：raidsim.js 的 simAttack 換一種資料結構（部位、卡片用數字當索引；同一組牌、同一個打法先編譯一次，100 個種子共用）。
   規則、亂數順序、浮點運算順序都照 raidsim.js，結果逐位元相同。改 raidsim.js 的規則時這裡要一起改，再跑 node tools/fastsim-check.js。
   用不到的參數（重播紀錄、舊參數）一律回傳 null，由呼叫的地方改用原本的 simAttack。
   compile 回傳 run(種子)；run.aim(部位) 換打法（其他條件不變，不用重新編譯），部位不支援回傳 false。 */
const FastSim = (() => {
  const LOCS = ['Head', 'ChestUpper', 'ArmUpperLeft', 'ArmUpperRight', 'HandLeft', 'HandRight', 'LegUpperLeft', 'LegUpperRight'], LI = Object.fromEntries(LOCS.map((l, i) => [l, i]));
  const isLimb = l => l > 1, isArm = l => l > 1 && l < 6, isLeg = l => l > 5;
  const LAY = { armor: 0, body: 1, skeleton: 2, banned: 3 }, TAP = 0, BURST = 1, AFF = 2;
  // 這些參數只支援目前在用的值；不一樣就不用快速引擎
  const okP = P => P.additive && P.boostAdd && P.runeSelf && (!P.totemExtra || P.totemMode === 'add') && !P.layerFixed && !P.fuseStack && !P.whipStacks && !P.flakRedirect &&
    !P.cbAffected && !P.plagueMode && !P.plagueSpreadInherit && P.sandsNoExt && !P.cbsK && !P.pcK;
  const deckKf = (v, n) => Array.isArray(v) ? v[0] * Math.exp(v[1] * (Math.log(Math.max(1, Math.min(8, n || 1))) - v[2])) : typeof v === 'number' && v > 0 ? v : 1;
  function compile(opt, P0, SK) {
    const cal = opt.logCal, P = cal ? { ...P0, k: cal.k, tapK: 1, deckK: null } : P0;
    if (!okP(P) || opt.replayParts?.length) return null;
    const deck = opt.deck.filter(d => SK[d[0]]), N = deck.length, ids = deck.map(d => d[0]), has = new Set(ids), lvl = Object.fromEntries(deck);
    if (has.size !== N) return null;
    for (const l of LOCS) { const b = opt.board[l]; if (!b || LAY[b.layer] === undefined) return null; }
    let T = null, nT = 0;   // 輪流點的部位（aim 設定）
    const taps = opt.taps, dt = opt.dur / opt.taps, tau = opt.tau, buff = opt.buff || {};
    const A = (id, lv) => { const s = SK[id]; return s ? s.a[Math.max(1, Math.min(150, Math.round(lv))) - 1] : 0; };
    const hasWeaken = has.has('Weaken'), hasRune = has.has('RuneAttack'), hasPotion = has.has('MagicPotion'), hasTotem = has.has('TotemFairySkill'), hasSands = has.has('SandsOfTime');
    const hasPlague = has.has('PlagueAttack'), hasAstral = has.has('AstralEcho'), hasFuse = has.has('Fuse');
    // 盤面：剩血、一開始就打光的層
    const useHp = !!opt.hp, lay0 = new Uint8Array(8), cur0 = new Uint8Array(8), under = new Int8Array(8), hpHas = new Uint8Array(8), hp0 = new Float64Array(16);
    LOCS.forEach((l, i) => { const b = opt.board[l]; lay0[i] = LAY[b.layer]; cur0[i] = b.cursed ? 1 : 0; const u = b.layer === 'banned' ? b.under : b.layer; under[i] = LAY[u] === undefined ? -1 : LAY[u]; });
    if (useHp) for (const l in opt.hp) { const h = opt.hp[l], i = LI[l]; if (i === undefined || !h || lay0[i] > 1) continue;
      hpHas[i] = 1; const a = hp0[i * 2] = Math.max(0, +h[0] || 0), b = hp0[i * 2 + 1] = Math.max(0, +h[1] || 0);
      if (lay0[i] === 0 && !(a > 0)) { lay0[i] = b > 0 ? 1 : 2; cur0[i] = 0; } else if (lay0[i] === 1 && !(b > 0)) { lay0[i] = 2; cur0[i] = 0; } }
    // 倍率表：依種類、部位、虛弱、漩渦層數、放大層數。每種盤面（哪些部位破了）一張，所有種子共用
    const WN = hasWeaken ? 2 : 1, RN = hasRune ? SK.RuneAttack.stk + 1 : 1, PN = hasPotion ? SK.MagicPotion.stk + 1 : 1;
    let totemLuck = 1;
    const states = new Map();
    const newState = (lay) => {
      const cur = cur0.map((c, i) => lay[i] === lay0[i] ? c : 0), s = { lay, cur, code: 0, body: 0, skel: 0, armor: 0, open: 0, cursed: 0, mt: new Float64Array(24 * WN * RN * PN).fill(NaN), next: new Map() };
      for (let i = 0; i < 8; i++) { const y = lay[i], r = y === 3 ? under[i] : y; if (r === 1) s.body++; else if (r === 2) s.skel++; else if (r === 0) s.armor++; if (y < 2) s.open++; if (cur[i] && (y === 0 || y === 3)) s.cursed++; }
      return s;
    };
    const stateOf = (lay) => { const k = lay.join(''); let s = states.get(k); if (!s) states.set(k, s = newState(lay)); return s; };
    const S0 = stateOf(lay0); let S = S0;
    const potA = hasPotion ? lvl.MagicPotion : 0;
    const eff = (id, pn) => { let lv = lvl[id]; if (hasPotion && id !== 'MagicPotion' && pn) lv += potA * 0.10 * pn * P.potionShare; return lv; };
    const necro = opt.necro, curse = opt.curse;
    const multRaw = (kind, loc, wk, rn, pn) => {
      const layer = S.lay[loc], a = id => A(id, eff(id, pn)), ht = loc < 2, parts = [];
      const totemHere = hasTotem && (!P.totemOnePart || loc === T[0]);
      if (has.has('BurstBoost') && kind === BURST) parts.push(a('BurstBoost'));
      if (has.has('MentalFocus') && kind === AFF) parts.push(a('MentalFocus'));
      if (has.has('TriangleSupport') && kind !== TAP) parts.push(a('TriangleSupport'));
      if (has.has('LimbSupport') && !ht) parts.push(a('LimbSupport'));
      if (has.has('ExecutionersAxe') && ht) parts.push(a('ExecutionersAxe'));
      if (has.has('InnerTruth') && ht) parts.push(a('InnerTruth'));
      if (has.has('SuperheatMetal') && layer === 0) parts.push(a('SuperheatMetal'));
      if (has.has('SpinalTap') && layer === 0) { const x = a('SpinalTap'); parts.push(x + (S.skel ? 0.5216 * x : 0)); }
      if (has.has('ImpactAttack') && layer === 1) parts.push(a('ImpactAttack'));
      if (has.has('CrushingVoid')) { const x = a('CrushingVoid'); parts.push(x + 0.4703 * x * Math.min(6, S.body)); }
      if (has.has('FinisherAttack')) { const x = a('FinisherAttack'); parts.push(x + 0.1841 * x * Math.min(6, S.skel)); }
      if (has.has('TeamTactics')) parts.push(a('TeamTactics'));
      if (hasAstral) parts.push(a('AstralEcho'));
      if (has.has('BattleDrums')) parts.push(a('BattleDrums'));
      if (hasTotem && P.totem) parts.push(P.totem * a('TotemFairySkill'));
      if (buff.supportEffect) for (let i = 0; i < parts.length; i++) parts[i] *= 1 + buff.supportEffect;
      if (wk) parts.push(1.439 * a('Weaken'));
      if (rn > 0) parts.push(3.421 * a('RuneAttack') * rn);
      if (totemHere && P.totemExtra) { const ta = a('TotemFairySkill'); parts.push(((((P.totemC0 != null ? P.totemC0 : 0.55) + (P.totemC1 != null ? P.totemC1 : 0.25) * ta) * (1 + ta) * (P.totemAddC || 1) + ta) * totemLuck - ta) * (1 + (buff.supportEffect || 0))); }
      let m = 1 + parts.reduce((x, y) => x + y, 0);
      if (kind === BURST && buff.burstDamage) m *= 1 + buff.burstDamage;
      if (kind === AFF && buff.affDamage) m *= 1 + buff.affDamage;
      if (buff.all) m *= 1 + buff.all;
      const n = curse ? S.cursed : 0;
      if (n && (curse.type === 'Burst' && kind === BURST || curse.type === 'Afflicted' && kind === AFF || curse.type === 'Body' && layer === 1)) m *= Math.max(0.05, 1 - curse.per * n);
      if (necro) m *= (1 + (layer === 0 ? necro.armor : necro.body)) * (1 + (loc === 0 ? necro.head : loc === 1 ? necro.chest : necro.limb)) * (1 + necro.enemy);
      return m;
    };
    const plain = WN * RN * PN === 1;
    // 苦痛：每個部位每張卡記每一層到什麼時候（時間只會往前，過期的直接丟）
    const aff = [], bur = [];
    ids.forEach((id, di) => { const c = SK[id].cat; if (c === 'Affliction') aff.push({ id, di, s: SK[id] }); else if (c === 'Burst') bur.push({ id, di, s: SK[id] }); });
    const nA = aff.length, nB = bur.length, aix = Object.fromEntries(aff.map((a, i) => [a.id, i]));
    const cnt = new Int32Array(8 * nA), minEnd = new Float64Array(8 * nA), ends = [], keyN = new Int8Array(8), keys = new Int8Array(8 * nA), seen = new Uint8Array(8 * nA), fuseStart = new Float64Array(8), since = new Float64Array(8);
    for (let j = 0; j < 8 * nA; j++) ends.push([]);
    const live = (j, t) => { let n = cnt[j]; if (n === 0 || minEnd[j] > t) return n;
      const e = ends[j]; let k = 0, mn = Infinity; for (let i = 0; i < n; i++) { const x = e[i]; if (x > t) { e[k++] = x; if (x < mn) mn = x; } } cnt[j] = k; minEnd[j] = mn; return k; };
    const afflicted = t => { let n = 0; for (let l = 0; l < 8; l++) for (let c = 0; c < nA; c++) if (live(l * nA + c, t)) { n++; break; } return n; };
    const iRune = hasRune ? aix.RuneAttack : 0, iPot = hasPotion ? aix.MagicPotion : 0, iSand = hasSands ? aix.SandsOfTime : 0, iFuse = hasFuse ? aix.Fuse : -1;
    const weakenEnd = new Float64Array(8);
    const mult = (kind, loc, t) => {
      let k = kind * 8 + loc, w = 0, r = 0, p = 0;
      if (!plain) { if (hasWeaken) { w = weakenEnd[loc] > t ? 1 : 0; k = k * 2 + w; } if (hasRune) { r = live(loc * nA + iRune, t); k = k * RN + r; } if (hasPotion) { p = live(loc * nA + iPot, t); k = k * PN + p; } }
      const mt = S.mt, v = mt[k]; if (v === v) return v;
      return mt[k] = multRaw(kind, loc, w, r, p);
    };
    const hp = new Float64Array(16), pd = new Float64Array(8), track = !!opt.trackPart;
    const rawHit = (loc, d) => {
      if (!useHp) { if(opt.trackBounds && d>0)pd[loc]+=d; return d; }
      const y = S.lay[loc];
      if (y === 2) return 0;
      if (hpHas[loc] === 0 || !(d > 0)) { if(opt.trackBounds && d>0)pd[loc]+=d; return d; }
      const i = loc * 2 + (y === 0 ? 0 : 1); pd[loc] += d;
      const h = hp[i]; if (d < h) { hp[i] = h - d; return d; }
      hp[i] = 0; const ny = y === 0 && hp[i + 1] > 0 ? 1 : 2, nk = loc * 4 + ny;
      let nx = S.next.get(nk); if (!nx) { const lay = S.lay.slice(); lay[loc] = ny; S.next.set(nk, nx = stateOf(lay)); }
      S = nx; return h;
    };
    const dealt = opt.trackDamage ? new Float64Array(8) : null;
    const weights = ids.map(id => cal ? cal.card[id] || 1 : 1);
    const hit = dealt ? (loc, d, di = -1) => {
      const got = rawHit(loc, d);
      dealt[loc] += got * (di < 0 ? (cal ? cal.tap : 1) : weights[di]);
      return got;
    } : rawHit;
    const bcm = (has.has('BurstBoost') ? 1.3 : 1) * (has.has('ExecutionersAxe') ? 1.1 : 1) * (1 + (buff.burstChance || 0));
    const acm = (P.affChanceMax ? Math.max(has.has('MentalFocus') ? 1.3 : 1, has.has('InnerTruth') ? 1.1 : 1) : (has.has('MentalFocus') ? 1.3 : 1) * (has.has('InnerTruth') ? 1.1 : 1)) * (1 + (buff.affChance || 0));
    const rnd = P.burstRandom || [], jit = P.burstJitter != null, J = P.burstJitter;
    const CODE = { Haymaker: 1, CelestialStatic: 2, WhipOfLightning: 3 }, FX = { MoonBeam: 1, SkullBash: 2, RazorWind: 3, LimbBurst: 4, FlakShot: 5, Fragmentize: 6, BarbedMorningstar: 7, MirrorForce: 8, BurstCount: 9, ChainLightning: 10, Purify: 11 };
    const lvs = (id, f) => Float64Array.from({ length: PN }, (_, p) => f(eff(id, p)));
    const nb = Math.max(1, nB), bCode = new Int8Array(nb), bFx = new Int8Array(nb), bJit = new Uint8Array(nb), bCh = new Float64Array(nb), bCh5 = new Float64Array(nb), bDi = new Int8Array(nb), acc = new Float64Array(nb), thr = new Float64Array(nb), bWeak = new Uint8Array(nb), bPow = [];
    bur.forEach(({ id, di, s }, i) => { bCode[i] = CODE[id] || 0; bFx[i] = FX[id] || 0; bJit[i] = jit && !rnd.includes(id) ? 1 : 0; bCh[i] = s.ch * bcm; bCh5[i] = s.ch * bcm * 0.5; bDi[i] = di; bWeak[i] = id === 'Weaken' ? 1 : 0; bPow.push(lvs(id, lv => P.burst * (P.k[id] || 1) * A(id, lv) * tau)); });
    const barbS = targetsN => targetsN === 1 ? (P.cbSands1 ?? 1) : targetsN >= 4 ? (P.cbSands4 ?? 1) : 1;
    const AK = { Shadow: 1, RuinousRust: 2, PlagueAttack: 3, DecayingAttack: 4, Disease: 5, Fuse: 6 };
    const aKind = aff.map(a => AK[a.id] || 0), affPow = (id, k) => lvs(id, lv => P.aff * (P.k[id] || 1) * (id === 'CosmicBarb' && hasSands ? k : 1) * A(id, lv) * tau);
    const aPow = aff.map(({ id }) => affPow(id, 1)), iBarb = hasSands && has.has('CosmicBarb') ? aix.CosmicBarb : -1;
    const aDi = aff.map(a => a.di), aCh = aff.map(a => a.s.ch * acm), aCh5 = aff.map(a => a.s.ch * acm * 0.5), aStk = aff.map(a => a.s.stk);
    const aDur = aff.map(({ id, s }) => { let d = s.dur; if (id === 'PowerBubble' && P.bubbleDur) d = P.bubbleDur; if (id !== 'Fuse' && buff.affDuration) d *= 1 + buff.affDuration; return d; });
    const aSand = aff.map(({ id }) => hasSands && id !== 'SandsOfTime' && !(P.sandsSkip || []).includes(id) && !P.sandsNoNew), aDur2 = aDur.map(d => d * (P.sandsMul || 2));
    const aRef = aff.map(a => a.id === 'PoisonAttack' || a.id === 'PowerBubble'), aBub = aff.map(a => a.id === 'PowerBubble'), aSwarm = aff.map(a => a.id === 'Swarm'), aDis = aff.map(a => a.id === 'Disease'), aBurn = aff.map(a => a.id === 'BurningAttack'), aPlg = aff.map(a => a.id === 'PlagueAttack');
    const bubPow = has.has('PowerBubble') ? lvs('PowerBubble', lv => 26 * P.aff * A('PowerBubble', lv) * tau) : null, fusePow = hasFuse ? lvs('Fuse', lv => P.aff * (P.k.Fuse || 1) * A('Fuse', lv) * tau) : null;
    const pow12 = Float64Array.from({ length: 32 }, (_, n) => Math.pow(1.2, n)), chain = Float64Array.from({ length: 8 }, (_, n) => Math.pow(1.027, n - 1));
    if (has.has('Shadow') && SK.Shadow.stk > 31) return null;
    const ALL = [0, 1, 2, 3, 4, 5, 6, 7], spread = !nA || hasPlague || has.has('Swarm') || has.has('CosmicBarb');
    let TL = ALL, nTL = 8;
    const whipWide = P.whipOpen && nA > 0 && (P.whipOpenCards || ['BurningAttack', 'Swarm', 'RuinousRust']).some(c => has.has(c));
    // 腐敗突擊：部位目前這一層缺血比例（跟 raidsim.js 的 missOf 一樣）
    const missMax = new Float64Array(16), missIni = new Float64Array(16).fill(NaN), missStart = new Float64Array(16);
    if (has.has('DecayingAttack')) LOCS.forEach((l, i) => { for (let k = 0; k < 2; k++) { const j = i * 2 + k; missMax[j] = opt.hpMax?.[l]?.[k] > 0 ? opt.hpMax[l][k] : 0; const pr = opt.miss?.[l], v = Array.isArray(pr) ? pr[k] : pr; if (v != null && Number.isFinite(+v)) missIni[j] = +v; missStart[j] = opt.hp?.[l]?.[k] > 0 ? opt.hp[l][k] : 0; } });
    const missOf = l => { const j = l * 2 + (S.lay[l] === 1 ? 1 : 0), h = hpHas[l]; if (h && missMax[j] > 0) return 1 - hp[j] / missMax[j]; const v = missIni[j]; if (v !== v) return null; return missStart[j] > 0 && h ? 1 - (1 - v) * (hp[j] / missStart[j]) : v; };
    const by = new Float64Array(N), tapK = P.tapK || 1, hist = new Int8Array(taps + 1), pick = new Int8Array(8);
    const deckK = P.deckK ? P.deckK[opt.deck.map(d => d[0]).sort().join('+')] : null;
    let scale = 1, calF = 1;
    // 倍率表只有圖騰之力跟打哪裡有關（第一個部位），那張表每個種子都會清掉，所以換打法不用清
    const aim = (targets) => {
      const tg = (targets || []).map(l => LI[l]); if (!tg.length || tg.includes(undefined)) return false;
      T = Int8Array.from(tg); nT = tg.length; TL = spread ? ALL : ALL.filter(l => tg.includes(l)); nTL = TL.length;
      if (iBarb >= 0) aPow[iBarb] = affPow('CosmicBarb', barbS(nT));
      scale = P.deckK ? deckKf(deckK, nT) : 1; calF = cal ? deckKf(cal.deck, nT) * cal.factor : 1; return true;
    };
    if (!aim(opt.targets)) return null;
    let rs = 0;
    const R = () => { rs ^= rs << 13; rs ^= rs >>> 17; rs ^= rs << 5; return (rs >>> 0) / 4294967296; };
    const add = (loc, a, t) => {
      const j = loc * nA + a; let dur = aDur[a];
      if (aSand[a]) { let on = false; if (P.sandsGlobal) { for (let l = 0; l < 8; l++) if (live(l * nA + iSand, t)) { on = true; break; } } else on = live(loc * nA + iSand, t) > 0; if (on) dur = aDur2[a]; }
      let n = live(j, t); const e = ends[j], end = t + dur;
      if (aRef[a]) { for (let i = 0; i < n; i++) e[i] = end; if (n) minEnd[j] = end; }
      if (a === iFuse && n) { if (P.fuseKeep) return; e[0] = end; minEnd[j] = end; if (P.fuseReset) fuseStart[loc] = t; return; }
      if (n >= aStk[a]) {
        if (aSwarm[a]) { let m = 0; for (let x = 0; x < 8; x++) if (x !== loc && S.lay[x] < 2 && live(x * nA + a, t) < aStk[a]) pick[m++] = x; if (m) return add(pick[Math.floor(R() * m)], a, t); }
        let q = 0; for (let i = 1; i < n; i++) if (e[i] < e[q]) q = i;
        e[q] = e[--n]; let mn = Infinity; for (let i = 0; i < n; i++) if (e[i] < mn) mn = e[i]; minEnd[j] = mn;
      }
      if (aDis[a] && !n) since[loc] = t;
      if (a === iFuse) fuseStart[loc] = t;
      e[n] = end; if (!n || end < minEnd[j]) minEnd[j] = end; cnt[j] = n + 1;
      if (!seen[j]) { seen[j] = 1; keys[loc * nA + keyN[loc]++] = a; }
      if (aBub[a] && n + 1 >= 5) { by[aDi[a]] += hit(loc, bubPow[hasPotion ? live(loc * nA + iPot, t) : 0] * mult(AFF, loc, t), aDi[a]); cnt[j] = 0; }
    };
    let burstN = 0, hay = 0, charge = 0, tap = 0, histN = 0, hitBits = 0, hitN = 0;
    // Static burst-only decks: precompute hit values and use the same tap/RNG/addition order.
    const simple = !useHp && !nA && !hasAstral && !hasTotem && !hasWeaken && bur.every((b,i)=>bCode[i]<=2&&bFx[i]<=8&&bFx[i]!==5);
    const tD=simple?ALL.map(l=>tau*mult(TAP,l,0)*tapK):null;
    const bD=simple?bur.map((b,i)=>ALL.map(l=>{
      let m=1;const layer=S0.lay[l];
      switch(bFx[i]){
        case 1: if(l===1||isArm(l))m=1.5;break;
        case 2: if(l===0||isLeg(l))m=1.5;break;
        case 3: if(layer===1)m=1.5;break;
        case 4: if(isLimb(l))m=1.5;break;
        case 6: if(layer===0)m=S0.cur[l]?1.5*1.25:1.5;break;
        case 7: m=layer===0?1+0.15*Math.min(5,S0.body):1+0.15*Math.min(5,S0.armor);break;
        case 8: m=1+(opt.mirror||0);break;
      }
      return bPow[i][0]*m*mult(BURST,l,0);
    })):null;
    const simpleClick=loc=>{
      const d=tD[loc];tap+=d;
      if(opt.trackBounds&&d>0)pd[loc]+=d;
      if(dealt)dealt[loc]+=d*(cal?cal.tap:1);
      for(let b=0;b<nB;b++){
        const c=bCode[b];
        if(c===1){if(++hay<70)continue;hay=0;}
        else if(c===2){charge=Math.min(100,charge+1);if(charge<8)continue;charge-=8;}
        else if(bJit[b]){const x=acc[b]+bCh[b];let q=thr[b];if(q!==q)q=thr[b]=1+J*(2*R()-1)-R();if(!(x>=q)){acc[b]=x;continue;}acc[b]=x-q;thr[b]=1+J*(2*R()-1);}
        else if(!(R()<bCh[b]))continue;
        const v=bD[b][loc],di=bDi[b];by[di]+=v;
        if(opt.trackBounds&&v>0)pd[loc]+=v;
        if(dealt)dealt[loc]+=v*weights[di];
      }
    };
    const click = (loc, t, bonus) => {
      const layer = S.lay[loc];
      if (useHp && layer === 2) return;
      tap += hit(loc, tau * mult(TAP, loc, t) * tapK);
      if (!bonus) { if (hasAstral) hist[histN++] = loc; if (!(hitBits & 1 << loc)) { hitBits |= 1 << loc; hitN++; } }
      for (let b = 0; b < nB; b++) {
        const c = bCode[b];
        if (c === 0) {
          if (bJit[b] && !bonus) { const x = acc[b] + bCh[b]; let q = thr[b]; if (q !== q) q = thr[b] = 1 + J * (2 * R() - 1) - R(); if (!(x >= q)) { acc[b] = x; continue; } acc[b] = x - q; thr[b] = 1 + J * (2 * R() - 1); }
          else if (!(R() < (bonus ? bCh5[b] : bCh[b]))) continue;
        } else if (c === 1) { if (bonus && !P.haymakerBonus || ++hay < 70) continue; hay = 0; }
        else if (c === 2) { charge = Math.min(100, charge + 1); if (charge < 8) continue; charge -= 8; }
        else { const ap = afflicted(t), n = whipWide ? Math.max(ap, S.open) : ap; if (!(R() < (0.02 + Math.min(0.10, 0.02 * n)) * bcm * (bonus ? 0.5 : 1))) continue; }
        burstN++;
        const pw = bPow[b][hasPotion ? live(loc * nA + iPot, t) : 0], di = bDi[b]; let m = 1;
        switch (bFx[b]) {
          case 1: if (loc === 1 || isArm(loc)) m = 1.5; break;
          case 2: if (loc === 0 || isLeg(loc)) m = 1.5; break;
          case 3: if (layer === 1) m = 1.5; break;
          case 4: if (isLimb(loc)) m = 1.5; break;
          case 5: if (P.flakArmor && layer === 0) m = P.flakArmor; break;
          case 6: if (layer === 0) m = S.cur[loc] ? 1.5 * 1.25 : 1.5; break;
          case 7: m = layer === 0 ? 1 + 0.15 * Math.min(5, S.body) : 1 + 0.15 * Math.min(5, S.armor); break;
          case 8: m = 1 + (opt.mirror || 0); break;
          case 9: m = 1 + 0.04 * burstN; break;
          case 10: m = chain[Math.min(6, hitN || 1)]; break;
          case 11: { let n = 0; for (let a = 0; a < nA; a++) { const j = loc * nA + a; n += live(j, t); cnt[j] = 0; } m = 1 + n; }
        }
        by[di] += hit(loc, pw * m * mult(BURST, loc, t), di);
        if (bFx[b] === 5 && layer === 0 && P.flakRicochet !== false) { let n = 0; for (let x = 0; x < 8; x++) if (S.lay[x] === 1) pick[n++] = x; if (n) { const x = pick[Math.floor(R() * n)]; by[di] += hit(x, pw * mult(BURST, x, t), di); } }
        if (bWeak[b]) weakenEnd[loc] = t + P.weakenDur;
      }
      for (let a = 0; a < nA; a++) {
        let ch = bonus ? aCh5[a] : aCh[a];
        if (aBurn[a]) { let n = 0; for (let l = 0; l < 8; l++) if (live(l * nA + a, t)) n++; ch = (aff[a].s.ch + 0.02 * Math.min(6, n)) * acm * (bonus ? 0.5 : 1); }
        if (!(R() < ch)) continue;
        add(loc, a, t);
        if (aPlg[a] && P.plagueSpread && R() < (P.plagueSpreadP ?? 1)) { let n = 0; for (let x = 0; x < 8; x++) if (x !== loc && S.lay[x] < 2) pick[n++] = x; if (n) add(pick[Math.floor(R() * n)], a, t); }
      }
    };
    const plagueCap = P.plagueCap || 6, durX = 1 + (P.fuseDurX ?? 1) * (buff.affDuration || 0);   // fuseDurX：苦痛持續時間場，引爆時每秒加成吃到幾成的延長（跟 raidsim.js 一樣）
    const run = (seed) => {
      let s = (seed || 1) >>> 0; s = Math.imul(s ^ (s >>> 16), 0x45d9f3b) >>> 0; s = Math.imul(s ^ (s >>> 16), 0x45d9f3b) >>> 0; rs = (s ^ (s >>> 16)) >>> 0 || 1;
      if (hasTotem) for (const x of states.values()) x.mt.fill(NaN);
      if (P.totemLambda && hasTotem) { const L = Math.exp(-P.totemLambda); let k = 0, p = 1; do { k++; p *= R(); } while (p > L); totemLuck = (k - 1) / P.totemLambda; }
      S = S0; hp.set(hp0); pd.fill(0); if (dealt) dealt.fill(0); by.fill(0); acc.fill(0); thr.fill(NaN); weakenEnd.fill(-1); cnt.fill(0); keyN.fill(0); seen.fill(0);
      burstN = hay = charge = tap = histN = hitBits = hitN = 0;
      const fuseEven = hasFuse && nT > 1 ? (P.fuseEven ?? 1) : 1;   // 跟 raidsim.js 一樣：平均輪流點時核融炸彈打折
      if(simple){for(let i=0,ti=0;i<taps;i++){simpleClick(T[ti]);if(++ti===nT)ti=0;}}
      else for (let i = 0, ti = 0; i < taps; i++) {
        const t = i * dt;
        if (hasFuse) for (let q = 0; q < nTL; q++) { const l = TL[q], j = l * nA + iFuse; if (!cnt[j]) continue; const end = ends[j][0]; if (end > t + 1e-9) continue; cnt[j] = 0;
          by[aDi[iFuse]] += hit(l, fusePow[hasPotion ? live(l * nA + iPot, t) : 0] * (1 + 0.5 * (end - fuseStart[l]) * durX) * mult(AFF, l, t) * fuseEven, aDi[iFuse]); }
        click(T[ti], t, false); if (++ti === nT) ti = 0;
        if (hasAstral && (i + 1) % 5 === 0 && histN) click(hist[Math.floor(R() * histN)], t, true);
        if (!nA) continue;
        const ap = hasPlague ? afflicted(t) : 0;
        for (let q = 0; q < nTL; q++) {
          const l = TL[q], kn = keyN[l];
          for (let ki = 0; ki < kn; ki++) {
            const a = keys[l * nA + ki], kd = aKind[a]; if (kd === 6) continue;
            const n = live(l * nA + a, t); if (!n || useHp && S.lay[l] === 2) continue;
            let m = 1, d = n;
            if (kd === 1) m = pow12[n];
            else if (kd === 2) { if (S.cur[l] && S.lay[l] === 0) m = 1.5; }
            else if (kd === 3) m = 1 + 0.1467 * Math.min(plagueCap, P.plagueOpen ? Math.max(ap, S.open) : ap);
            else if (kd === 4) { const ms = missOf(l); m = ms != null ? (P.decayK ?? 1) * Math.min(P.decayCap ?? 0.7, Math.max(0, ms)) : P.decayMissing; }
            else if (kd === 5) d = n * (1 + 0.13 * (t - since[l]));
            by[aDi[a]] += hit(l, aPow[a][hasPotion ? live(l * nA + iPot, t) : 0] * d * m * dt * mult(AFF, l, t), aDi[a]);
          }
        }
      }
      let sum = 0; for (let i = 0; i < N; i++) sum += by[i];
      const o = { tap, by: {}, total: tap + sum };
      if (scale !== 1) { o.tap *= scale; o.total *= scale; for (let i = 0; i < N; i++) by[i] *= scale; }
      if (cal) { o.tap *= cal.tap * calF; o.total = o.tap; for (let i = 0; i < N; i++) { by[i] *= (cal.card[ids[i]] || 1) * calF; o.total += by[i]; } }
      for (let i = 0; i < N; i++) o.by[ids[i]] = by[i];
      if (track) { const p = o.pd = {}; for (let l = 0; l < 8; l++) if (pd[l]) p[LOCS[l]] = pd[l]; }
      if (dealt) {
        const p = o.partDamage = {}; const sum = dealt.reduce((a,b) => a+b,0);
        if (sum > 0) for (let l=0;l<8;l++) if (dealt[l]) p[LOCS[l]] = dealt[l] * (o.total/sum);
      }
      return o;
    };
    run.aim = aim; return run;
  }
  return { compile };
})();
if (typeof module !== 'undefined') module.exports = FastSim;
