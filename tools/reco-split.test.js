const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

async function test(root) {
  const html = fs.readFileSync(path.resolve(root,'index.html'),'utf8');
  const start = html.indexOf('function raidSplitBand(');
  const code = html.slice(start, html.indexOf('/* 下一隻王的 k 組', start));
  let calls = 0, damage = 100;
  const Head = {armor:5, armorMax:40, body:20, bodyMax:60};
  const ctx = {
    raidState:{currentHp:20, bossOrdinal:1, parts:{Head,Leg:{armor:900,armorMax:900}}},
    raidBannedParts:['Leg'], raidNextRaidPending:()=>false, raidBossId:()=>1,
    raidNextSplitLast:{get:()=>null,set:()=>{}}, raidSplitPlan:new Map(), RAID_SPLIT_ETA_MIN:60,
    serverSessionsSummary:[{startedAt:1}], serverAttackLogCache:[],
    raidRoundCap:()=>{ calls++; return {dmg:damage}; },
    bossHpSeedRaid:()=>({seq:['A','B'], titans:[{n:'B',p:{Head:[10,10,10]}}]}),
    RAID_ENEMY_INDEX:{}, raidNextBansOf:()=>[], raidSimEnv:async()=>({})
  };
  vm.runInNewContext(code,ctx);
  const pick = (n=6)=>ctx.raidNextBossSplit(n,'test');
  assert.equal(await pick(), null);
  Head.armor = 0;
  assert.equal(await pick(1), null);
  assert.equal(calls,0);
  assert.equal(await pick(),null);
  ctx.serverAttackLogCache.push({raidStartedAt:1,totalDamage:100,ts:Date.now()});
  assert.equal((await pick()).band,'watch');
  ctx.serverAttackLogCache.length = 0;
  ctx.raidState.currentHp = Head.body = 15;
  assert.equal((await pick()).band,'joint');
  ctx.raidState.currentHp = Head.body = 5;
  const last = await pick();
  assert.equal(last.band,'finish');
  assert.equal(last.m,1);
  damage = 4;
  assert.equal(await pick(),null);
  damage = 100;
  ctx.raidState.bossOrdinal = 2;
  assert.equal(await pick(),null);
  console.log(root,'OK');
}
(async()=>{for(const dir of process.argv.length>2?process.argv.slice(2):['.']) await test(dir)})();
