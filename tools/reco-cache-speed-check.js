'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{performance}=require('node:perf_hooks'),path=require('node:path');
const S=require('../raid-sim/raidsim'),F=require('../raid-sim/fastsim'),SK=require('../raid-sim/skills.json'),P={...S.P0,...require('../raid-sim/calibration.json'),deckK:{},rangeQ:[.95,1.05]};
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const ctx=vm.createContext({RaidSim:S,RAID_SIM_FINAL_RUNS:100,RAID_SIM_SCREEN_RUNS:16,raidSimJobMemo:new Map(),raidSimMemoIdbMark(){},structuredClone});
vm.runInContext(html.slice(html.indexOf('function raidSimClone('),html.indexOf('function raidSimMemoScreen(')),ctx);
const w=vm.createContext({RaidSim:S,FastSim:F,fetch:async()=>({json:async()=>SK}),importScripts(){},console,performance,setTimeout,postMessage(){}});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../raid-sim/simworker.js'),'utf8'),w);
const plain=x=>JSON.parse(JSON.stringify(x)),data=(x)=>plain(Object.fromEntries(['raw','avg','lo','hi','partDamage','samples','se','breakdown','q25','q75','effectiveCap'].map(k=>[k,x[k]])));
async function final(j){vm.runInContext('JM=0;JMP={}',w);const o=await w.final(P,j.base,j.o,j.runs);return {...o,mx:vm.runInContext('JM',w),mxp:vm.runInContext('JMP',w)};}
(async()=>{
 await vm.runInContext('ready',w);vm.runInContext('BUSY_MS=1e9',w);
 const ids=Object.keys(SK).filter(k=>k!=='DecayingAttack'),cases=[];
 for(let i=0;i<36;i++){
  const deck=[ids[i],ids[(i+5)%ids.length],ids[(i+13)%ids.length]].sort().map(k=>[k,60]);
  const board=Object.fromEntries(S.LOCS.map((k,j)=>[k,{layer:j%3?'body':'armor',cursed:false}]));
  const hpLimits=Object.fromEntries(S.LOCS.map(k=>[k,8e9]));
  const base={deck,board,hpLimits,tau:1450,taps:600,dur:30,mirror:.2,necro:{armor:.1,body:.1,head:.1,chest:.1,limb:.1,enemy:.15},buff:{supportEffect:.15}};
  if(i%3===0)base.hp={Head:[2e9,5e9],ChestUpper:[0,2e9]};
  const o={tg:['Head','ChestUpper'],cap:16e9};
  cases.push({kind:'f',base,o,runs:100});
 }
 let reused=0,coldMS=0,warmMS=0,checks=0;
 for(const j of cases){
  const old=await final(j);
  assert(old.uncapped);assert.equal(old.raw,old.cappedAvg);
  ctx.raidSimMemoAdd(ctx.raidSimMemoKeyU('p',j),j,old);
  const hpLimits=Object.fromEntries(S.LOCS.map(k=>[k,7e9]));
  const next={...j,base:{...j.base,hpLimits,hp:j.base.hp?{Head:[1.9e9,5e9],ChestUpper:[0,1.95e9]}:undefined},o:{...j.o,cap:14e9}};
  let t=performance.now();const e=ctx.raidSimMemoFindU('p',next,P);assert(e);const got=ctx.raidSimMemoFinal(P,next,e);warmMS+=performance.now()-t;
  t=performance.now();const fresh=await final(next);coldMS+=performance.now()-t;
  assert.deepEqual(data(got),data(fresh));reused++;
  assert.equal(ctx.raidSimMemoFindU('new-buff',next,P),null);
  assert.equal(ctx.raidSimMemoFindU('p',{...next,o:{...next.o,cap:0}},P),null);
  const k=Object.keys(old.maxPart).find(k=>old.maxPart[k]>0);
  if(k){assert.equal(ctx.raidSimMemoFindU('p',{...next,base:{...next.base,hpLimits:{...hpLimits,[k]:1}}},P),null);checks++;}
  if(j.base.hp){assert.equal(ctx.raidSimMemoFindU('p',{...next,base:{...next.base,hp:{...next.base.hp,Head:[1,5e9]}}},P),null);checks++;}
  assert.equal(ctx.raidSimMemoKeyU('p',{...next,base:{...next.base,deck:[['DecayingAttack',60],...next.base.deck.slice(1)]}}),null);
 }
 // Verify the real batch dispatcher collapses identical final jobs, but keeps each plan label.
 let dispatched=0;
 Object.assign(ctx,{raidSimPoolGet:()=>({}),RAID_SIM_MEMO_ON:true,window:{RAID_SIM_MEMO_NOIDB:true},raidSimMemoIdb:{db:{}},raidSimParamKey:()=> 'dedup-test',raidSimMemoStat:{hit:0,miss:0},raidSimParallelRun:async(P,js)=>{dispatched+=js.length;return Promise.all(js.map(final));}});
 vm.runInContext(html.slice(html.indexOf('async function raidSimParallel(P, jobs'),html.indexOf('async function raidSimParallelRun(')),ctx);
 const j=cases[0], batch=await ctx.raidSimParallel(P,[{...j,o:{...j.o,plan:'A'}},{...j,o:{...j.o,plan:'B'}}]);
 assert.equal(dispatched,1);assert.deepEqual(data(batch[0]),data(batch[1]));assert.equal(batch[1].plan,'B');
 console.log(JSON.stringify({reused,exact:reused,dedupJobs:dispatched,rejectedUnsafe:checks+cases.length*3,coldMs:Math.round(coldMS),memoMs:+warmMS.toFixed(2),savedPct:+(100*(1-warmMS/coldMS)).toFixed(2)},null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
