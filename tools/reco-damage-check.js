// node tools/reco-damage-check.js — 離線比對推薦顯示與牌組頁，無需公會密碼。
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const origin = 'http://localhost';
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || !/^\/(raid-sim\/)?[\w.-]+\.(html|js|json)$/.test(url.pathname)) return route.abort();
      return route.fulfill({ path: path.join(__dirname, '..', url.pathname) });
    });
    await page.goto(origin + '/index.html');
    const samples = await page.evaluate(async () => {
      const startedAt = '2026-12-21T12:00:00Z';
      serverSessionsSummary = [{ startedAt, levelTier: 1 }];
      bossHpSnapshot = { raid: { area_buffs: [{ bonus_type: 'AfflictedDuration' }] } };
      startNewRaidBoss(-1);
      raidState.parts.Head.armor = raidState.parts.Head.armorMax = 1e10;
      raidBannedParts = [];
      deckSimPlayer = 'test';
      deckSimTarget = '';
      deckSimCards = ['FlakShot', 'MirrorForce', 'BurstBoost'];
      const cards = deckSimCards.map(skill_name => ({ skill_name, level: 50 }));
      const raw = { player_code: 'test', name: 'Test', cards, player_raid_level: 600, loyalty_level: 12 };
      raidClanData = { at: Date.now(), byCode: new Map([['test', { raw, tree: {} }]]) };
      raidSimDeckList = [];
      const box = document.createElement('div');
      box.dataset.recoPlayer = 'Test';
      box.innerHTML = '<div class="rl-reco-dmg" data-i="0"></div>';
      document.body.appendChild(box);
      raidLogRecoRows.set('Test', [{
        cards: deckSimCards, targets: [{ part: 'Head' }], simDmg: { avg: 999e6 }
      }]);
      const results = [];
      for (const level of [50, 55]) {
        cards[0].level = level;
        await deckSimRun();
        if (deckSimRes.err) throw Error(deckSimRes.err);
        await raidSimFillRecoDamage('Test', box);
        results.push({ expected: '應打 ' + formatNumAlwaysM(deckSimRes.avg), shown: box.querySelector(".rl-reco-dmg").textContent.match(/應打 [^(]+/)[0] });
      }
      // 預留牌組保留預定盤面的三部位和傷害。
      raidState.bossName = 'Takedar';
      raw.player_raid_level = 1378;
      deckSimCards = ['FlakShot', 'Swarm', 'TriangleSupport'];
      raw.cards = deckSimCards.map((skill_name, i) => ({ skill_name, level: [50, 50, 60][i] }));
      raidLogRecoRows.set('Test', [{
        cards: deckSimCards, flakLater: true, simDmg: { avg: 633.6e6, tg: ['Head', 'ChestUpper', 'ArmUpperLeft'] },
        targets: ['Head'].map(part => ({ part }))
      }]);
      await deckSimRun();
      if (deckSimRes.err) throw Error(deckSimRes.err);
      await raidSimFillRecoDamage('Test', box);
      const tag = box.querySelector('.rl-current-target');
      const expectedTarget = '3部位';
      if (!tag || !tag.textContent.includes(expectedTarget) || box.querySelectorAll('.raid-recent-part').length !== 1)
        throw Error('target mismatch: ' + box.textContent);
      if (deckTargetLabel(['Head', 'ChestUpper', 'ArmUpperLeft']) !== '3部位') throw Error('incorrect target count');
      for (const [tg, all, want] of [[['Head'],true,'頭'],[['ChestUpper','Head'],true,'頭肚'],[['HandLeft','ArmUpperLeft'],false,'左肩手'],[['LegUpperRight','LegUpperLeft'],false,'雙腳'],[['Head','ChestUpper','ArmUpperLeft'],true,'全部位']])
        if (deckTargetLabel(tg, all) !== want) throw Error('label ' + want + ' / ' + deckTargetLabel(tg, all));
      const layers = { Head:{layer:'body'}, ChestUpper:{layer:'armor'}, HandLeft:{layer:'banned'}, LegUpperLeft:{layer:'skeleton'} };
      if (!deckTargetAll(['Head','ChestUpper'], layers) || deckTargetAll(['Head'], layers)) throw Error('all targets');
      if (!box.textContent.includes('應打 633.6M')) throw Error('reserved damage');
      if (box.textContent.includes('推薦合計')) throw Error('unexpected total');
      // 單組最高的牌會同時撞兩組。最佳必須一起比較，且預留傷害不受當下剩血截斷。
      const testDeck = (cards,avg,reserve) => ({cards:cards.split(''), avg, raw:avg, tg:['Head'], final:true, reserve});
      const opts = [testDeck('ABX',120),testDeck('ACD',100,'void'),testDeck('BEF',95,'morning'),
        ...['GHI','JKL','MNO','PQR'].map(cs=>testDeck(cs,80))];
      const six = await raidSimPickPool({}, {hp:{Head:320}, board:{Head:{layer:'body'}}}, {}, opts,6,false,true,6,true);
      if (six.length !== 6 || six.reduce((v,o)=>v+o.avg,0)!==515 || new Set(six.flatMap(o=>o.cards)).size!==18) throw Error('joint six');
      const plan = (k, avg) => ({ tg: [k], avg, lo: avg * .95, hi: avg * 1.04 });
      const joint = raidJointTargets([[plan('A',100),plan('B',90)],[plan('A',99),plan('B',10)]], { A:100,B:100 });
      if (joint[0].tg[0] !== 'B' || joint[0].avg + joint[1].avg !== 189) throw Error('joint optimum');
      const capped = raidJointTargets([[plan('A',80)],[plan('A',70)]], { A:100 });
      if (capped[1].avg !== 20) throw Error('double counted HP');
      raidLogRecoRows.set('Test', [{ cards: deckSimCards }]);
      await raidSimFillRecoDamage('Test', box);
      // 逐一精算候選，獨立核對自動選出的傷害和目標。
      const env = await raidSimEnv();
      const me = raidSimPlayerNow(raidClanData.byCode.get('test'), env);
      const P = raidPlayerP(await raidSimLoad(), 'test');
      const { plans } = deckDamagePlans(env, deckSimCards);
      const singlePlans = deckDamagePlans(env, ['TotemFairySkill']).plans;
      if (singlePlans.some(p => p.tg.length !== 1)) throw Error('totem');
      const subsets = new Set(plans.map(p => p.tg.slice().sort().join()));
      for (let mask = 1; mask < 2 ** env.open.length; mask++) {
        const tg = env.open.filter((_, i) => mask & (1 << i));
        if (raidPartsConnected(tg) !== subsets.has(tg.sort().join())) throw Error('subset ' + tg);
      }
      // 肚子禁打時仍能沿外圈打七部位，任一塊變骨架後剩下六塊仍然相連。
      const ring = ['Head','ArmUpperLeft','HandLeft','LegUpperLeft','LegUpperRight','HandRight','ArmUpperRight'];
      const plague = ['PlagueAttack','SandsOfTime','CrushingVoid'];
      for (const [i,k] of ring.entries()) {
        const next = ring[(i+1)%7];
        if (!raidPartsConnected([k,next]) || !raidPartsConnected([next,k])) throw Error('missing edge ' + k);
        if (!raidPartsConnected(ring.filter(x => x !== k))) throw Error('broken ring ' + k);
      }
      if (raidPartsConnected(['Head','LegUpperLeft']) || raidPartsConnected(['HandLeft','LegUpperRight'])) throw Error('illegal shortcut');
      const outer = {board: {ChestUpper:{layer:'banned'}}, hp: {}};
      ring.forEach((k,i) => { outer.board[k] = {layer:i ? 'body' : 'armor'}; outer.hp[k] = 1e10; });
      const outerPlans = deckDamagePlans(outer, plague).plans;
      if (outerPlans.some(p => p.tg.includes('ChestUpper')) || new Set(outerPlans.map(p => p.tg.length)).size !== 7) throw Error('missing seven-part plan');
      // 所有肉體數均可當下出刀，六肉體預留的七部位則沿用預留精算。
      for (let count=0; count<=7; count++) {
        ring.forEach((k,i) => outer.board[k].layer = i<count ? 'body' : 'armor');
        if (!deckDamagePlans(outer, plague).plans.some(p => p.tg.length === 7)) throw Error('body gate '+count);
      }
      raw.cards.push(...plague.map(skill_name => ({skill_name,level:50})));
      raidLogRecoRows.set('Test', [{ cards:plague, voidLater:true, simDmg:{tg:ring,avg:589e6},
        targets:ring.map((part,i) => ({part,layer:i?'body':'armor'})) }]);
      await raidSimFillRecoDamage('Test',box);
      if (!box.textContent.includes('7部位') || !box.textContent.includes('應打 '+formatNumAlwaysM(589e6))) throw Error('reserved void '+box.textContent);
      raidLogRecoRows.set('Test', [{ cards: deckSimCards }]);
      await raidSimFillRecoDamage('Test',box);
      const candidates = plans.map(pl => raidSimFinal(P, env, me, { ...pl, cards: deckSimCards }));
      const best = candidates.reduce((a, b) => b.avg > a.avg ? b : a);
      if (best.avg !== deckSimRes.avg || best.tg.join() !== deckSimRes.tg.join()) throw Error('not the best plan');
      if (plans.some(pl => !raidPartsConnected(pl.tg))) throw Error('disconnected');
      const counts = new Set(plans.map(pl => pl.tg.length));
      for (let i = 1; i <= raidLargestConnectedGroup(env.open).length; i++)
        if (!counts.has(i)) throw Error('missing count ' + i);
      if (deckSimRes.info.buff.affDuration !== 0.5) throw Error('missing duration bonus');
      results.push({ expected: '應打 ' + formatNumAlwaysM(deckSimRes.avg), shown: box.querySelector(".rl-reco-dmg").textContent.match(/應打 [^(]+/)[0] });
      if (!box.querySelector('.rl-current-target').textContent.includes(deckTargetLabel(best.tg, deckTargetAll(best.tg, env.board)))) throw Error('automatic target mismatch');
      // 強制第一刀打完頭，第二刀原本的頭肚打法必須改成只打肚。
      raidBannedParts = Object.keys(raidState.parts).filter(k => !['Head','ChestUpper'].includes(k));
      Object.assign(raidState.parts.Head, { armor: 0, body: 1 });
      Object.assign(raidState.parts.ChestUpper, { armor: 0, body: 1e10 });
      box.innerHTML = [0,1].map(i => '<div class="rl-reco-dmg" data-i="' + i + '"></div>').join('');
      raidLogRecoRows.set('Test', [{cards:deckSimCards}, {cards:deckSimCards}]);
      const original = raidJointTargets;
      try {
        raidJointTargets = groups => groups.map((g,i) => g.find(p => p.tg.includes('Head') && p.tg.length === i+1));
        await raidSimFillRecoDamage('Test', box);
      } finally { raidJointTargets = original; }
      const second = box.querySelector('[data-i="1"]');
      if (!second.textContent.includes(raidPartLabel('ChestUpper')) || second.textContent.includes('頭肚')) throw Error('depleted target ' + box.textContent);
      const later = await raidSimEnv();
      later.board.Head = {layer:'skeleton', cursed:false};
      later.hpSim.Head = [0,0];
      later.hpSim.ChestUpper = [0,1e10];
      const check = raidSimFinal(P, later, me, { cards:deckSimCards, tg:['ChestUpper'], cap:1e10 });
      if (!second.textContent.includes('應打 ' + formatNumAlwaysM(check.avg))) throw Error('second damage ' + second.textContent);
      // 六組一次顯示，含預留組。DOM 觀察者不應看到只有部分組數的傷害。
      const decks = [['MoonBeam','MirrorForce','BurstBoost'],['SkullBash','Haymaker','TeamTactics'],
        ['Shadow','Disease','BattleDrums'],['RazorWind','Fragmentize','LimbSupport'],plague,['BarbedMorningstar','Weaken','AstralEcho']];
      raw.cards = decks.flat().map(skill_name => ({skill_name,level:50}));
      raidBannedParts = ['ChestUpper'];
      for (const p of Object.values(raidState.parts)) p.armor = p.armorMax = p.body = p.bodyMax = 1e10;
      const batch = decks.map((cards,i) => i<4 ? {cards} : {cards,voidLater:i===4,msLater:i===5,
        simDmg:{tg:['Head'],avg:i*1e8},targets:[{part:'Head',layer:'body'}]});
      box.innerHTML = batch.map((_,i) => '<div class="rl-reco-dmg" data-i="'+i+'"></div>').join('');
      raidLogRecoRows.set('Test',batch);
      const frames = [], observer = new MutationObserver(() => frames.push([...box.children].filter(x=>/應打 [0-9]/.test(x.textContent)).length));
      observer.observe(box,{subtree:true,childList:true});
      await raidSimFillRecoDamage('Test',box);
      observer.disconnect();
      if (!frames.includes(6) || frames.some(n => n>0 && n<6)) throw Error('partial display '+frames);
      const full = await raidSimEnv(), player = raidSimPlayerNow(raidClanData.byCode.get('test'),full);
      const sameType = ['HandLeft','HandRight','LegUpperLeft'].map((k,i)=>({tg:[k],cap:i===0?1e6:1e10}));
      const expanded = await raidSimDeck(P,full,player,decks[0],sameType,true);
      for (const p of sameType) {
        const exact = raidSimFinal(P,full,player,{...p,cards:decks[0]});
        const got = expanded.find(x=>x.tg[0]===p.tg[0]);
        if (!got || got.avg!==exact.avg || got.hi!==exact.hi) throw Error('target or cap '+p.tg);
      }
      return results;
    });
    for (const { expected, shown } of samples) assert.equal(shown, expected);
    assert.notEqual(samples[0].shown, samples[1].shown);
    console.log(samples);
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
