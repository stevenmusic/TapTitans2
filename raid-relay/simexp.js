/* 每一刀的「期望傷害」（突襲蒙地卡羅模擬，sim/ 是 raid-sim/ 的複本）：
   - exp（打法）：他實際用的牌組、實際等級，照他實際打的部位，模擬應打多少
   - best（配卡）：當下他能用的最好牌組應打多少（候選＝全部紀錄用過 10 次以上的牌組，他有、這一輪還沒用過的卡）
   結果存在獨立的 attack_sim 表，完全不動攻擊紀錄本身；模擬放在背景佇列慢慢算，算的時候會讓出事件迴圈 */
const { loadPages, JsonHistory } = require('./history-cache');
const RaidSim = require('./sim/raidsim');
const CAL = require('./sim/calibration.json');
// 跟網頁攻擊紀錄重算同一套：卡片係數用 calibration.json，整組修正（deckK）、點擊校正不在這裡乘——網頁拿每張卡的傷害（by）套最新的滾動校正
const P = { ...RaidSim.P0, ...CAL, k: { ...(CAL.k || {}) }, deckK: {}, tapK: 1 };
const SIM_VER = 23;   // v23：圖騰之力更新效果與受益部位；只重算含圖騰的刀。v22：核融炸彈還沒爆時再觸發，引信不重來（fuseKeep），k.Fuse 0.792→0.667。v21：防空高砲彈射到的肉體不算點擊部位；核融炸彈的每秒加成吃苦痛持續時間。v20：所有牌組按實際受傷部位重播
// v15：苦痛持續時間，當場舊刀需補算
// v14：拿掉氣泡照王修正（死靈熊研究已經算進王的差別，偏差是網頁用現在帳號資料重算舊刀造成的），只重算有氣泡的刀；v13：腐蝕性氣泡持續 2→1.85 秒（326 刀：其他王打 1／2–3／4+ 部位 實際÷模擬 1.017／0.996／0.964 → 1.019／1.015／0.994，部位多不再高估），只重算有氣泡的刀；v12：腐蝕性氣泡照王修正（Klonk 1.14、Terro 1.12、Takedar 1.04），只重算有氣泡的刀；v11：雷霆之鞭只有配會擴散的苦痛卡（炎燒地獄、暴食蜂擁、毀了雨）才照能打的部位數算，腐蝕性氣泡持續 2 秒（多部位不再高估）；v10：雷霆之鞭沒帶苦痛卡時只照有苦痛的部位算觸發機率（基本 2%）；v9：出刀前盔甲記錄不準時照遊戲記錄（打在盔甲的傷害）修正；v8：三角支援苦痛、爆裂傷害都加（不用湊另一類卡）；v7：變質氣體＋內在真理的苦痛機率相乘（原本取最大）；v6：肆虐瘟疫擴散機率 50%（係數 0.786，拿掉氣體＋瘟疫＋漩渦整組修正）； v5：腐敗突擊照部位目前這一層缺血比例算（env.hpMax，存 ms）； v4：模擬照打之前每個部位剩的盔甲／肉體（一刀之內破甲、打成骨架）；v3：模擬器跟網頁同一版（sim/ 從 raid-sim/ 複製），存 by／t／cap，網頁直接套校正、不用再背景重算
const LOCS = ['Head', 'ChestUpper', 'ArmUpperLeft', 'ArmUpperRight', 'HandLeft', 'HandRight', 'LegUpperLeft', 'LegUpperRight'];
const LOY = [1, 1.1, 1.14, 1.16, 1.18, 1.2, 1.22, 1.24, 1.26, 1.28, 1.3, 1.32, 1.34];
const ENEMY = { Lojak: 1, Takedar: 2, Jukk: 3, Sterl: 4, Mohaca: 5, Terro: 6, Klonk: 7, Priker: 8 };
const EXCLUDE = new Set(['CelestialStatic']);   // 不推薦的卡（天體靜態）；宇宙激光＋圖騰之力同一組不推（跟網頁一樣）
const DECK_BAN = [['Haymaker', 'TotemFairySkill']];
// 每一版改到哪些卡：升版時只重算用到這些卡的刀，其他刀模擬結果完全一樣，直接沿用（整場重算從約 1,500 刀降到兩三百刀）
//   v4 以前的舊資料（沒有每張卡的傷害 by 等欄位）一律重算
const LOCS8 = ['Head', 'ChestUpper', 'ArmUpperLeft', 'ArmUpperRight', 'HandLeft', 'HandRight', 'LegUpperLeft', 'LegUpperRight'];
// v9 跟卡片無關：只重算盔甲記錄不準的刀（遊戲記錄打在盔甲的傷害比以為剩的盔甲還多）
const armorMismatch = (r, a) => !!(r && Array.isArray(r.ha) && Array.isArray(a && a.parts) && a.parts.some(pp => pp && pp.layer === 'armor' && (Number(pp.damage) || 0) > (Number(r.ha[LOCS8.indexOf(pp.part)]) || 0) * 1e6 * 1.05 + 1e6));
// 有受傷的全部部位（含彈射與擴散）。破甲後打到肉體仍是同一部位，保留首次出現順序。
function hitParts(a, layer) {
  return [...new Set((a?.parts || []).filter(p => p?.damage > 0 && LOCS.includes(p.part) && (!layer || p.layer === layer)).map(p => p.part))];
}
// 點擊的部位。防空高砲打盔甲會彈射到肉體部位，那些部位不是點擊目標（當成點擊會讓彈射變少，應打低估約 26%）。
function attackTargets(a) {
  // 肉體部位的最高傷害超過盔甲 2 倍：玩家真的在點肉體，盔甲只是零星打到，照全部受傷部位算。
  const armor = a?.cards?.some(c => c?.name === 'FlakShot') ? hitParts(a, 'armor') : [];
  if (!armor.length) return hitParts(a);
  const dmg = l => a.parts.reduce((n, p) => n + (p?.part === l && p.damage > 0 ? p.damage : 0), 0);
  const top = Math.max(...armor.map(dmg));
  return hitParts(a).some(l => !armor.includes(l) && dmg(l) > 2 * top) ? hitParts(a) : armor;
}
function targetMismatch(r, a) {
  const parts = attackTargets(a);
  return parts.length > 0 && (r.tg?.length !== parts.length || parts.some((l,i) => l !== r.tg[i]));
}
const VER_CARDS = { 5: ['DecayingAttack'], 6: ['PlagueAttack'], 7: ['InnerTruth'], 8: ['TriangleSupport'], 9: armorMismatch, 10: ['WhipOfLightning'], 11: ['WhipOfLightning', 'PowerBubble'], 12: ['PowerBubble'], 13: ['PowerBubble'], 14: ['PowerBubble'], 16: ['DecayingAttack'], 17: ['Fuse'], 22: ['Fuse'], 23: ['TotemFairySkill'], 18: targetMismatch, 19: (_, a) => attackTargets(a).length > 1, 20: (_, a) => attackTargets(a).length > 1 && a.cards?.filter(c => c.name === 'Shadow' || c.name === 'DecayingAttack').length === 1,
  21: (r, a) => a.cards?.some(c => c.name === 'Fuse') || (a.cards?.some(c => c.name === 'FlakShot') && targetMismatch(r, a)) };
function mirrorBonus(log, session, round) {
  if (!session || Number(round) < 2) return 0;
  const rows = (log || []).filter(a => a && !a.placeholder && a.raidStartedAt === session);
  const codes = new Map(), users = new Set();
  for (const a of rows) if (a.player && a.playerCode) codes.set(a.player, String(a.playerCode));
  for (const a of rows) {
    if (Number(a.cycle) !== Number(round)-1 || !a.cards?.some(c => (typeof c==='string' ? c : c?.name || c?.id)==='MirrorForce')) continue;
    const id = a.playerCode ? 'c:'+a.playerCode : codes.has(a.player) ? 'c:'+codes.get(a.player) : a.player ? 'n:'+a.player : '';
    if (id) users.add(id);
  }
  return Math.min(35, users.size)/100;
}
function mirrorSensitive(a) { return Number(a?.cycle)>=2 && a.cards?.some(c=>c.name==='MirrorForce'); }
function simFresh(r, a, mirror) {
  if (mirrorSensitive(a) && (!Number.isFinite(r?.mirror) || (Number.isFinite(mirror) && Math.abs(r.mirror-mirror)>0.0001))) return false;
  if (!r || !(r.v >= 4)) return false;
  if (r.v >= SIM_VER) return true;
  const cards = new Set(((a && a.cards) || []).map(c => c && c.name));
  for (let v = r.v + 1; v <= SIM_VER; v++) { const vc = VER_CARDS[v]; if (!vc) return false; if (typeof vc === 'function' ? vc(r, a) : vc.some(c => cards.has(c))) return false; }   // 沒登記改了哪些卡的版本：保守起見重算
  return true;
}
const yieldLoop = () => new Promise(r => setImmediate(r));
const sigOf = (cards) => cards.slice().sort().join('+');

// 腐敗突擊用：每個部位目前盔甲、肉體各少了幾成（0～1，保留原始比例，跟網頁 raidMissOf 一樣；網頁拿 ms 重算時用同一組）。
// env.hpAB：{ 部位: [盔甲剩, 肉體剩] }、env.hpMax：{ 部位: [盔甲上限, 肉體上限] }；缺一個就回 undefined（模擬器照舊用固定值）
function missOf(env) {
  if (!env || !env.hpAB || !env.hpMax) return undefined;
  const f = (x, m) => m > 0 ? Math.max(0, Math.min(1, 1 - (Number(x) || 0) / m)) : 0;
  const o = {};
  Object.keys(env.hpAB).forEach(l => { const h = env.hpAB[l], mx = env.hpMax[l]; if (!h || !mx || !(mx[0] > 0 || mx[1] > 0)) return; o[l] = [f(h[0], Number(mx[0]) || 0), f(h[1], Number(mx[1]) || 0)]; });
  return Object.keys(o).length ? o : undefined;
}

function createSimExp(deps) {
  const { db, getAllAttacks, getClanData, attackDedupKey } = deps;
  const results = new JsonHistory();   // dedup_key -> { exp, best, bestCards, bestTg, ts }
  const queue = []; const queued = new Set();
  let busy = false, ready = false;
  const dbReady = (async () => {
    await deps.dbReady;
    await db.execute('CREATE TABLE IF NOT EXISTS attack_sim (dedup_key TEXT PRIMARY KEY, ts INTEGER, data TEXT)');
    await loadPages(db, 'SELECT rowid AS cursor_id, dedup_key, ts, data FROM attack_sim', x => {
      const ts = Number(x.ts) || 0;
      try { results.set(x.dedup_key, ts, { ...JSON.parse(x.data), ts }); } catch (e) {}
    });
    ready = true;
  })().catch(e => console.error('[simexp] 建立 attack_sim 失敗（不影響攻擊紀錄）:', e && e.message ? e.message : e));

  // 全部紀錄用過 3 次以上的牌組（1 小時重算一次；網頁推薦門檻 3 次，3～9 次挑選時打折）
  let deckList = null, deckListAt = 0;
  async function getDeckList() {
    if (deckList && Date.now() - deckListAt < 3600 * 1000) return deckList;
    const all = await getAllAttacks();
    const cnt = new Map();
    all.forEach(a => { if (a.cards && a.cards.length === 3) { const k = sigOf(a.cards.map(c => c.name)); cnt.set(k, (cnt.get(k) || 0) + 1); } });
    deckList = [...cnt.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ cards: k.split('+'), uses: n }));
    deckListAt = Date.now();
    return deckList;
  }

  // 賽季加成：這一場大家「攻擊紀錄等級 − 帳號等級（含加成卡）」一致的正數（例如鏡子力 +20）
  const baseLevel = (p, id) => { const c = (p.cards || []).find(x => x.skill_name === id); if (!c) return 0; const b = (p.boosted_cards || []).find(x => x.skill_name === id); return Math.max(Number(c.level) || 0, b ? Number(b.boost_level) || 0 : 0); };
  function seasonBonus(sessionAttacks, byCode) {
    const diffs = {};
    sessionAttacks.forEach(a => {
      if (!a.cards || a.cards.some(c => c.name === 'MagicPotion')) return;
      const p = byCode.get(a.playerCode); if (!p) return;
      a.cards.forEach(c => { const e = baseLevel(p, c.name); if (e > 0) (diffs[c.name] = diffs[c.name] || []).push((Number(c.level) || 0) - e); });
    });
    const out = {};
    Object.entries(diffs).forEach(([c, d]) => { if (d.length < 5) return; const k = {}; d.forEach(x => { k[x] = (k[x] || 0) + 1; }); const [t, n] = Object.entries(k).sort((a, b) => b[1] - a[1])[0]; if (+t > 0 && n >= d.length * 0.8) out[c] = +t; });
    return out;
  }

  // env：{ board, curse, buff, morale, extraSec }；a：攻擊紀錄；ctxUsed：這一輪他之前用過的卡
  async function compute(a, env, sessionAttacks) {
    const cd = getClanData();
    const list = cd && cd.data && Array.isArray(cd.data.players_data) ? cd.data.players_data : [];
    const byCode = new Map(list.map(p => [p.player_code, p]));
    const p = byCode.get(a.playerCode);
    if (!p || !a.cards || a.cards.length !== 3) return null;
    const t = p.raid_research_tree || {}, g = (k) => Number(t[k]) || 0;
    const ei = ENEMY[a.boss];
    const necro = { armor: g('ArmorDamage'), body: g('BodyDamage'), head: g('HeadDamage'), chest: g('ChestDamage'), limb: g('LimbDamage'), enemy: ei ? g('RaidEnemy' + ei + 'Damage') : 0, boss: a.boss || '' };   // boss：王名（只是記著，模擬器不照王修正；王的差別在 enemy 研究）
    const rl = Number(a.raidLevel) || Number(p.player_raid_level) || 0;
    const tau = 4.002 * Math.pow(rl, 0.884) * LOY[Math.max(0, Math.min(12, Number(p.loyalty_level) || 0))] * (1 + env.morale);
    const mirror = Number.isFinite(env.mirrorActual) ? env.mirrorActual : mirrorBonus(sessionAttacks,a.raidStartedAt,a.cycle);
    // 出刀前的盔甲記錄不準（遊戲記錄打在盔甲的傷害比以為剩的盔甲還多）：照遊戲記錄，盔甲至少有這麼多——
    //   不然會以為一刀之內破甲、盔甲加成中途消失而低估（快來加入 M-48：以為剩 460M、實際打在盔甲 678M，應打 527M、實際 678M）
    if (env.hpAB && Array.isArray(a.parts)) {
      const hpAB = { ...env.hpAB }, hp = env.hp ? { ...env.hp } : null, board = { ...env.board }; let fixed = false;
      a.parts.forEach(pp => { if (!pp || pp.layer !== 'armor' || !hpAB[pp.part]) return; const dmg = Number(pp.damage) || 0, cur = hpAB[pp.part];
        if (dmg > (cur[0] || 0) * 1.05 + 1e6) { hpAB[pp.part] = [dmg, cur[1]]; if (hp) hp[pp.part] = dmg + (cur[1] || 0); if (board[pp.part] && board[pp.part].layer === 'body') board[pp.part] = { layer: 'armor', cursed: false }; fixed = true; } });
      if (fixed) env = { ...env, hpAB, hp, board };
    }
    const miss = missOf(env);   // 腐敗突擊：每個部位盔甲、肉體各少了幾成（有最大血量才有，沒有就照舊用固定值）
    const baseOpt = (deck) => { const drums = deck.some(d => d[0] === 'BattleDrums'); return { deck, board: env.board, taps: (drums ? 400 : 600) + env.extraSec * 20, dur: (drums ? 20 : 30) + env.extraSec, tau, mirror, curse: env.curse, buff: env.buff, necro, hp: env.hpAB || undefined, hpMax: env.hpMax, miss }; };   // hp：打之前每個部位剩的盔甲、肉體（一刀之內破甲、打成骨架照實際算）
    // 打法：實際牌組、實際等級、實際打的部位
    const deckAct = a.cards.map(c => [c.name, Number(c.level) || 0]);
    const tgAct = attackTargets(a);
    // 跟網頁推薦、牌組頁的精算一樣：100 次、種子 1000～1099（simMean 種子＝seed×1000＋r＋1，seed 0.999 → 1000 起），同樣條件算出一樣的應打
    const sm = tgAct.length ? RaidSim.simMean({ ...baseOpt(deckAct), targets: tgAct, replayParts: a.parts, seed: 0.999 }, 100, P) : null;
    let exp = sm ? sm.total : null;
    // 打的部位剩下的血比期望還少：打完部位就破了，多的打不出來（期望不能超過目標部位剩下的血）
    const hpOf = (tg) => env.hp ? tg.reduce((x, l) => x + (Number(env.hp[l]) || 0), 0) : Infinity;
    const cap = env.hp && tgAct.length ? Math.round(Math.max(hpOf(hitParts(a)), a.totalDamage)) : null;
    if (exp != null && cap != null) exp = Math.min(exp, cap);
    const by = sm ? Object.fromEntries(Object.entries(sm.by || {}).filter(([, x]) => x > 0).map(([c, x]) => [c, Math.round(x)])) : null, tTap = sm ? Math.round(sm.tap) : null;
    // b：打之前的部位狀態（8 個部位各一個字母：A 盔甲、a 詛咒甲、B 肉體、S 骨架、X 禁打、x 禁打的詛咒甲），c：詛咒；網頁算「配卡」用
    const b = LOCS.map(l => { const x = env.board[l] || { layer: 'armor' }; return x.layer === 'banned' ? (x.cursed ? 'x' : 'X') : x.layer === 'armor' ? (x.cursed ? 'a' : 'A') : x.layer === 'body' ? 'B' : 'S'; }).join('');
    const c = env.curse ? [env.curse.type, env.curse.per] : null;
    const u = LOCS.map(l => { const x = env.board[l] || {}; return x.layer !== 'banned' ? '-' : x.under === 'body' ? 'B' : x.under === 'skeleton' ? 'S' : 'A'; }).join('');   // 禁打部位實際的狀態（帶刺的晨星、瘋狂無效、凱旋行軍會算）
    const toM = deckAct.some(([id]) => id === 'DecayingAttack') ? x => x : Math.round;
    const h = env.hp ? LOCS.map(l => toM((Number(env.hp[l]) || 0) / 1e6)) : null;   // 每個部位剩多少血（百萬），網頁算配卡用
    const ha = env.hpAB ? LOCS.map(l => toM((Number((env.hpAB[l] || [])[0]) || 0) / 1e6)) : null;   // 其中盔甲剩多少（百萬）：網頁算配卡時照剩的盔甲模擬（一刀之內破甲）
    const ms = miss ? LOCS.map(l => miss[l] || null) : null;   // 每個部位 [盔甲缺血比例, 肉體缺血比例]：網頁重算這一刀（配卡、範圍）時腐敗突擊用同一組
    const replay = { exp: exp ? Math.round(exp) : null, t: tTap, by, cap, tg: tgAct, b, u, c, h, ha, ms, mirror, v: SIM_VER };   // v2：模擬器含瘟疫＋無效、電擊＋沙、整組修正（網頁看到 v2 就不再補修正）   // 配卡太花 CPU（一刀約 4,000 次模擬），伺服器只算打法；配卡在網頁展開玩家時才算
    if (!deps.withBest) return replay;
    // 配卡：他能用的牌組（這一輪之前用過的卡不能用）
    const season = seasonBonus(sessionAttacks, byCode);
    const lv = {}; (p.cards || []).forEach(c => { const l = baseLevel(p, c.skill_name); if (l > 0) lv[c.skill_name] = l + (season[c.skill_name] || 0); });
    a.cards.forEach(c => { if (lv[c.name]) lv[c.name] = Math.max(lv[c.name], Number(c.level) || 0); });   // 這一刀用的卡以攻擊紀錄等級為準
    const used = new Set();
    sessionAttacks.forEach(x => { if (x.playerCode === a.playerCode && x.cycle === a.cycle && x.ts < a.ts) (x.cards || []).forEach(c => used.add(c.name)); });
    const open = LOCS.filter(k => env.board[k] && (env.board[k].layer === 'armor' || env.board[k].layer === 'body'));
    const plans = [];
    const addPlan = (tg) => { if (tg.length && !plans.some(x => x.join() === tg.join())) plans.push(tg); };
    open.forEach(k => addPlan([k]));
    addPlan(open.filter(k => k === 'Head' || k === 'ChestUpper'));
    addPlan(open.filter(k => k !== 'Head' && k !== 'ChestUpper'));
    addPlan(open);
    const decks = (await getDeckList()).filter(d => !DECK_BAN.some(b => b.every(c => d.cards.includes(c))) && d.cards.every(c => lv[c] > 0 && !used.has(c) && !EXCLUDE.has(c)));
    const screen = [];
    for (const d of decks) {
      const deck = d.cards.map(c => [c, lv[c]]);
      let best = null;
      for (const tg of plans) { const r = RaidSim.simMean({ ...baseOpt(deck), targets: tg, seed: 7 }, 2, P).total; if (!best || r > best.r) best = { r, tg }; }
      if (best) screen.push({ cards: d.cards, deck, ...best });
      await yieldLoop();
    }
    screen.sort((x, y) => y.r - x.r);
    let top = null;
    for (const s of screen.slice(0, 15)) {
      const r = RaidSim.simMean({ ...baseOpt(s.deck), targets: s.tg, seed: 13 }, 30, P).total;
      if (!top || r > top.r) top = { r, cards: s.cards, tg: s.tg };
      await yieldLoop();
    }
    return { ...replay, best: top ? Math.round(top.r) : null, bestCards: top ? top.cards : null, bestTg: top ? top.tg : null };
  }

  async function worker() {
    if (busy) return; busy = true;
    try {
      await dbReady;
      while (queue.length) {
        const job = queue.shift();
        try {
          const key = attackDedupKey(job.a);
          if (simFresh(results.get(key), job.a, job.env.mirrorActual)) continue;
          // Only mirror decks (or optional full best-deck analysis) need previous-cycle history.
          const sessionAttacks = deps.withBest || (mirrorSensitive(job.a) && !Number.isFinite(job.env.mirrorActual)) ? (await getAllAttacks()).filter(x => x.raidStartedAt === job.a.raidStartedAt) : [];
          const r = await compute(job.a, job.env, sessionAttacks);
          if (!r) continue;
          results.set(key, Number(job.a.ts) || 0, { ...r, ts: Number(job.a.ts) || 0 });
          await dbReady;
          await db.execute({ sql: 'INSERT OR REPLACE INTO attack_sim (dedup_key, ts, data) VALUES (?, ?, ?)', args: [key, Number(job.a.ts) || 0, JSON.stringify(r)] });
        } catch (e) { console.error('[simexp] 模擬失敗（不影響攻擊紀錄）:', e && e.message ? e.message : e); }
        finally { queued.delete(attackDedupKey(job.a)); }
        await yieldLoop();
      }
    } finally { busy = false; }
  }
  function enqueue(a, env) {
    try {
      const key = attackDedupKey(a);
      if (!env || simFresh(results.get(key), a, env.mirrorActual) || queued.has(key)) return;
      queued.add(key); queue.push({ a, env }); setImmediate(worker);
    } catch (e) {}
  }

  /* 補算一整場：用 seed 的出場盔甲＋攻擊順序還原每一刀打之前的部位狀態（跟校正時同一套），禁打用目前的 titan_target */
  async function backfill(sessionStartedAt, seedRaid, bansByName, env0) {
    if (!seedRaid) return 0;
    await dbReady;
    const sessionLog = (await getAllAttacks()).filter(x => x.raidStartedAt === sessionStartedAt);
    const atk = sessionLog.filter(x => x.bossOrdinal).sort((x, y) => x.ts - y.ts);
    const state = {}; let n = 0; const mirrorByRound = new Map();
    for (const a of atk) {
      const name = seedRaid.seq[a.bossOrdinal - 1] || a.boss;
      const t = seedRaid.titans.find(x => x.n === name); if (!t) continue;
      const st = state[a.bossOrdinal] || (state[a.bossOrdinal] = Object.fromEntries(Object.entries(t.p).map(([l, e]) => [l, [e[1], e[2]]])));
      const bans = (bansByName && bansByName[name]) || [];
      const board = {};
      Object.entries(t.p).forEach(([l, e]) => {
        if (bans.includes(l)) board[l] = { layer: 'banned', cursed: !!(e[3] && st[l][0] > 0), under: st[l][0] > 0 ? 'armor' : st[l][1] > 0 ? 'body' : 'skeleton' };
        else if (st[l][0] > 0) board[l] = { layer: 'armor', cursed: !!e[3] };
        else if (st[l][1] > 0) board[l] = { layer: 'body' };
        else board[l] = { layer: 'skeleton' };
      });
      const c0 = t.c && t.c[0];
      const curse = c0 ? { type: /^Burst/.test(c0[0]) ? 'Burst' : /^Afflict/.test(c0[0]) ? 'Afflicted' : 'Body', per: Math.abs(Number(c0[1]) || 0) } : null;
      const old = results.get(attackDedupKey(a));
      const hp = Object.fromEntries(Object.entries(st).map(([l, v]) => [l, Math.max(0, v[0]) + Math.max(0, v[1])]));
      const hpAB = Object.fromEntries(Object.entries(st).map(([l, v]) => [l, [Math.max(0, v[0]), Math.max(0, v[1])]]));
      const hpMax = Object.fromEntries(Object.entries(t.p).map(([l, e]) => [l, [Math.max(Number(e[0]) || 0, Number(e[1]) || 0), Number(e[2]) || 0]]));   // seed：e[0] 盔甲上限、e[1] 出場盔甲、e[2] 肉體上限
      const cycle = Number(a.cycle)||1;
      if (!mirrorByRound.has(cycle)) mirrorByRound.set(cycle,mirrorBonus(sessionLog,sessionStartedAt,cycle));
      const mirrorActual = mirrorByRound.get(cycle);
      if (!simFresh(old, a, mirrorActual)) { enqueue(a, { ...env0, board, curse, hp, hpAB, hpMax, mirrorActual }); n++; }   // 舊版（v2）的這一場全部用新版重算
      (a.parts || []).forEach(p => { if (st[p.part]) st[p.part][p.layer === 'armor' ? 0 : 1] -= Number(p.damage) || 0; });
    }
    return n;
  }

  return {
    enqueue, backfill, results, getDeckList, dbReady,
    status: () => ({ ready, queue: queue.length, busy, done: results.size, ver: SIM_VER, commit: String(process.env.RENDER_GIT_COMMIT || '').slice(0, 7) }),   // ver／commit：從外面確認 Render 有沒有部署到新版
  };
}
module.exports = { createSimExp, missOf, attackTargets, simFresh, mirrorBonus };
