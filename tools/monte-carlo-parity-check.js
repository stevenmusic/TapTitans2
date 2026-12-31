'use strict';
// node tools/monte-carlo-parity-check.js [full-attack-log.json attack-sim.json sessions.json]
// Or: node tools/monte-carlo-parity-check.js --all-combos (one shared seed per unordered triple)
// Each historically observed deck is checked once at actual levels and recorded targets;
// unrecorded board parts are synthesized, so this is a simulator parity test, not damage validation.
const fs = require('node:fs'), assert = require('node:assert/strict'), path = require('node:path'), vm = require('node:vm');
const S = require('../raid-sim/raidsim'), F = require('../raid-sim/fastsim'), SK = require('../raid-sim/skills.json');
const P = {...S.P0,...require('../raid-sim/calibration.json'), deckK:{},rangeQ:[.95,1.05]};
const args = process.argv.slice(2), cases = new Map();
const buffMap={support:{supportEffect:.15},afflictionDuration:{affDuration:.5},afflictionDamage:{affDamage:.3},burstDamage:{burstDamage:.3},burstChance:{burstChance:.3},afflictionChance:{affChance:.3},allDamage:{all:.15},timeBoost:{}};
const sample = (deck,targets,board,buff,tau=1400)=>({deck,targets,board,buff,tau,taps:deck.some(d=>d[0]==='BattleDrums')?400:600,dur:deck.some(d=>d[0]==='BattleDrums')?20:30,necro:{armor:.1,body:.1,head:.1,chest:.1,limb:.1,enemy:.1},mirror:.2,logCal:{k:P.k,tap:1.02,card:Object.fromEntries(deck.map(([id],i)=>[id,1+i*.03])),factor:1.01,deck:[1.02,.04,0]},trackPart:true});
if(args[0]==='--all-combos'){
  const ids=Object.keys(SK).sort(); let n=0,fast=0,skipped=0;
  for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)for(let k=j+1;k<ids.length;k++){
    const deck=[ids[i],ids[j],ids[k]].map(id=>[id,60]);
    const board=Object.fromEntries(S.LOCS.map((l,p)=>[l,{layer:(p+n)%3===0?'body':'armor',cursed:(p+n)%5===0}]));
    const targets=[S.LOCS[n%8]],buff=[{burstDamage:.3},{affDamage:.3},{supportEffect:.15},{affDuration:.5},{burstChance:.3},{affChance:.3},{all:.15},{}][n%8];
    const opt={deck,board,targets,buff,tau:1500,taps:600,dur:30,necro:{armor:.1,body:.1,head:.1,chest:.1,limb:.1,enemy:.1},mirror:.2,trackPart:true,logCal:{k:P.k,tap:1.01,card:{},factor:1.02}};
    const x=S.simAttack({...opt,seed:1000},P),run=F.compile(opt,P,SK),key=deck.map(d=>d[0]).join('+');
    assert(Number.isFinite(x.total),key);if(run){assert.deepEqual(run(1000),x,key);fast++;}else skipped++;
    if(++n%2000===0)console.log('progress',n);
  }
  console.log(JSON.stringify({allTriples:n,fastExact:fast,slowFallback:skipped}));
  process.exit(0);
}
if(args.length===3){
  const log=JSON.parse(fs.readFileSync(args[0])).attacks, sim=JSON.parse(fs.readFileSync(args[1])).sim;
  const sessions=JSON.parse(fs.readFileSync(args[2])).sessions;
  const buffs=new Map(sessions.map(s=>[s.startedAt,s.buffType]));
  for(const a of log){
    const e=sim[a.attackDatetime+'_'+a.player]; if(!e||a.cards?.length!==3||a.cards.some(c=>!SK[c.name])) continue;
    const deck=a.cards.map(c=>[c.name,c.level]).sort((a,b)=>a[0].localeCompare(b[0]));
    const tg=(e.tg||[]).filter(t=>S.LOCS.includes(t)); if(!tg.length) continue;
    const board=Object.fromEntries(S.LOCS.map(l=>[l,{layer:a.parts?.find(p=>p.part===l)?.layer==='body'?'body':'armor',cursed:false}]));
    const buffType=buffs.get(a.raidStartedAt); const opt=sample(deck,tg,board,buffMap[buffType]||{},Math.max(100,a.raidLevel||1000));
    if(buffType==='timeBoost'){opt.taps+=60;opt.dur+=3;}
    cases.set(deck.map(d=>d[0]).join('+'),opt);
  }
}else{
  const ids=Object.keys(SK); for(let i=0;i<ids.length;i++){
    const deck=[ids[i],ids[(i+1)%ids.length],ids[(i+7)%ids.length]].map(id=>[id,60]).sort();
    const board=Object.fromEntries(S.LOCS.map((l,j)=>[l,{layer:j%3===0?'body':'armor',cursed:j===1}]));
    const buffType=Object.keys(buffMap)[i%8],opt=sample(deck,[S.LOCS[i%8]],board,buffMap[buffType]);
    if(buffType==='timeBoost'){opt.taps+=60;opt.dur+=3;}
    cases.set(deck.map(d=>d[0]).join('+'),opt);
  }
}
// Explicit state-transition fixtures: plate break, body depletion, banned/cursed and true decay HP.
for(const ids of [['RuinousRust','TriangleSupport','AstralEcho'],['MentalFocus','PlagueAttack','SandsOfTime'],['DecayingAttack','MentalFocus','TotemFairySkill'],['LimbBurst','ExecutionersAxe','InnerTruth']]){
  const deck=ids.sort().map(id=>[id,60]), board=Object.fromEntries(S.LOCS.map((l,i)=>[l,{layer:i===6?'banned':i===7?'skeleton':i%2?'body':'armor',cursed:i===0}]));
  const opt=sample(deck,['Head','ChestUpper'],board,{supportEffect:.15});
  opt.hp={Head:[1e7,2e8],ChestUpper:[0,6e7]};opt.hpMax={Head:[1e8,5e8],ChestUpper:[1e8,5e8]};
  opt.miss={Head:[.9,.6],ChestUpper:[1,.88]};opt.curse={type:'Burst',per:.05};
  cases.set('board:'+ids.join('+'),opt);
}
const errors=[], exact=[], counts={}; let fallback=0, tested=0;
async function main(){
  // Execute the actual Worker source, including its fast-engine guard.
  const ctx=vm.createContext({RaidSim:S,FastSim:F,fetch:async()=>({json:async()=>SK}),importScripts(){},console,performance,setTimeout,postMessage(){}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../raid-sim/simworker.js'),'utf8'),ctx);
  await vm.runInContext('ready',ctx); vm.runInContext('BUSY_MS=1e9',ctx);
  const final=vm.runInContext('final',ctx);
  for(const [key,opt] of cases){
    const run=F.compile(opt,P,SK)||(++fallback,seed=>S.simAttack({...opt,seed},P));
    for(let i=0;i<2;i++){const r=run(1000+i);assert(Number.isFinite(r.total),key);assert.deepEqual(r,S.simAttack({...opt,seed:1000+i},P),key);}
    const o={tg:opt.targets,cap:testCap(tested)}, b=S.finalBatch(S.FINAL_RUNS,S.attackCap(opt,o.tg,o.cap,P),opt.hpLimits);
    do{b.add(run(b.seed()));}while(!b.done());
    const reference=S.finalEstimate(o,b.result(),P.rangeQ);
    const actual=await final(P,opt,o);
    assert.equal(actual.avg,reference.avg,key); assert.equal(actual.samples,reference.samples,key);
    // Confirm standalone fallback on a rotating subset of contexts.
    if(tested%25===0||key.startsWith('board:')){const slow=S.finalEstimate(o,S.simFinal(opt,P,S.FINAL_RUNS,o.cap),P.rangeQ);assert.equal(actual.avg,slow.avg,key);exact.push(key);}
    const n=400; let sum=0; for(let i=0;i<n;i++)sum+=run(20000+i).total/n;
    const err=Math.abs(actual.raw-sum)/Math.max(1,sum); errors.push({key,err,se:actual.se/Math.max(1,actual.raw)});
    counts[actual.samples]=(counts[actual.samples]||0)+1;
    if(++tested%100===0)console.log('progress',tested,'/',cases.size);
  }
  errors.sort((a,b)=>a.err-b.err); const pct=x=>+(x*100).toFixed(3);
  console.log(JSON.stringify({decks:tested,workerExact:tested,standaloneExact:exact.length,fastFallback:fallback,samples:counts,medianPct:pct(errors[Math.floor(errors.length/2)].err),p95Pct:pct(errors[Math.floor(errors.length*.95)].err),within1Pct:errors.filter(x=>x.err<=.01).length,within2Pct:errors.filter(x=>x.err<=.02).length,maxPct:pct(errors.at(-1).err),worst:errors.slice(-5)},null,2));
}
function testCap(i){return i%3===0?100e6:Infinity;}
main().catch(e=>{console.error(e);process.exitCode=1});
