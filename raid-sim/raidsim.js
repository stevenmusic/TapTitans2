// 校正係數：calibration.json（攻擊紀錄擬合）；卡片數值：skills.json（CSV A 值）、cardspec.json（遊戲卡片說明頁）
// 突襲蒙地卡羅模擬 v2：遊戲卡片說明頁的機制＋CSV A 值（第二數值＝固定比例×A）
let SK = typeof require === 'function' ? require('./skills.json') : null;   // 網頁：RaidSim.init(skills)
const A = (id, lv) => { const s = SK[id]; return s ? s.a[Math.max(1, Math.min(150, Math.round(lv))) - 1] : 0; };
const isHead = (l) => l === 'Head', isTorso = (l) => l === 'ChestUpper';
const isLimb = (l) => !isHead(l) && !isTorso(l);
const isArm = (l) => /^Arm|^Hand/.test(l), isLeg = (l) => /^Leg/.test(l);
const LOCS = ['Head', 'ChestUpper', 'ArmUpperLeft', 'ArmUpperRight', 'HandLeft', 'HandRight', 'LegUpperLeft', 'LegUpperRight'];
const LOC_I = Object.fromEntries(LOCS.map((l, i) => [l, i])), KIND_I = { tap: 0, burst: 1, aff: 2 };
// 亂數：種子先打散（xorshift 直接吃 1000、1001… 這種連號的小數字，前面幾百個數字會偏，整批結果差到 5%）
function rng(seed) { let s = seed >>> 0; s = Math.imul(s ^ (s >>> 16), 0x45d9f3b) >>> 0; s = Math.imul(s ^ (s >>> 16), 0x45d9f3b) >>> 0; s = (s ^ (s >>> 16)) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// P：全域係數（校正用）
const P0 = { burst: 1.17, aff: 1.0, weakenDur: 3, decayMissing: 0.35, decayK: 0.58, decayCap: 0.7, potionShare: 0.25, totem: 1, additive: true, boostAdd: true, runeSelf: true, totemExtra: true, totemMode: "add", sandsSkip: ["CosmicBarb"], fuseReset: true, cbSands1: 0.68, cbSands4: 1.85, plagueSpread: true, haymakerBonus: true, whipOpen: true, totemLambda: 35, burstJitter: 0.9, k: {} };

/* opt:
   deck: [[id, lv]]
   miss: { loc: 缺失比例 | [盔甲缺失比例, 肉體缺失比例] }（可省略：腐敗突擊照部位目前這一層少了幾成算，沒給就用 P.decayMissing）
   board: { loc: { layer: 'armor'|'body'|'skeleton'|'banned', cursed: bool } }（禁打的詛咒甲：layer 'banned', cursed true）
   targets: [loc]（這組牌點擊的部位，輪流打）
   taps, dur, tau（每下點擊基礎傷害）, mirror（0～0.35）, curse: { type: 'Burst'|'Afflicted'|'Body', per }, buff: { burstChance, burstDamage, affChance, affDamage, all }
*/
function simAttack(opt, P = P0, batch) {
  const cal = opt.logCal;
  if (!cal) return simRawAttack(opt, P, batch);
  // 與紀錄的「點擊＋各卡傷害」加權一致。扣血使用未套滾動校正的傷害。
  const factor = deckKf(cal.deck, opt.targets?.length || 1) * cal.factor;
  const adjust = result => {
    result.tap *= cal.tap * factor;
    let total = result.tap;
    for (const id in result.by) {
      result.by[id] *= (cal.card[id] || 1) * factor;
      total += result.by[id];
    }
    result.total = total;
    normalizeParts(result);
    return result;
  };
  const result = simRawAttack(opt, { ...P, k: cal.k, tapK: 1, deckK: null }, batch);
  if (batch?.run) {
    const run = batch.run;
    batch.run = seed => adjust(run(seed));
  }
  return adjust(result);
}
// 紀錄沒有逐次觸控。每部位至少一次，其餘依傷害占比估計；占比只控制點擊順序。
function replayPicker(targets, parts, board, exposure) {
  if (!parts?.length || targets.length < 2) return null;
  const weights = targets.map(l => parts.reduce((n,p) => n + (p?.part === l && p.damage > 0 ? Number(p.damage) : 0), 0));
  const sum = weights.reduce((a,b) => a+b, 0);
  if (!sum) return null;
  // 苦痛延長場的多部位重播。只推估點擊分配，不改每次傷害或觸發率。
  // 同時帶兩種卡時，無法從總傷拆開兩種效應，沿用紀錄占比。
  if (exposure?.shadow) {
    // 唯一可能滿層的部位，傷害占比會低估多出的點擊。
    // 其餘情形以平方根近似反推疊層造成的非線性傷害。
    const loads = weights.map(w => w / sum * exposure.shadow);
    if (loads.filter(n => n > 1).length === 1) {
      const j = loads.findIndex(n => n > 1);
      weights[j] *= loads[j];
    } else {
      for (let j = 0; j < weights.length; j++) weights[j] = Math.sqrt(weights[j]);
    }
  } else if (exposure?.decay) {
    // 缺血越多，每次腐敗的傷害越大。與平均缺血量取平均，保留其他卡及點擊的貢獻。
    const missing = targets.map(exposure.decay);
    if (missing.every(Number.isFinite)) {
      const mean = missing.reduce((a,b) => a+b, 0) / missing.length;
      if (mean > 0) for (let j = 0; j < weights.length; j++) weights[j] *= 2 * mean / (mean + missing[j]);
    }
  }
  const credit = weights.map(() => 0);
  return i => {
    if (i < targets.length && board[targets[i]]?.layer !== 'skeleton') return targets[i];
    let best = -1, total = 0;
    for (let j=0; j<targets.length; j++) {
      if (board[targets[j]]?.layer === 'skeleton') continue;
      total += weights[j];
      credit[j] += weights[j];
      if (best < 0 || credit[j] > credit[best]) best = j;
    }
    if (best < 0) return null;
    credit[best] -= total;
    return targets[best];
  };
}
function simRawAttack(opt, P, batch) {
  // 效能：卡片數值表先存起來（跟外面的 A 完全一樣的查法，只是不用每次去大表找）；aLast：每張卡記上一次查的等級和數值，等級一樣就直接用（只在這一刀的模擬裡，等級不同就重查）
  const aTab = new Map(), aLast = new Map(); const A = (id, lv) => { let c = aLast.get(id); if (c !== undefined && c.lv === lv) return c.v; let a = aTab.get(id); if (a === undefined) { const s = SK[id]; a = s ? s.a : null; aTab.set(id, a); } const v = a ? a[Math.max(1, Math.min(150, Math.round(lv))) - 1] : 0; if (c === undefined) aLast.set(id, { lv, v }); else { c.lv = lv; c.v = v; } return v; };
  const R = rng(opt.seed || 1);
  // 圖騰之力：精靈隨機出現，每一刀出現幾隻不固定（卜瓦松分布，平均 P.totemLambda 隻）
  let totemLuck = 1;
  if (P.totemLambda && opt.deck.some(d => d[0] === 'TotemFairySkill')) { const L = Math.exp(-P.totemLambda); let k = 0, p = 1; do { k++; p *= R(); } while (p > L); totemLuck = (k - 1) / P.totemLambda; }
  let deck = opt.deck.filter(([id]) => SK[id]);
  const has = new Set(deck.map(d => d[0]));
  const lvl = Object.fromEntries(deck);
  const buff = opt.buff || {};
  // opt.hp：{ 部位: [盔甲剩多少, 肉體剩多少] }（沒給的部位當作打不完）。一刀之內盔甲打完就變肉體（盔甲卡失效、帶刺的晨星等部位數跟著變），肉體打完變骨架（之後打在上面是 0）
  const hpL = opt.hp ? {} : null;
  // 層別改變時整筆替換，只需複製最外層。
  const board = opt.hp ? { ...opt.board } : opt.board;
  if (hpL) for (const l in opt.hp) { const h = opt.hp[l]; if (h && board[l] && (board[l].layer === 'armor' || board[l].layer === 'body')) { hpL[l] = [Math.max(0, +h[0] || 0), Math.max(0, +h[1] || 0)];
    if (board[l].layer === 'armor' && !(hpL[l][0] > 0)) board[l] = { layer: hpL[l][1] > 0 ? 'body' : 'skeleton', cursed: false };   // 盔甲已經打光（例如前面的組打掉了）：一開始就是肉體
    else if (board[l].layer === 'body' && !(hpL[l][1] > 0)) board[l] = { layer: 'skeleton', cursed: false }; } }
  // opt.miss：{ 部位: 目前這一層缺失比例 0～1 }，或 [盔甲缺失比例, 肉體缺失比例]（一刀之內破甲後改用肉體的）；腐敗突擊用
  // 腐敗每次結算讀取該部位當前層。舊紀錄只有起始缺血比例時，依剩血推回上限。
  const missOf = l => {
    const i = board[l]?.layer === 'body' ? 1 : 0;
    const remaining = hpL?.[l]?.[i], max = opt.hpMax?.[l]?.[i];
    if (remaining != null && max > 0) return 1 - remaining / max;
    const pair = opt.miss?.[l];
    const initial = Array.isArray(pair) ? pair[i] : pair;
    if (initial == null || !Number.isFinite(+initial)) return null;
    const start = opt.hp?.[l]?.[i];
    return start > 0 && remaining != null ? 1 - (1 - initial) * (remaining / start) : +initial;
  };
  const targets = (opt.targets && opt.targets.length) ? opt.targets : LOCS.filter(l => board[l] && board[l].layer !== 'banned' && board[l].layer !== 'skeleton');
  const layerOf = (l) => board[l] ? board[l].layer : 'body';
  let cursedOpenN = LOCS.filter(l => board[l] && board[l].cursed && (board[l].layer === 'armor' || board[l].layer === 'banned')).length; const cursedOpen = () => cursedOpenN;   // 盤面只在部位打破時變：重算一次
  let openN = LOCS.filter(x => board[x] && board[x].layer !== 'banned' && board[x].layer !== 'skeleton').length;
  // 禁打只是公會標記：遊戲照部位實際的狀態數（under），帶刺的晨星、瘋狂無效、凱旋行軍都算進去
  // （M-46：打肉體、盤面 0 盔甲但禁打的頭還有盔甲，帶刺的晨星實際 1.15～1.30 倍＝1＋0.15×禁打部位數）
  const realLayer = (l) => board[l] ? (board[l].layer === 'banned' ? board[l].under : board[l].layer) : null;
  let nBody = LOCS.filter(l => realLayer(l) === 'body').length;
  let nSkel = LOCS.filter(l => realLayer(l) === 'skeleton').length;
  let nArmor = LOCS.filter(l => realLayer(l) === 'armor').length;
  const hasBurstCard = deck.some(([id]) => SK[id].cat === 'Burst'), hasAffCard = deck.some(([id]) => SK[id].cat === 'Affliction');
  // 效能：點擊迴圈裡不要每下都掃整副牌、查大表：先把爆裂卡、苦痛卡挑出來（順序跟牌組一樣，亂數抽的順序不變）
  const burstRand = P.burstRandom || [];
  const burstDeck = deck.filter(([id]) => SK[id].cat === 'Burst').map(([id]) => ({ id, s: SK[id], rnd: burstRand.includes(id), acc: 0, thr: null }));   // acc、thr：累積觸發機率、門檻（原本放在以卡片名稱為鍵的物件）
  const affDeck = deck.filter(([id]) => SK[id].cat === 'Affliction').map(([id]) => [id, SK[id]]);
  const hasAstral = has.has('AstralEcho'), hasPlague = has.has('PlagueAttack');
  /* 腐蝕性氣泡不照王修正：之前量到 Klonk／Terro 偏高 12～14% 是網頁用「現在」的帳號資料重算舊刀的落差（伺服器照當時資料算的 Klonk 1.018、Terro 1.010），王的差別死靈熊研究已經算進去 */
  const dt = opt.dur / opt.taps;
  const out = { tap: 0, by: {} }; deck.forEach(([id]) => { out.by[id] = 0; });
  // 等級：放大（MagicPotion）每層讓其他卡等級 +10%×放大等級／8？——用 P.potionShare 調
  const effLv = (id, t, loc) => {
    let lv = lvl[id];
    if (has.has('MagicPotion') && id !== 'MagicPotion') {
      const n = liveCount(loc, 'MagicPotion', t);
      if (n) lv += lvl.MagicPotion * 0.10 * n * P.potionShare;
    }
    return lv;
  };
  // 苦痛層：stacks[loc][id] = [{ end, start }]
  const stacks = {}, sKeys = {}; LOCS.forEach(l => { stacks[l] = {}; sKeys[l] = []; });   // sKeys：每個部位出現過的苦痛卡（順序跟 for-in 一樣是加入順序；鍵只會在 addStack 新增、不會刪），點擊迴圈不用 for-in（效能）
  const liveCount = (l, id, t) => { const a = stacks[l][id]; if (!a) return 0; let n = 0; for (let i = 0; i < a.length; i++) if (a[i].end > t) n++; return n; };   // 不建新陣列（效能）
  const afflictedParts = (t) => { let n = 0; for (const l of LOCS) { for (const id in stacks[l]) if (liveCount(l, id, t) > 0) { n++; break; } } return n; };
  const diseaseSince = {};
  const weakenEnd = {}; LOCS.forEach(l => { weakenEnd[l] = -1; });
  // 支援、加成：回傳這一下打在 loc 的倍率
  const multRaw = (kind, loc, t, self) => {
    // 圖騰之力的精靈只出現在一個部位：同時打好幾個部位時，精靈的額外加成只有第一個部位有（基本加成照算）（攻擊紀錄：帶圖騰打兩個部位只有單打的 7 成左右）
    // 只打一個部位時，防空高砲彈射、瘟疫擴散到其他部位的傷害也不在精靈那個部位，不吃圖騰加成（快來加入！防空高砲＋先祖加護＋圖騰之力：模擬 865M、實際約 685M）
    const totemHere = has.has('TotemFairySkill') && (!P.totemOnePart || !opt.targets || !opt.targets.length || loc === opt.targets[0]);
    const layer = layerOf(loc);
    const parts = [];
    const add = (v) => parts.push(v);
    if (has.has('BurstBoost') && kind === 'burst') add(A('BurstBoost', effLv('BurstBoost', t, loc)));
    if (has.has('MentalFocus') && kind === 'aff') add(A('MentalFocus', effLv('MentalFocus', t, loc)));
    if (has.has('TriangleSupport') && (kind === 'burst' || kind === 'aff')) add(A('TriangleSupport', effLv('TriangleSupport', t, loc)));   // 三角支援：苦痛、爆裂傷害都加，不用另外湊爆裂／苦痛卡（謎樣人物 暗影＋氣體＋三角支援 實際 459M，舊規則只算 221M）
    if (has.has('LimbSupport') && isLimb(loc)) add(A('LimbSupport', effLv('LimbSupport', t, loc)));
    if (has.has('ExecutionersAxe') && (isHead(loc) || isTorso(loc))) add(A('ExecutionersAxe', effLv('ExecutionersAxe', t, loc)));
    if (has.has('InnerTruth') && (isHead(loc) || isTorso(loc))) add(A('InnerTruth', effLv('InnerTruth', t, loc)));
    if (has.has('SuperheatMetal') && layer === 'armor') add(A('SuperheatMetal', effLv('SuperheatMetal', t, loc)));
    if (has.has('SpinalTap') && layer === 'armor') { const a = A('SpinalTap', effLv('SpinalTap', t, loc)); add(a + (nSkel ? 0.5216 * a : 0)); }
    if (has.has('ImpactAttack') && layer === 'body') add(A('ImpactAttack', effLv('ImpactAttack', t, loc)));
    if (has.has('CrushingVoid')) { const a = A('CrushingVoid', effLv('CrushingVoid', t, loc)); add(a + 0.4703 * a * Math.min(6, nBody)); }
    if (has.has('FinisherAttack')) { const a = A('FinisherAttack', effLv('FinisherAttack', t, loc)); add(a + 0.1841 * a * Math.min(6, nSkel)); }
    if (has.has('TeamTactics')) add(A('TeamTactics', effLv('TeamTactics', t, loc)));
    if (has.has('AstralEcho')) add(A('AstralEcho', effLv('AstralEcho', t, loc)));
    if (has.has('BattleDrums')) add(A('BattleDrums', effLv('BattleDrums', t, loc)));
    if (has.has('TotemFairySkill') && P.totem) add(P.totem * A('TotemFairySkill', effLv('TotemFairySkill', t, loc)));
    // 破碎的爆炸：被打中的部位所有傷害提升（第二數值＝1.439×A）；漩渦：每層 3.421×A。P.boostAdd：跟支援卡加在一起，否則另外相乘
    // 圖騰之力：精靈與圖騰的實際效果比說明數值大，攻擊紀錄擬合：所有傷害（含點擊）再 ×(1.55＋0.25×A)
    if (buff.supportEffect) for (let i = 0; i < parts.length; i++) parts[i] *= 1 + buff.supportEffect;   // 支援效果加成場次
    let boost = 1;
    const addB = (v) => { if (P.boostAdd) parts.push(v); else boost *= 1 + v; };
    if (has.has('Weaken') && weakenEnd[loc] > t) addB(1.439 * A('Weaken', effLv('Weaken', t, loc)));
    if (has.has('RuneAttack')) { const n = liveCount(loc, 'RuneAttack', t) - (self === 'RuneAttack' && !P.runeSelf ? 1 : 0); if (n > 0) addB(3.421 * A('RuneAttack', effLv('RuneAttack', t, loc)) * n); }
    const totemA = totemHere ? A('TotemFairySkill', effLv('TotemFairySkill', t, loc)) : 0;
    const totemX = totemHere && P.totemExtra && P.totemMode !== 'add' ? 1.55 + 0.25 * totemA : 1;
    if (totemHere && P.totemExtra && P.totemMode === 'add') parts.push(((((P.totemC0 != null ? P.totemC0 : 0.55) + (P.totemC1 != null ? P.totemC1 : 0.25) * totemA) * (1 + totemA) * (P.totemAddC || 1) + totemA) * totemLuck - totemA) * (1 + (buff.supportEffect || 0)));   // 精靈隨機出現：這一刀的圖騰效果×(精靈數／平均)
    let m = totemX * (P.additive ? 1 + parts.reduce((a, b) => a + b, 0) : parts.reduce((a, b) => a * (1 + b), 1)) * boost;
    // 場次加成
    if (kind === 'burst' && buff.burstDamage) m *= 1 + buff.burstDamage;
    if (kind === 'aff' && buff.affDamage) m *= 1 + buff.affDamage;
    if (buff.all) m *= 1 + buff.all;
    // 詛咒
    const cu = opt.curse, n = cu ? cursedOpen() : 0;
    if (n) {
      if (cu.type === 'Burst' && kind === 'burst') m *= Math.max(0.05, 1 - cu.per * n);
      if (cu.type === 'Afflicted' && kind === 'aff') m *= Math.max(0.05, 1 - cu.per * n);
      if (cu.type === 'Body' && layer === 'body') m *= Math.max(0.05, 1 - cu.per * n);
    }
    // 死靈熊研究：照這一下打到的部位、層別、這隻王（每個人實際點到的研究）
    const nc = opt.necro;
    if (nc) m *= (1 + (layer === 'armor' ? nc.armor : nc.body)) * (1 + (isHead(loc) ? nc.head : isTorso(loc) ? nc.chest : nc.limb)) * (1 + nc.enemy);
    return m;
  };
  // 倍率只跟這幾件事有關：種類、部位、虛弱有沒有在、這個部位的漩渦層數、放大層數（一刀之內其他都固定）→ 同樣條件只算一次（結果完全一樣，效能）
  const multMemo = new Map(), hasWeaken = has.has('Weaken'), hasRune = has.has('RuneAttack'), hasPotion = has.has('MagicPotion');
  // 沒有會改變倍率的疊層時，直接依種類與位置取值。破甲、變骨架時一併清空。
  const fixed = !hasWeaken && !hasRune && !hasPotion ? { tap: {}, burst: {}, aff: {} } : null;
  const mult = (kind, loc, t, self) => {
    if (fixed) return fixed[kind][loc] ??= multRaw(kind, loc, t, self);
    const key = (((((KIND_I[kind] * 8 + LOC_I[loc]) * 2 + (hasWeaken && weakenEnd[loc] > t ? 1 : 0)) * 64 + (hasRune ? liveCount(loc, 'RuneAttack', t) : 0)) * 2 + (hasRune && self === 'RuneAttack' && !P.runeSelf ? 1 : 0)) * 64) + (hasPotion ? liveCount(loc, 'MagicPotion', t) : 0);   // 數字當索引（比字串快）
    let v = multMemo.get(key);
    if (v === undefined) { v = multRaw(kind, loc, t, self); multMemo.set(key, v); }
    return v;
  };
  // 傷害打到部位上：扣這個部位剩的血；盔甲打完變肉體、肉體打完變骨架（倍率、部位數重算）。回傳實際算進去的傷害（骨架、打不到的部分是 0）
  // opt.trackPart：記每個部位扣了多少血（out.pd，推薦沿用舊結果用：扣的血比剩血少，剩血多少都不影響結果）；不影響任何結果
  const pd = opt.trackPart ? {} : null;
  const rawHit = (loc, d) => {
    if (!hpL || !hpL[loc] || !(d > 0)) {const v=board[loc] && board[loc].layer === 'skeleton' && hpL ? 0 : d;if(opt.trackBounds&&pd&&v>0)pd[loc]=(pd[loc]||0)+v;return v;}
    const h = hpL[loc], b = board[loc];
    if (b.layer === 'skeleton') return 0;
    const i = b.layer === 'armor' ? 0 : 1;
    if (pd) pd[loc] = (pd[loc] || 0) + d;   // 這一下要扣的量（打完這一層時實際扣得比較少，記多一點只會比較保守）
    if (d < h[i]) { h[i] -= d; return d; }
    // P.layerFixed：整刀照出刀時的層別（遊戲把破甲後的傷害也記成打在盔甲，盔甲加成整刀有效）：盔甲打完，剩下的傷害繼續扣肉體，層別不變
    if (P.layerFixed && i === 0) { const a = h[0]; h[0] = 0; const bb = Math.min(d - a, h[1]); h[1] -= bb; return a + bb; }
    const got = h[i]; h[i] = 0;
    board[loc] = { layer: i === 0 ? (h[1] > 0 ? 'body' : 'skeleton') : 'skeleton', cursed: false };   // 這一下剩下的部分不再往下打（下一下才照新的層算）
    nBody = LOCS.filter(l => realLayer(l) === 'body').length; nSkel = LOCS.filter(l => realLayer(l) === 'skeleton').length; nArmor = LOCS.filter(l => realLayer(l) === 'armor').length;
    cursedOpenN = LOCS.filter(l => board[l] && board[l].cursed && (board[l].layer === 'armor' || board[l].layer === 'banned')).length;
    openN = LOCS.filter(x => board[x] && board[x].layer !== 'banned' && board[x].layer !== 'skeleton').length;
    multMemo.clear();
    if (fixed) { fixed.tap = {}; fixed.burst = {}; fixed.aff = {}; }
    return got;
  };
  // 精算專用：真正造成的傷害（非快取用的預扣 pd），各卡共用校正各自加權。
  const dealt = opt.trackDamage ? {} : null, cal = opt.logCal;
  const hit = dealt ? (loc, d, id) => {
    const got = rawHit(loc, d);
    const weight = cal ? (id ? cal.card[id] || 1 : cal.tap) : 1;
    dealt[loc] = (dealt[loc] || 0) + got * weight;
    return got;
  } : rawHit;
  let burstChanceMult = (has.has('BurstBoost') ? 1.3 : 1) * (has.has('ExecutionersAxe') ? 1.1 : 1) * (1 + (buff.burstChance || 0));
  // 苦痛觸發機率加成：變質氣體 ×1.3、靈魂之火 ×1.1 同時帶時只取最高（P.affChanceMax；攻擊紀錄：兩張都帶時毀了雨、電擊都比只帶變質氣體少約 9%＝1.3÷1.43）
  let affChanceMult = (P.affChanceMax ? Math.max(has.has('MentalFocus') ? 1.3 : 1, has.has('InnerTruth') ? 1.1 : 1) : (has.has('MentalFocus') ? 1.3 : 1) * (has.has('InnerTruth') ? 1.1 : 1)) * (1 + (buff.affChance || 0));
  let burstCount = 0, haymaker = 0, charge = 0, tapCount = 0;
  const hasChain = has.has('ChainLightning');
  const hitHistory = [], hitSet = new Set();   // hitSet：打過的部位（跟 new Set(hitHistory) 一樣，不用每次重建）
  // 盤面不會轉層、倍率固定時，依原結算順序記錄每個部位的苦痛效果。
  const simpleTicks = fixed && !hpL && affDeck.length && !has.has('Fuse') && !has.has('Purify') && !has.has('DecayingAttack') && !P.plagueMode && (!has.has('SandsOfTime') || P.sandsNoExt);
  const effects = [];
  const addStack = (loc, id, t, inherit) => {
    const s = SK[id];
    let dur = s.dur;
    if (id === 'PowerBubble' && P.bubbleDur) dur = P.bubbleDur;   // 腐蝕性氣泡實際持續時間比卡片數值短（攻擊紀錄：打 1 個部位 實際÷模擬 1.11、5 個以上 0.82；改 2 秒後各部位數都在 ±2%；326 刀再細調成 1.85 秒，其他王打 4 個以上部位不再高估約 4%）
    // 核融炸彈：引信照卡片秒數引爆，場次苦痛持續時間只加大「每秒傷害加成」的秒數（引爆時算）。
    // M-1（+50%）14 刀：卡片實際÷模擬 1.20→0.96，其他場次 0.92～0.94；引信也延長則變 1.46，不採用。
    if (id !== 'Fuse' && buff.affDuration) dur *= 1 + buff.affDuration;
    // 時間之沙（卡片說明：其他苦痛持續時間 +100%）：有時間之沙在的時候（P.sandsGlobal：任何部位），新套上的苦痛持續時間加倍，電擊也算；P.sandsNoExt：不回頭延長已經在的苦痛
    // （M-44、M-46 帶沙 169 刀：整體誤差 0.217→0.073，電擊單打／多部位都 1.0，原本電擊＋沙漏的補丁拿掉）
    const sandsOn = inherit || has.has('SandsOfTime') && (P.sandsGlobal ? LOCS.some(l => liveCount(l, 'SandsOfTime', t)) : liveCount(loc, 'SandsOfTime', t));
    if (has.has('SandsOfTime') && id !== 'SandsOfTime' && !(P.sandsSkip || []).includes(id) && sandsOn && !P.sandsNoNew) dur *= (P.sandsMul || 2);
    const arr = (stacks[loc][id] || []).filter(x => x.end > t);
    if (id === 'SandsOfTime') { // 時間之沙：套上去時，這個部位其他苦痛延長
      if (!P.sandsNoExt) for (const l2 of (P.sandsGlobal ? LOCS : [loc])) for (const o in stacks[l2]) if (o !== 'SandsOfTime' && !(P.sandsExtSkip && o === 'CosmicBarb')) stacks[l2][o].forEach(x => { if (x.end > t) x.end += (x.end - t) * (P.sandsMul ? P.sandsMul - 1 : 1); });
    }
    if (id === 'PoisonAttack' || id === 'PowerBubble') arr.forEach(x => { x.end = t + dur; });
    // P.fuseKeep：炸彈還沒爆時再觸發，引信不重來、也不加長（照原本的時間爆）。攻擊紀錄 703 刀：重來的算法打 7～8 個部位比 4～6 個高估約 6%（苦痛持續時間場約 16%），不重來兩邊一樣
    if (id === 'Fuse' && arr.length) { if (P.fuseKeep) return; arr[0].end = t + dur; if (P.fuseReset) arr[0].start = t; stacks[loc][id] = arr; return; }
    if (arr.length >= s.stk) {
      if (id === 'Swarm') { const others = LOCS.filter(x => x !== loc && board[x] && board[x].layer !== 'banned' && board[x].layer !== 'skeleton' && liveCount(x, id, t) < s.stk); if (others.length) return addStack(others[Math.floor(R() * others.length)], id, t); }
      arr.sort((a, b) => a.end - b.end).shift();
    }
    if (id === 'Disease' && !arr.length) diseaseSince[loc] = t;   // 放射毒素：從這個部位開始中毒算時間
    arr.push({ end: t + dur, start: t });
    if (!(id in stacks[loc])) {
      sKeys[loc].push(id);
      if (simpleTicks) {
        const entry = { loc, id, order: LOC_I[loc], stacks: stacks[loc], factor: mult('aff', loc, t, id),
          strength: power[id], rust: id === 'RuinousRust' && board[loc]?.cursed && board[loc].layer === 'armor' ? 1.5 : 1 };
        effects.push(entry);
        effects.sort((a,b) => a.order - b.order);
      }
    }
    stacks[loc][id] = arr;
    if (id === 'PowerBubble' && arr.length >= 5) { // 爆開
      out.by.PowerBubble += hit(loc, 26 * P.aff * A(id, effLv(id, t, loc)) * opt.tau * mult('aff', loc, t), id);
      stacks[loc][id] = [];
    }
  };
  // 保持原本浮點乘法順序。放大會改變等級，仍逐次計算。
  const affPower = (id, lv) => P.aff * (P.k[id] || 1) * (id === 'CosmicBarb' && has.has('SandsOfTime') ? (targets.length === 1 ? (P.cbSands1 ?? 1) : targets.length >= 4 ? (P.cbSands4 ?? 1) : 1) : 1) * A(id, lv) * opt.tau;
  const power = {};
  if (!hasPotion) for (const [id] of affDeck) power[id] = affPower(id, lvl[id]);
  const staticTap = fixed && !hpL ? {} : null;
  if (staticTap) for (const loc of targets) staticTap[loc] = opt.tau * mult('tap', loc, 0) * (P.tapK || 1);
  const burstFactor = (id, loc, layer) => {
      let m = 1;
      if (id === 'MoonBeam' && (isTorso(loc) || isArm(loc))) m = 1.5;
      if (id === 'SkullBash' && (isHead(loc) || isLeg(loc))) m = 1.5;
      if (id === 'RazorWind' && layer === 'body') m = 1.5;
      if (id === 'LimbBurst' && isLimb(loc)) m = 1.5;
      if (id === 'FlakShot' && P.flakArmor && layer === 'armor') m = P.flakArmor;
      if (id === 'Fragmentize' && layer === 'armor') m = board[loc].cursed ? 1.5 * 1.25 : 1.5;
      if (id === 'BarbedMorningstar') m = layer === 'armor' ? 1 + 0.15 * Math.min(5, nBody) : 1 + 0.15 * Math.min(5, nArmor);
      if (id === 'MirrorForce') m = 1 + (opt.mirror || 0);
      return m;
  };
  // 同一打法的整批種子共用固定傷害表。每次仍依點擊、牌序抽取亂數並依原順序累加。
  if (!opt.trackDamage && !opt.trackBounds && !opt.replayParts && batch && staticTap && !affDeck.length && !hasAstral && !has.has('TotemFairySkill') &&
      burstDeck.every(b => ['MoonBeam','SkullBash','RazorWind','LimbBurst','Fragmentize','BarbedMorningstar','MirrorForce','Haymaker','CelestialStatic'].includes(b.id))) {
    const taps = targets.map(l => staticTap[l]);
    let tap = 0;
    for (let i = 0; i < opt.taps; i++) tap += taps[i % taps.length];
    const table = burstDeck.map(({id,s,rnd}) => ({
      id, chance: s.ch * burstChanceMult, jitter: !rnd && P.burstJitter != null,
      interval: id === 'Haymaker' ? 70 : id === 'CelestialStatic' ? 8 : 0,
      damage: targets.map(l => P.burst * (P.k[id] || 1) * A(id, lvl[id]) * opt.tau *
        burstFactor(id, l, layerOf(l)) * mult('burst', l, 0, id))
    }));
    const scale = P.deckK ? deckKf(P.deckK[opt.deck.map(d => d[0]).slice().sort().join('+')], targets.length) : 1;
    batch.run = seed => {
      const random = rng(seed || 1), by = { ...out.by };
      for (const b of table) { b.acc = 0; b.threshold = null; }
      for (let i = 0; i < opt.taps; i++) {
        for (const b of table) {
          if (b.interval) {
            if ((i + 1) % b.interval) continue;
          } else if (b.jitter) {
            b.acc += b.chance;
            if (b.threshold == null) b.threshold = 1 + P.burstJitter * (2 * random() - 1) - random();
            if (b.acc < b.threshold) continue;
            b.acc -= b.threshold;
            b.threshold = 1 + P.burstJitter * (2 * random() - 1);
          } else if (random() >= b.chance) continue;
          by[b.id] += b.damage[i % targets.length];
        }
      }
      const total = tap + Object.values(by).reduce((a,b) => a+b, 0);
      if (scale !== 1) for (const id in by) by[id] *= scale;
      return { tap: tap * scale, by, total: total * scale, ...(pd ? { pd: {} } : {}) };
    };
    return batch.run(opt.seed);
  }
  const doTap = (i, loc, bonus) => {
    const t = i * dt;
    const layer = layerOf(loc);
    if (hpL && board[loc] && board[loc].layer === 'skeleton') return;   // 打到骨架：沒傷害、也不會觸發卡片
    out.tap += staticTap ? (dealt || opt.trackBounds ? hit(loc, staticTap[loc]) : staticTap[loc]) : hit(loc, opt.tau * mult('tap', loc, t) * (P.tapK || 1));   // tapK：網頁用攻擊紀錄滾動校正的點擊傷害係數
    tapCount++;
    if (!bonus) { if (hasAstral) hitHistory.push(loc); if (hasChain) hitSet.add(loc); }
    const chMul = bonus ? 0.5 : 1;
    // 爆裂
    for (let di = 0; di < burstDeck.length; di++) {
      const bd = burstDeck[di], id = bd.id, s = bd.s;
      let fire = false;
      if (id === 'Haymaker') { if (!bonus || P.haymakerBonus) { haymaker++; if (haymaker >= 70) { haymaker = 0; fire = true; } } }
      else if (id === 'CelestialStatic') { charge = Math.min(100, charge + 1); if (charge >= 8) { charge -= 8; fire = true; } }   // 每下點擊 +1 充能（不分部位），滿 8 放一次（攻擊紀錄：只打肚子、頭也有約 100M，舊的「只有四肢充能」會算成 0）
      else if (id === 'WhipOfLightning') { const n = P.whipStacks ? Object.keys(stacks[loc]).reduce((x, c) => x + liveCount(loc, c, t), 0) : P.whipOpen && hasAffCard && (P.whipOpenCards || ['BurningAttack', 'Swarm', 'RuinousRust']).some(c => has.has(c)) ? Math.max(afflictedParts(t), LOCS.filter(l => board[l] && board[l].layer !== 'banned' && board[l].layer !== 'skeleton').length) : afflictedParts(t); /* 照能打的部位數只限會擴散的苦痛卡（炎燒地獄、暴食蜂擁、毀了雨：實際÷模擬 1.0～1.1）；其他苦痛卡只算真的有苦痛的部位（核融炸彈 0.68、電擊 0.34、放大 0.9 → 改了以後接近 1）；沒帶苦痛卡就只有基本 2%（junjin 雷霆之鞭＋船舷砲雨＋先祖加護：雷霆之鞭 7～10M、船舷砲雨 55～59M） */ fire = R() < (0.02 + Math.min(0.10, 0.02 * n)) * burstChanceMult * chMul; }
      // P.burstRandom（淨化爆裂）：真正隨機觸發（每下獨立機率）。規律觸發時苦痛平均只活半個間隔就被清掉，隨機觸發（無記憶性）平均活一整個間隔——
      // 攻擊紀錄：強酸侵蝕 1.47→0.99、暴食蜂擁 1.66→1.21（再加係數）、淨化爆裂本身不變，不用補丁
      else if (P.burstJitter != null && !bonus && !bd.rnd) {   // 觸發比較平均（類似保底）：累積機率，超過門檻才觸發，門檻在 1±jitter 之間隨機
        bd.acc = bd.acc + s.ch * burstChanceMult;
        if (bd.thr == null) bd.thr = 1 + P.burstJitter * (2 * R() - 1) - R();   // 第一次的門檻：起點隨機
        if (bd.acc >= bd.thr) { bd.acc -= bd.thr; bd.thr = 1 + P.burstJitter * (2 * R() - 1); fire = true; }
      }
      else fire = R() < s.ch * burstChanceMult * chMul;
      if (!fire) continue;
      burstCount++;
      let m = 1;
      const lv = effLv(id, t, loc);
      m = burstFactor(id, loc, layer);
      if (id === 'BurstCount') m = 1 + 0.04 * burstCount;
      if (id === 'ChainLightning') { const n = Math.min(6, hitSet.size || 1); m = Math.pow(1.027, n - 1); }
      if (id === 'Purify') { let n = 0; for (const c in stacks[loc]) { n += liveCount(loc, c, t); stacks[loc][c] = []; } m = 1 + n; }
      const d0 = P.burst * (P.k[id] || 1) * A(id, lv) * opt.tau * m * mult('burst', loc, t, id);
      if (!(id === 'FlakShot' && P.flakRedirect && layer === 'armor')) out.by[id] += hit(loc, d0, id);
      // 防空高砲：打到盔甲時再彈射一次（×1）到隨機部位
      // 防空高砲：打到盔甲時再彈射一次（×1），只會彈到肉體部位；盤面沒有肉體就沒有彈射
      // （攻擊紀錄 230 刀：單打一個盔甲部位時，彈射到肉體 39B、到盔甲 0；0 肉體的刀原本實際÷應打 0.77）
      if (id === 'FlakShot' && layer === 'armor' && P.flakRicochet !== false) { const o = LOCS.filter(x => board[x] && board[x].layer === 'body'); if (o.length) { const rl = o[Math.floor(R() * o.length)]; out.by[id] += hit(rl, P.burst * (P.k[id] || 1) * A(id, lv) * opt.tau * mult('burst', rl, t, id), id); } }
      if (id === 'Weaken') weakenEnd[loc] = t + P.weakenDur;
    }
    // 苦痛：加層
    for (let di = 0; di < affDeck.length; di++) {
      const id = affDeck[di][0], s = affDeck[di][1];
      let ch = s.ch;
      if (id === 'BurningAttack') ch += 0.02 * Math.min(6, LOCS.filter(l => liveCount(l, 'BurningAttack', t)).length);
      if (R() < ch * affChanceMult * chMul) {
        addStack(loc, id, t);
        // 電擊（說明：對受影響的部位造成苦痛傷害）：P.cbAffected＝所有身上有苦痛的部位都套一層
        if (id === 'CosmicBarb' && P.cbAffected) LOCS.forEach(l => { if (l !== loc && board[l] && board[l].layer !== 'banned' && board[l].layer !== 'skeleton' && Object.keys(stacks[l] || {}).some(c => c !== 'CosmicBarb' && liveCount(l, c, t))) addStack(l, id, t); });
        // 肆虐瘟疫擴散：同時傳到另一個隨機部位（禁打、骨架除外）
        if (id === 'PlagueAttack' && P.plagueSpread && R() < (P.plagueSpreadP ?? 1)) { const o = LOCS.filter(x => x !== loc && board[x] && board[x].layer !== 'banned' && board[x].layer !== 'skeleton'); if (o.length) addStack(o[Math.floor(R() * o.length)], id, t, P.plagueSpreadInherit && liveCount(loc, 'SandsOfTime', t) > 0); }
      }
    }
  };
  // 無擴散時，未點擊的部位不會產生苦痛。保留原本結算順序。
  const tickLocs = !affDeck.length || hasPlague || has.has('Swarm') || has.has('CosmicBarb') ? LOCS : LOCS.filter(k => targets.includes(k));
  const hasFuse = has.has('Fuse');
  // P.fuseEven：推薦、牌組頁假設每個部位輪流點得一樣平均，核融炸彈會比攻擊紀錄（照實際受傷部位重播）多約 2.5%；沒有重播、打 2 個部位以上時乘上這個係數，跟攻擊紀錄一致
  const fuseEven = hasFuse && !opt.replayParts?.length && targets.length > 1 ? (P.fuseEven ?? 1) : 1;
  let exposure;
  if (opt.replayParts?.length && targets.length > 1 && buff.affDuration > 0 &&
      has.has('Shadow') !== has.has('DecayingAttack')) {
    if (has.has('Shadow')) {
      const card = SK.Shadow;
      const duration = Math.min(opt.dur, card.dur * (1 + buff.affDuration));
      exposure = {shadow: card.ch * affChanceMult * duration / dt / card.stk};
    } else {
      exposure = {decay: l => {
        const missing = missOf(l);
        return missing == null ? null : Math.min(P.decayCap ?? 0.7, Math.max(0, missing));
      }};
    }
  }
  const pickReplay = replayPicker(targets, opt.replayParts, board, exposure);
  for (let i = 0; i < opt.taps; i++) {
    const t = i * dt;
    // 同一刻先引爆再敲擊，避免 addStack 把剛到期的炸彈當成過期層丟掉。
    if (hasFuse) for (const l of tickLocs) {
      const bombs = stacks[l].Fuse;
      const x = bombs && bombs[0]; // 核融炸彈每個部位最多一枚
      if (!x || x.end > t + 1e-9) continue;
      bombs.length = 0;
      const other = P.fuseStack ? Object.keys(stacks[l]).filter(c => c !== 'Fuse').reduce((n, c) => n + liveCount(l, c, t), 0) : 0;
      out.by.Fuse += hit(l, P.aff * (P.k.Fuse || 1) * A('Fuse', effLv('Fuse', t, l)) * opt.tau * (1 + 0.5 * (x.end - x.start) * (1 + (P.fuseDurX ?? 1) * (buff.affDuration || 0))) * (1 + (P.fuseStack || 0) * other) * mult('aff', l, t, 'Fuse') * fuseEven, 'Fuse');
    }
    const target = pickReplay ? pickReplay(i) : targets[i % targets.length];
    if (!target) break;
    doTap(i, target, false);
    if (hasAstral && (i + 1) % 5 === 0 && hitHistory.length) doTap(i, hitHistory[Math.floor(R() * hitHistory.length)], true);
    // 苦痛持續傷害（這一小段時間）
    if (!affDeck.length) continue;   // 效能：沒有苦痛卡就不會有任何苦痛層（只有苦痛卡會加層）
    if (simpleTicks) {
      let affected = 0, last = -1;
      for (let j = 0; j < effects.length; j++) {
        const e = effects[j], arr = e.stacks[e.id];
        if (arr !== e.arr || t >= e.expiry) {
          e.arr = arr;
          e.live = 0;
          e.expiry = Infinity;
          for (const x of arr) if (x.end > t) {
            e.live++;
            if (x.end < e.expiry) e.expiry = x.end;
          }
        }
        if (e.live && last !== e.order) { affected++; last = e.order; }
      }
      for (let j = 0; j < effects.length; j++) {
        const e = effects[j], n = e.live;
        if (!n) continue;
        let m = e.rust;
        if (e.id === 'Shadow') m = Math.pow(1.2, n);
        if (e.id === 'PlagueAttack') m = 1 + 0.1467 * Math.min(P.plagueCap || 6, P.plagueOpen ? Math.max(affected, openN) : affected);
        const dmg = e.id === 'Disease' ? n * (1 + 0.13 * (t - (diseaseSince[e.loc] ?? t))) : n;
        const damage = e.strength * dmg * m * dt * e.factor;
        out.by[e.id] += dealt || opt.trackBounds ? hit(e.loc, damage, e.id) : damage;
      }
      continue;
    }
    const ap = hasPlague ? afflictedParts(t) : 0;   // 只有肆虐瘟疫用得到
    for (const l of tickLocs) {
      const ks = sKeys[l], kn = ks.length;
      for (let ki = 0; ki < kn; ki++) { const id = ks[ki];
        const liveN = liveCount(l, id, t);
        if (id === 'Fuse') continue;
        if (!liveN || id === 'PowerBubble' && false) continue;
        const strength = hasPotion ? affPower(id, effLv(id, t, l)) : power[id];
        let m = 1;
        if (id === 'Shadow') m = Math.pow(1.2, liveN);
        if (id === 'RuinousRust' && board[l] && board[l].cursed && board[l].layer === 'armor') m = 1.5;
        if (id === 'PlagueAttack') {
          let n = P.plagueOpen ? Math.max(ap, openN) : ap;
          if (P.plagueMode === 'stacks') n = Object.keys(stacks[l]).reduce((x, c) => x + liveCount(l, c, t), 0);
          if (P.plagueMode === 'otherStacks') n = Object.keys(stacks[l]).filter(c => c !== 'PlagueAttack').reduce((x, c) => x + liveCount(l, c, t), 0) + ap;
          m = 1 + 0.1467 * Math.min(P.plagueCap || 6, n);
        }
        // 腐敗突擊：部位缺失血量越多傷害越高。有 opt.miss（這個部位目前這一層少了幾成）就照缺血比例算（最多算到 decayCap），沒有就用固定的 decayMissing（舊行為）
        if (id === 'DecayingAttack') { const ms = missOf(l); m = ms != null ? (P.decayK ?? 1) * Math.min(P.decayCap ?? 0.7, Math.max(0, ms)) : P.decayMissing; }
        let dmg = 0;
        if (id === 'Disease') dmg = liveN * (1 + 0.13 * (t - (diseaseSince[l] != null ? diseaseSince[l] : t))); else dmg = liveN;
        if (hpL && board[l] && board[l].layer === 'skeleton') continue;   // 變骨架的部位：苦痛沒傷害
        out.by[id] += hit(l, strength * dmg * m * dt * mult('aff', l, t, id), id);
      }
    }
  }
  out.total = out.tap + Object.values(out.by).reduce((a, b) => a + b, 0);
  if (pd) out.pd = pd;
  // 電擊＋時間之沙：整體準，但照第三張卡有固定偏差（攻擊紀錄：配變質氣體單打實際約 0.83 倍、配戰鼓單打約 1.2 倍），照第三張卡和單打／多部位修正
  if (P.cbsK && has.has('CosmicBarb') && has.has('SandsOfTime')) {
    const third = opt.deck.map(d => d[0]).find(c => c !== 'CosmicBarb' && c !== 'SandsOfTime');
    const k = P.cbsK[third]; const f = k ? (targets.length === 1 ? k[0] : k[1]) : 1;
    if (f && f !== 1) { out.tap *= f; out.total *= f; for (const id in out.by) out.by[id] *= f; }
  }
  // （舊補丁，calibration 已拿掉 pcK：時間之沙改成「只延長已經在的苦痛、新套上的不加倍」後不需要）肆虐瘟疫＋瘋狂無效同一組：兩張卡單獨都準，一起用時照肉體部位數會偏（攻擊紀錄：肉體 6 個以上實際約 0.91 倍、5 個 1.07 倍、4 個以下 1.1 倍）
  if (P.pcK && has.has('PlagueAttack') && has.has('CrushingVoid')) {
    const nb = Math.min(6, LOCS.filter(x => board[x] && board[x].layer === 'body').length);
    // 瘟疫＋瘋狂無效：部位剛好 6 個（能打的全部是肉體、不多不少）就是最高傷害，原本的修正（肉體 6 個以上 0.91）在這時偏低
    // （攻擊紀錄：肉體 6、能打的也只有 6 個：5 刀中位 1.08，Steven 11/12 重打兩次都約 1.09）
    const nOpen = LOCS.filter(x => board[x] && (board[x].layer === 'armor' || board[x].layer === 'body')).length;
    const f = (P.pcK[nb] || 1) * (nb >= 6 && nOpen === 6 ? (P.pc6 ?? 1.08) : 1);
    out.tap *= f; out.total *= f; for (const id in out.by) out.by[id] *= f;
  }
  // 整組修正：攻擊紀錄驗證過固定偏高／偏低的組合（至少 2 人、4 刀，偏差 7% 以上）
  // 依打的部位數：deckK 可以是數字（不分部位數），或 [f, β, x0]（f × e^(β·(ln n − x0))，n＝輪流打的部位數）
  if (P.deckK) {
    const f = deckKf(P.deckK[opt.deck.map(d => d[0]).slice().sort().join('+')], targets.length);
    if (f !== 1) { out.tap *= f; out.total *= f; for (const id in out.by) out.by[id] *= f; }
  }
  if (dealt) { out.partDamage = dealt; normalizeParts(out); }
  return out;
}
function normalizeParts(out) {
  const p = out.partDamage; if (!p) return;
  const sum = Object.values(p).reduce((a,b) => a+b,0);
  if (sum > 0) for (const l in p) p[l] *= out.total / sum;
}
function deckKf(v, n) {   // 網頁 index.html 的 raidDeckKf 一模一樣
  if (Array.isArray(v)) return v[0] * Math.exp(v[1] * (Math.log(Math.max(1, Math.min(8, n || 1))) - v[2]));
  return typeof v === 'number' && v > 0 ? v : 1;
}
function simMean(opt, runs = 30, P) {
  const acc = { tap: 0, by: {}, total: 0 };
  for (let r = 0; r < runs; r++) {
    const o = simAttack({ ...opt, seed: (opt.seed || 7) * 1000 + r + 1 }, P);
    acc.tap += o.tap / runs; acc.total += o.total / runs;
    for (const id in o.by) acc.by[id] = (acc.by[id] || 0) + o.by[id] / runs;
  }
  return acc;
}
// Undefined/null means unknown cap, but zero is a real exhausted part.
function capLimit(v) { return Number.isFinite(v) ? Math.max(0,v) : Infinity; }
// A tapped part is not always the only damage recipient. Limit to reachable HP,
// not just clicked HP. Keep the provided target cap unchanged on the plan.
function attackCap(base, targets, cap, P = P0) {
  const limit = capLimit(cap), hp = base.hpLimits;
  if (!hp || !targets?.length || !targets.every(l => Number.isFinite(hp[l]))) return limit;
  const active = l => ['armor','body'].includes(base.board?.[l]?.layer);
  const tapped = new Set(targets.filter(active));
  const selected = [...tapped].reduce((t,l)=>t+Math.max(0,hp[l]),0);
  const clicked = Math.min(limit,selected);
  if (!(clicked>0)) return 0;
  const ids = new Set((base.deck||[]).map(d=>d[0]));
  const wide = ids.has('Swarm') || (ids.has('PlagueAttack') && P.plagueSpread) || (ids.has('CosmicBarb') && P.cbAffected);
  const ricochet = ids.has('FlakShot') && P.flakRicochet!==false && [...tapped].some(l=>base.board[l].layer==='armor');
  let extra=0; for(const l of LOCS) if(!tapped.has(l) && active(l) && (wide || (ricochet && base.board[l].layer==='body'))) {
    if(!Number.isFinite(hp[l])) return Infinity;
    extra += Math.max(0,hp[l]);
  }
  return clicked+extra;
}
// Cap each sample, rather than capping the sample average. Keep raw damage for
// comparison and the effective part distribution for sequential depletion.
function limitSample(o, cap, hp) {
  const c=capLimit(cap), entries=Object.entries(o.partDamage||{}).filter(([,d])=>d>0 && Number.isFinite(d));
  if(!entries.length) return { total:Math.min(o.total,c), parts:{} };
  const parts={}; let sum=0, clipped=false;
  for(const [l,d] of entries) { const v=Math.min(d,capLimit(hp?.[l])); parts[l]=v; sum+=v; if(v<d)clipped=true; }
  const total=clipped?Math.min(o.total,c,sum):Math.min(o.total,c), scale=sum>0?total/sum:0;
  for(const l in parts) parts[l]*=scale;
  return {total,parts};
}
// Formal expected damage: identical seed sequence and stopping rule in UI and Worker.
const FINAL_RUNS = 100, FINAL_MAX_RUNS = 400, FINAL_REL_SE = 0.005;
function finalBatch(n = FINAL_RUNS, cap, hp) {
  const totals = [], by = {}, partDamage = {}; let tap = 0, mean = 0, m2 = 0, cappedAvg = 0;
  const min = n, max = n === FINAL_RUNS ? FINAL_MAX_RUNS : n;
  return {
    seed: () => 1000 + totals.length,
    add(o) {
      totals.push(o.total); tap += o.tap;
      for (const id in o.by) by[id] = (by[id] || 0) + o.by[id];
      const limited = limitSample(o,cap,hp); cappedAvg += (limited.total-cappedAvg)/totals.length;
      for (const l in limited.parts) partDamage[l] = (partDamage[l] || 0) + limited.parts[l];
      const d = o.total - mean; mean += d / totals.length; m2 += d * (o.total - mean);
    },
    done() {
      const k = totals.length;
      return k >= max || (k >= min && k % 100 === 0 &&
        Math.sqrt(Math.max(0, m2) / (k - 1) / k) <= Math.abs(mean) * FINAL_REL_SE);
    },
    result() {
      const n = totals.length, sorted = totals.slice().sort((a,b) => a-b);
      return { raw: mean, cappedAvg, capApplied: cap != null, effectiveCap: Number.isFinite(cap) ? capLimit(cap) : null, q25: sorted[Math.floor(n * .25)], q75: sorted[Math.floor(n * .75)],
        samples: n, partDamage: Object.fromEntries(Object.entries(partDamage).map(([l,v]) => [l,v/n])), se: Math.sqrt(Math.max(0, m2) / Math.max(1, n-1) / n),
        breakdown: { tap: tap / n, by: Object.fromEntries(Object.entries(by).map(([id,v]) => [id,v/n])) } };
    }
  };
}
function finalEstimate(o, stats, Q = [0.96, 1.04]) {
  const c = stats.capApplied ? capLimit(stats.effectiveCap) : capLimit(o.cap), avg = Math.min(stats.cappedAvg ?? stats.raw, c);
  return { ...o, ...stats, avg, lo: Math.min(avg * Q[0], c), hi: Math.min(avg * Q[1], c), final: true };
}
function simFinal(opt, P, n = FINAL_RUNS, cap) {
  const c = cap == null && !opt.hpLimits ? undefined : attackCap(opt,opt.targets,cap,P);
  if (opt.hpLimits) opt = {...opt,trackDamage:true};
  const b = finalBatch(n,c,opt.hpLimits), batch = {};
  do { const seed = b.seed(); b.add(batch.run ? batch.run(seed) : simAttack({ ...opt, seed }, P, batch)); } while (!b.done());
  return b.result();
}
const RaidSimApi = { simAttack, simMean, simFinal, finalBatch, finalEstimate, capLimit, attackCap, limitSample, FINAL_RUNS, deckKf, A, get SK() { return SK; }, P0, LOCS, init(skills) { SK = skills; } };
if (typeof module !== 'undefined' && module.exports) module.exports = RaidSimApi; else (typeof window !== 'undefined' ? window : self).RaidSim = RaidSimApi;   // 網頁或 Web Worker 都能用
