// node tools/reco-peak-check.js — Sterl 五部位，使用合成卡等及肉體血量。
const { chromium } = require('playwright');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch( );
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
      const order = ['ChestUpper','ArmUpperLeft','HandRight','Head','ArmUpperRight'];
      raidBannedParts = ['HandLeft','LegUpperLeft','LegUpperRight'];
      raidState.bossName = 'Sterl';
      [...order,...raidBannedParts].forEach((k,i) => {
        const p = raidState.parts[k];
        p.armor = [5770,1030,1070,1170,712.7,2020,5930,5530][i]*1e6;
        p.body = p.bodyMax = 4e9;
      });
      const decks = [['FlakShot','Swarm','TriangleSupport'],['CrushingVoid','PlagueAttack','SandsOfTime'],['BarbedMorningstar','SkullBash','BurstBoost']];
      raw.cards = decks.flat().map(skill_name => ({skill_name,level:50}));
      const env = await raidSimEnv(), orig = JSON.stringify(env), P = raidPlayerP(await raidSimLoad(),'Test');
      const me = raidSimPlayerNow(raidClanData.byCode.get('test'),env);
      const rows = await raidPeakReserves(P,env,me,order,decks.map(cards=>({cards})));
      const full = await raidPeakReserves(P,env,me,order,decks.map(cards=>({cards})),true);
      if(full.length!==3) throw Error("exact search");
      const pick = await raidSimPlayerPick("Test",{remaining:3,used:[],extraDecks:decks,voidMode:true,force:true},{decks:[]},()=>true,()=>order,null,raidClanData.byCode.get("test"));
      if(pick?.length!==3 || new Set(pick.flatMap(o=>o.cards)).size!==9) throw Error("joint pick");
      if (rows.length !== 3 || JSON.stringify(env)!==orig) throw Error('reserve count or mutation');
      for (const o of rows) {
        if (!o.avg || !raidPartsConnected(o.tg) || o.tg.some(k=>!order.includes(k))) throw Error('invalid target');
        if (order.filter(k=>o.peakBoard[k].layer==='body').length!==o.peakCount || o.peakPart!==order[o.peakCount-1]) throw Error('wrong phase');
      }
      return full.map(o=>[o.reserve,o.peakCount,o.tg,Math.round(o.avg)]);
    });
    console.log(samples);
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
