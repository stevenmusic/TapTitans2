// node tools/reco-log-check.js — 離線比對推薦顯示與牌組頁，無需公會密碼。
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
      const P=await raidSimLoad(), v=raidClanData.byCode.get('test');
      const report=[];
      raidDeckCalAt=Date.now();
      for(const [id,cs,hp] of [
        ['unlisted',['MoonBeam','MirrorForce','TeamTactics'],1e10],
        ['armor',['RazorWind','Fragmentize','BurstBoost'],21000000],
        ['aff',['PlagueAttack','CrushingVoid','SandsOfTime'],1e10],
        ['known',['MoonBeam','MirrorForce','TeamTactics'],1e10],
        ['burst',['MoonBeam','MirrorForce','ExecutionersAxe'],1e10]
      ]){
        const names=byPartOrderCards(cs);
        const a={player:'Test',playerCode:'test',ts:id,cards:names.map(name=>({name,level:50}))};
        raw.cards=names.map(skill_name=>({skill_name,level:50}));
        raidState.parts.Head.armor=hp;raidState.parts.Head.body=1e10;
        raidBannedParts=Object.keys(raidState.parts).filter(k=>k!=='Head');
        const env=await raidSimEnv();
        raidSimDeckList=id==='known'?[{cards:names,uses:20}]:[];
        raidSupCal=id==='unlisted'||id==='known'?{TeamTactics:0.9}:{};
        raidCardCal={RazorWind:0.82,Fragmentize:1.15,PlagueAttack:0.87};
        raidTapCal=0.94;raidPlayerTau={test:1.08};raidDeckCal={[raidDeckKeyOf(names)]:[1.02,0.05,0.2]};
        raidDeckCalApply(P);
        const base=raidSimBase(env,raidSimPlayer(v,env.morale,env.season),names);
        const tg=['Head'];
        const sim=RaidSim.simMean({...base,hp:{Head:[hp,1e10]},targets:tg,seed:0.999},100,{...P,k:raidCardKBase,tapK:1,deckK:{}});
        const key=raidSimExpKey(a);
        raidCsExpBy.set(key,{t:Math.round(sim.tap),b:Object.fromEntries(Object.entries(sim.by).map(([k,d])=>[k,Math.round(d)]))});
        raidSimExpMap.set(key,{tg});
        const expected=raidExpAdjusted(a,sim.total);
        raidLogRecoRows.set('Test',[{cards:names}]);
        await raidSimFillRecoDamage('Test',box);
        const shown=box.textContent.match(/應打 ([^(]+)/)?.[1];
        report.push({id,expected:formatNumAlwaysM(expected),shown});
      }
      const sig = Array(14).fill(false);
      raidRecoLast.set('Test'+raidRecoModeKey(),{at:Date.now(),sig:JSON.stringify(sig),rows:[{}],used:new Set(),n:1});
      sig[13]='new calibration';
      if (raidRecoReuse('Test',JSON.stringify(sig),[],1,null,null)) throw Error('stale calibration reused');
      return report;
    });
    console.log(samples);
    for(const s of samples) assert.equal(s.shown,s.expected);
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
