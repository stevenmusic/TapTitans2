'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const S=require('../raid-sim/raidsim'),F=require('../raid-sim/fastsim'),SK=require('../raid-sim/skills.json');
const P={...S.P0,...require('../raid-sim/calibration.json'),deckK:{}};
const ctx=vm.createContext({RaidSim:S,FastSim:F,fetch:async()=>({json:async()=>SK}),importScripts(){},console,performance,setTimeout,postMessage(){}});
vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../raid-sim/simworker.js'),'utf8'),ctx);
const plain=x=>JSON.parse(JSON.stringify(x));
async function main(){
 await vm.runInContext('ready',ctx);vm.runInContext('BUSY_MS=1e9',ctx);
 const screen=ctx.screen,ids=Object.keys(SK).sort(),cases=[];
 const plans=[['Head'],['ChestUpper'],['ArmUpperLeft'],['ArmUpperRight'],['Head','ChestUpper'],S.LOCS.slice()].filter(tg=>tg.every(k=>S.LOCS.includes(k))).map((tg,i)=>({tg,label:'p'+i,cap:1e12}));
 for(let i=0;i<ids.length;i++)for(let j=0;j<3;j++){
  const cards=[ids[i],ids[(i+4+j*3)%ids.length],ids[(i+13+j*5)%ids.length]].sort();
  const board=Object.fromEntries(S.LOCS.map((l,k)=>[l,{layer:j===0?'armor':j===1?'body':k%3===0?'armor':'body',cursed:j===0&&k%2===0}]));
  const base={deck:cards.map(id=>[id,60]),board,tau:1450,taps:600,dur:30,buff:[{burstDamage:.3},{supportEffect:.15},{affDamage:.3}][j],necro:{armor:.2,body:.2,head:.1,chest:.1,limb:.1,enemy:.1}};
  if(j===2){base.hp=Object.fromEntries(S.LOCS.slice(0,2).map(l=>[l,[board[l].layer==='armor'?4e7:0,2e8]]));base.hpLimits=Object.fromEntries(S.LOCS.map(l=>[l,base.hp[l]?base.hp[l].reduce((a,b)=>a+b,0):1e12]));}
  cases.push({base,cards,plans});
 }
 const n=cases.length, r4=[],full=[],resumed=[];let start=performance.now();
 for(const c of cases)r4.push(await screen(P,c.base,c.cards,c.plans,false,null,4));
 const t4=performance.now()-start;start=performance.now();
 for(const c of cases)full.push(await screen(P,c.base,c.cards,c.plans,false,null,16));
 const t16=performance.now()-start;start=performance.now();
 for(let i=0;i<n;i++){const c=cases[i];resumed.push(await screen(P,c.base,c.cards,c.plans,false,null,16,r4[i].per));}
 const t12=performance.now()-start;
 for(let i=0;i<n;i++)assert.deepEqual(plain(resumed[i]),plain(full[i]),cases[i].cards.join('+'));
 const topN=40, top=full.map((x,i)=>({i,avg:x.avg})).sort((a,b)=>b.avg-a.avg).slice(0,topN);
 const line=r4.map(x=>x.avg).sort((a,b)=>b-a)[topN-1]*.8;
 let rejectedDeck=0,rejectedPlan=0,changed4=0,maxGap=0,notBest=[];
 for(const {i} of top){const a=r4[i], b=full[i];if(a.tg.join()!==b.tg.join())changed4++;if(a.avg<line)rejectedDeck++;
 const x=a.alts.find(x=>x.tg.join()===b.tg.join());const p=cases[i].plans.find(p=>p.tg.join()===b.tg.join());
 const v=Math.min(x.raw,S.attackCap(cases[i].base,x.tg,p.cap,P));
 if(v<a.avg*.9){rejectedPlan++;maxGap=Math.max(maxGap,(b.avg-a.avg)/Math.max(1,b.avg));notBest.push(cases[i].cards.join('+'));}
 }
 console.log(JSON.stringify({decks:n,plans:n*plans.length,full16Exact:n,first4Ms:Math.round(t4),repeat16Ms:Math.round(t16),resume12Ms:Math.round(t12),refineSeedsSavedPct:25,topN,rejectedDeck,rejectedPlan,changedBestPlan4:changed4,maxGap,notBest},null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1});
