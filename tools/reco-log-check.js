// node tools/reco-log-check.js — 離線比對正式中繼模擬、攻擊紀錄、推薦、牌組頁。可傳入多個網站目錄。
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {});
  try {
    let baseline, formulas;
    for (const site of process.argv.length > 2 ? process.argv.slice(2) : [path.resolve(__dirname, '..')]) {
      const page = await browser.newPage();
      // 真正走中繼伺服器的出刀計算，僅用記憶體代替資料庫。
      await page.exposeFunction('simulateLog', async (player, attack, env) => {
        const relay = require('../raid-relay/simexp').createSimExp({
          db: {execute: async () => ({rows:[]})},
          getClanData: () => ({data:{players_data:[player]}}),
          attackDedupKey: a => a.ts
        });
        await relay.dbReady;
        relay.enqueue(attack,env);
        for (let i=0;i<200;i++) {
          await new Promise(resolve=>setTimeout(resolve,10));
          const result = relay.results.get(attack.ts);
          if (result) return result;
        }
        throw Error('missing relay result: '+attack.ts);
      });
      const origin = 'http://localhost';
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin || !/^\/(raid-sim\/)?[\w.-]+\.(html|js|json)$/.test(url.pathname)) return route.abort();
        return route.fulfill({ path: path.join(site, url.pathname) });
      });
      await page.goto(origin + '/index.html');
      const current = await page.evaluate(() => [
        raidDeckCalCompute, raidDamageCalibration, raidExpAdjusted, raidCalSig, raidSimBase,
        raidSimPlayerNow, raidSimFinal, raidSimDeck, deckSimRun, raidSimFillRecoDamageInner,
        buildRaidLogRanking, deckDamagePlans, raidDeckKf, raidSupFactorOf
      ].map(fn=>fn.toString()).concat(JSON.stringify(RAID_CROSS_FACTORS)));
      if (formulas) assert.deepEqual(current, formulas, 'Site formula differs: ' + site);
      else formulas = current;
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
        await raidLoadCalibration();
        if (!Object.keys(raidDeckCalBase).length) throw Error('cold calibration');
        const P=await raidSimLoad();
        const report=[];
        raidDeckCalAt=Date.now();
        for(const [id,cs,hp] of [
          ['unlisted',['MoonBeam','MirrorForce','TeamTactics'],1e10],
          ['armor',['RazorWind','Fragmentize','BurstBoost'],21000000],
          ['aff',['PlagueAttack','CrushingVoid','SandsOfTime'],1e10],
          ['fuse',['Fuse','BurningAttack','BattleDrums'],1e10],
          ['known',['MoonBeam','MirrorForce','TeamTactics'],1e10],
          ['burst',['MoonBeam','MirrorForce','ExecutionersAxe'],1e10]
        ]){
          const names=byPartOrderCards(cs);
          const a={player:'Test',playerCode:'test',ts:id,cards:names.map(name=>({name,level:50+(raidSimSeasonBonus()[name]||0)}))};
          raw.cards=names.map(skill_name=>({skill_name,level:50}));
          raidState.parts.Head.armor=hp;raidState.parts.Head.body=1e10;
          raidBannedParts=Object.keys(raidState.parts).filter(k=>k!=='Head');
          const env=await raidSimEnv();
          raidSimDeckList=id==='known'?[{cards:names,uses:20}]:[];
          raidSupCal=id==='unlisted'||id==='known'?{TeamTactics:0.9}:{};
          raidCardCal={RazorWind:0.82,Fragmentize:1.15,PlagueAttack:0.87};
          raidTapCal=0.94;raidPlayerTau={test:1.08};raidDeckCal={[raidDeckKeyOf(names)]:[1.02,0.05,0.2]};
          raidPlayerCal.card.test = {[names[0]]:1.03};
          const sig = raidCalSig();
          raidPlayerCal.card.test[names[0]] = 1.031;
          if (sig === raidCalSig()) throw Error('stale player calibration');
          raidPlayerCal.tap.test = 1.02;
          raidDeckCalApply(P);
          const tg=['Head'];
          a.boss=raidState.bossName;
          a.cycle=env.mirror ? 2 : 1;
          a.totalDamage=100;
          a.parts=[{part:'Head',layer:'armor',damage:100}];
          const sx=await simulateLog(raw,a,{board:env.board,curse:env.curse,buff:env.buff,
            extraSec:env.extraSec,morale:env.morale,hpAB:{Head:[hp,1e10]},hp:{Head:hp+1e10}});
          const key=raidSimExpKey(a);
          raidCsExpBy.set(key,{t:sx.t,b:sx.by});
          raidSimExpMap.set(key,sx);
          const expected=raidExpAdjusted(a,sx.exp);
          raidLogRecoRows.set('Test',[{cards:names}]);
          await raidSimFillRecoDamage('Test',box);
          const shown=box.textContent.match(/應打 ([^(]+)/)?.[1];
          deckSimCards = names;
          await deckSimRun();
          if (deckSimRes.err) throw Error(id + ' ' + deckSimRes.err);
          const detail = deckSimRes.tap + deckSimRes.by.reduce((sum,x)=>sum+x,0);
          if (Math.abs(detail-deckSimRes.avg)>0.01) throw Error(id+' breakdown '+detail+' vs '+deckSimRes.avg);
          if (Math.abs(expected-deckSimRes.avg)>4) throw Error(id+' log '+expected+' vs deck '+deckSimRes.avg);
          raidSimExpMap.set(key,{tg,cap:1000});
          if (raidExpAdjusted(a,sx.exp)!==1000) throw Error('overkill cap');
          report.push({id,expected:formatNumAlwaysM(expected),shown,deck:formatNumAlwaysM(deckSimRes.avg),avg:deckSimRes.avg});
        }
        // 同加成才能套用，已有公會滾動係數時不重複修正。
        const cs = ['MoonBeam','MirrorForce','TeamTactics'];
        const key = raidDeckKeyOf(cs);
        RAID_CROSS_FACTORS.testBuff = {[key]:1.04};
        const factor = buff => raidDamageCalibration('test',cs,buff).factor;
        if (factor('testBuff')!==factor('other')) throw Error('double correction');
        raidDeckCal=null;
        if (Math.abs(factor('testBuff')/factor('other')-1.04)>1e-9) throw Error('missing cross calibration');
        const sig = Array(14).fill(false);
        raidRecoLast.set('Test'+raidRecoModeKey(),{at:Date.now(),sig:JSON.stringify(sig),rows:[{}],used:new Set(),n:1});
        sig[13]='new calibration';
        if (raidRecoReuse('Test',JSON.stringify(sig),[],1,null,null)) throw Error('stale calibration reused');
        return report;
      });
      if (baseline) assert.deepEqual(samples, baseline);
      else baseline = samples;
      for(const s of samples) {
        assert.equal(s.shown,s.expected);
        assert.equal(s.deck,s.expected);
      }
      console.log(path.basename(site),samples.map(s=>s.id+'='+s.deck).join(', '));
      await page.close();
    }
  } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
