'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const S=require('../raid-sim/raidsim'), F=require('../raid-sim/fastsim'), SK=require('../raid-sim/skills.json');
const P={...S.P0,...require('../raid-sim/calibration.json'),deckK:{}};
const ids=Object.keys(SK).sort();
const near=(a,b,label)=>assert(Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b)),label+': '+a+' vs '+b);
const sample=(deck,board,targets,buff)=>({deck,board,targets,buff,tau:1500,taps:600,dur:30,
  necro:{armor:.1,body:.1,head:.1,chest:.1,limb:.1,enemy:.1},mirror:.2,
  trackPart:true,trackDamage:true,logCal:{k:P.k,tap:1.02,card:Object.fromEntries(deck.map(([id],i)=>[id,1+.05*i])),factor:1.01}});
let cases=0;
function check(opt){
  const fast=F.compile(opt,P,SK);assert(fast);
  const a=fast(1000),b=S.simAttack({...opt,seed:1000},P),old=S.simAttack({...opt,trackDamage:false,seed:1000},P);
  near(a.total,b.total,'engine total');near(b.total,old.total,'tracking does not change damage');
  for(const id of Object.keys(a.by))near(a.by[id],b.by[id],id);
  for(const l of S.LOCS)near(a.partDamage[l]||0,b.partDamage[l]||0,l);
  near(Object.values(a.partDamage).reduce((x,y)=>x+y,0),a.total,'part sum fast');
  near(Object.values(b.partDamage).reduce((x,y)=>x+y,0),b.total,'part sum slow');cases++;
  return a;
}
// Optional exhaustive single-seed parity across every unordered three-card combination.
if(process.argv.includes('--all-combos')){
  let n=0;
  for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)for(let k=j+1;k<ids.length;k++){
    const deck=[ids[i],ids[j],ids[k]].map(id=>[id,60]),board=Object.fromEntries(S.LOCS.map((l,p)=>[l,{layer:(p+n)%3===0?'body':'armor',cursed:(p+n)%5===0}]));
    const targets=[S.LOCS[n%8],S.LOCS[(n+1)%8]],buff=[{burstDamage:.3},{affDamage:.3},{supportEffect:.15},{affDuration:.5},{burstChance:.3},{affChance:.3},{all:.15},{}][n%8];
    check(sample(deck,board,targets,buff));n++;
  }
  console.log('PASS: '+n+' exhaustive three-card combinations');process.exit(0);
}
const buffs=[{burstDamage:.3},{affDamage:.3},{supportEffect:.15},{affDuration:.5},{burstChance:.3},{affChance:.3},{all:.15},{}];
for(let i=0;i<ids.length;i++){
  const deck=[ids[i],ids[(i+1)%ids.length],ids[(i+7)%ids.length]].map(id=>[id,60]).sort();
  for(const hp of [false,true]){
    const board=Object.fromEntries(S.LOCS.map((l,j)=>[l,{layer:j%3===0?'body':'armor',cursed:j===1}]));
    const opt=sample(deck,board,['Head','ChestUpper'],buffs[i%8]);
    if(hp){opt.hp={Head:[0,12e6],ChestUpper:[12e6,200e6]};opt.hpMax={Head:[0,500e6],ChestUpper:[500e6,500e6]};}
    check(opt);
  }
}
const board=Object.fromEntries(S.LOCS.map((l,i)=>[l,{layer:i===0?'armor':'body'}]));
const flak=check(sample([['FlakShot',60],['BurstBoost',60],['TotemFairySkill',60]],board,['Head'],{}));
assert(Object.entries(flak.partDamage).some(([l,d])=>l!=='Head'&&d>0),'ricochet must count off-target parts');
const slow=S.simFinal(sample([['FlakShot',60],['BurstBoost',60],['TotemFairySkill',60]],board,['Head'],{}),P);
near(Object.values(slow.partDamage).reduce((a,b)=>a+b,0),slow.raw,'batch part mean sums to total');
const html=fs.readFileSync(path.resolve(__dirname,'../index.html'),'utf8');
const ctx=vm.createContext({RAID_SIM_DFS_STEPS:10000,RAID_SIM_PART_TOL:.05,
  raidTargetPlanAllowed:()=>true,raidTargetAllowed:()=>true,
  raidArmorFirstPlans:(_,__,plans)=>plans,raidHoldEnv:e=>e,raidHoldOf:()=>null,raidSimPartShareW:()=>1});
vm.runInContext(html.slice(html.indexOf('function raidProjectedHits('),html.indexOf('async function raidSimFillRecoDamageInner(')),ctx);
const hits=ctx.raidProjectedHits({tg:['Head'],avg:100,partDamage:{Head:20,ChestUpper:80}},{Head:100,ChestUpper:100});
assert.equal(hits[0][1],20);assert.equal(hits[1][1],80);
const a={tg:['Head','ChestUpper'],avg:100,lo:95,hi:105,partDamage:{Head:95,ChestUpper:5}}, b={tg:['Head'],avg:80,lo:76,hi:84,partDamage:{Head:80}};
const joint=ctx.raidJointTargets([[a],[b]],{Head:100,ChestUpper:100});
assert.equal(joint[0].avg,100);assert.equal(joint[1].avg,5,'head already took 95, not 50');
vm.runInContext(html.slice(html.indexOf('function raidSimCapParts('),html.indexOf('function raidExposedMiss(')),ctx);
const later={cards:['DecayingAttack','CosmicBarb','BattleDrums'],tg:['Head'],raw:50,avg:50};
const early={...a,cards:['FlakShot','BurstBoost','TotemFairySkill'],raw:100};
const picks=[early,later],env={hp:{Head:1000,ChestUpper:1000},hpA:{Head:700,ChestUpper:500},board:{Head:{layer:'armor'},ChestUpper:{layer:'armor'}}};
ctx.raidSimDeplete(picks,env);
assert.equal(later.hpAt.Head[0],605);assert.equal(later.hpAt.ChestUpper[0],495);
assert.equal(ctx.raidSimCapParts(100,{Head:50,ChestUpper:100},{Head:95,ChestUpper:5}),55);
console.log('PASS: '+cases+' engine contexts, no damage regression, ricochet, batch conservation, asymmetric joint targets');
