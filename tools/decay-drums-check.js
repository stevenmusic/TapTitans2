'use strict';
const fs=require('node:fs'), assert=require('node:assert/strict'), vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'..'), html=fs.readFileSync(root+'/index.html','utf8');
const a=html.indexOf('function raidSimDeplete('), b=html.indexOf('function raidExposedMiss(',a);
const ctx=vm.createContext({
  raidTargetPlanAllowed:()=>true, raidTargetAllowed:()=>true,
  raidArmorFirstPlans:(_,__,plans)=>plans, raidHoldEnv:e=>e, raidHoldOf:()=>null,
  raidSimPartShareW:()=>1, RAID_SIM_PART_TOL:0.05,
  raidSimCapParts:(x,left)=>Object.values(left).reduce((s,v)=>s+Math.min(x/Object.keys(left).length,v),0)
});
vm.runInContext(html.slice(a,b),ctx);
const cards=['BattleDrums','CosmicBarb','DecayingAttack'];
const first={cards:['Haymaker','RuneAttack','TotemFairySkill'],tg:['Head'],raw:800e6,avg:800e6};
const decay={cards,tg:['Head'],raw:400e6,avg:400e6};
const env={hp:{Head:10e9,ChestUpper:8e9},hpA:{Head:6e9,ChestUpper:5e9},board:{Head:{layer:'armor'},ChestUpper:{layer:'armor'}}};
ctx.raidSimDeplete([{...first},{...decay}],env);
const p=[{...first},{...decay}];ctx.raidSimDeplete(p,env);
assert.equal(p[1].reFinal,true); assert.equal(p[1].rePlan,true);
assert.equal(p[1].hpAt.Head[0],5.2e9);assert.equal(p[1].hpAt.Head[1],4e9);
const different=[{...first,tg:['ChestUpper']},{...decay}];ctx.raidSimDeplete(different,env);
assert.equal(different[1].reFinal,true,'a different part can become stronger for decay');
assert.equal(different[1].hpAt.ChestUpper[0],4.2e9);
const normal=[{...first},{...decay,cards:['BurstCount','BurstBoost','MirrorForce']}];ctx.raidSimDeplete(normal,env);
assert.equal(normal[1].reFinal,undefined,'ordinary decks do not need refresh on same-layer damage');
const S=require('../raid-sim/raidsim'), F=require('../raid-sim/fastsim'), SK=require('../raid-sim/skills.json');
const P={...S.P0,...require('../raid-sim/calibration.json'),deckK:{}};
let checked=0;
for(const layer of ['armor','body'])for(const missing of [.15,.55,.70,.95])for(const buff of [{supportEffect:.15},{affChance:.3},{affDuration:.5},{affDamage:.3},{burstChance:.3},{burstDamage:.3},{all:.15},{}])for(const targets of [['Head'],['Head','ChestUpper'],['Head','ChestUpper','ArmUpperLeft','ArmUpperRight']]){
  const board=Object.fromEntries(S.LOCS.map(l=>[l,{layer,cursed:false}]));
  const hpMax=Object.fromEntries(S.LOCS.map(l=>[l,[10e9,10e9]]));
  const hp=Object.fromEntries(S.LOCS.map(l=>[l,layer==='armor'?[10e9*(1-missing),10e9]:[0,10e9*(1-missing)]]));
  const time=Object.keys(buff).length===0?3:0;
  const opt={deck:cards.map(id=>[id,55]),board,hpMax,hp,targets,buff,tau:2000,taps:400+20*time,dur:20+time,trackPart:true};
  const run=F.compile(opt,P,SK);assert(run);
  for(const seed of [1000,1001])assert.deepEqual(run(seed),S.simAttack({...opt,seed},P));
  checked++;
}
console.log('PASS: partial-layer depletion, alternate target, ordinary deck isolation, '+checked+' decay/drums states (fast/slow exact)');
