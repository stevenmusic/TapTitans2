'use strict';
// Read-only backtest: node tools/part-distribution-audit.js sessions.json attack-sim.json full-attack-log.json
// Historical account research/loyalty/morale may be unavailable: use one common estimated base,
// never fit a personal multiplier. Compare relative distribution, not total damage accuracy.
const fs=require('node:fs'),S=require('../raid-sim/raidsim'),F=require('../raid-sim/fastsim'),SK=require('../raid-sim/skills.json');
const P={...S.P0,...require('../raid-sim/calibration.json'),deckK:{}};
if(process.argv.length!==5)throw Error('Usage: node tools/part-distribution-audit.js sessions.json attack-sim.json attacks.json');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const ss=new Map(read(process.argv[2]).sessions.map(x=>[x.startedAt,x.buffType])),s=read(process.argv[3]).sim,a=read(process.argv[4]).attacks;
const B={support:{supportEffect:.15},afflictionChance:{affChance:.3},afflictionDamage:{affDamage:.3},afflictionDuration:{affDuration:.5},burstChance:{burstChance:.3},burstDamage:{burstDamage:.3},allDamage:{all:.15},timeBoost:{}};
let data=[],keys=new Set();
for(const x of a){
  const key=x.attackDatetime+'_'+x.player,e=s[key],buff=ss.get(x.raidStartedAt);
  if(!e||!buff||e.v<20||!e.b||!e.ha||!e.h||!e.tg||e.tg.length<2||e.cap<Math.max(e.exp,x.totalDamage)*1.05||x.cards?.length!==3||x.cards.some(c=>!SK[c.name])||!x.parts?.length||!(x.totalDamage>0)||keys.has(key))continue;
  if(x.parts.some(p=>p.layer==='armor'&&!['A','a'].includes(e.b[S.LOCS.indexOf(p.part)])))continue;
  keys.add(key);data.push({x,e,buff});
}
const selected=data.filter((_,i)=>i%Math.max(1,Math.floor(data.length/500))===0),res=[];
for(const {x,e,buff} of selected){
  const board=Object.fromEntries(S.LOCS.map((l,i)=>{const c=e.b[i];return [l,c==='X'||c==='x'?{layer:'banned',cursed:c==='x',under:e.u?.[i]==='A'?'armor':'body'}:c==='A'||c==='a'?{layer:'armor',cursed:c==='a'}:c==='B'?{layer:'body'}:{layer:'skeleton'}]}));
  const hp=Object.fromEntries(S.LOCS.map((l,i)=>[l,[e.ha[i]*1e6,Math.max(0,e.h[i]-e.ha[i])*1e6]]).filter(([l])=>['armor','body'].includes(board[l].layer)));
  const miss=Object.fromEntries(S.LOCS.map((l,i)=>[l,e.ms?.[i]]).filter(x=>x[1])),deck=x.cards.map(c=>[c.name,c.level]).sort();
  const dur=(deck.some(c=>c[0]==='BattleDrums')?20:30)+(buff==='timeBoost'?3:0);
  const opt={deck,board,hp,miss,targets:e.tg,buff:B[buff]||{},tau:4.002*Math.pow(x.raidLevel||1000,.884)*1.34*1.3,taps:dur*20,dur,mirror:x.cycle>=2?.35:0,curse:e.c&&{type:e.c[0],per:e.c[1]},trackDamage:true};
  const run=F.compile(opt,P,SK);if(!run)continue;
  const b=S.finalBatch(30);do{b.add(run(b.seed()))}while(!b.done());const r=b.result();
  const actual=Object.fromEntries(S.LOCS.map(l=>[l,x.parts.filter(p=>p.part===l).reduce((sum,p)=>sum+p.damage,0)]));
  let eq={},rest=x.totalDamage;e.tg.slice().sort((a,b)=>e.h[S.LOCS.indexOf(a)]-e.h[S.LOCS.indexOf(b)]).forEach((l,i)=>{const d=Math.min(e.h[S.LOCS.indexOf(l)]*1e6,rest/(e.tg.length-i));eq[l]=d;rest-=d;});
  const err=p=>{const sum=Object.values(p).reduce((t,d)=>t+d,0);return S.LOCS.reduce((a,l)=>a+Math.abs((p[l]||0)/Math.max(1,sum)-actual[l]/x.totalDamage),0)/2;};
  res.push([err(eq),err(r.partDamage)]);
}
const mean=i=>res.reduce((a,x)=>a+x[i],0)/res.length,med=i=>res.map(x=>x[i]).sort((a,b)=>a-b)[res.length>>1];
console.log(JSON.stringify({eligible:data.length,sample:res.length,meanEqual:mean(0),meanSim:mean(1),medianEqual:med(0),medianSim:med(1),improved:res.filter(x=>x[1]<x[0]).length},null,2));
