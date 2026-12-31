'use strict';
// node tools/board-audit.js SNAPSHOT_DIR replay.ndjson > report.json
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {summarize,LIMIT}=require('./raid-formula-audit');
const [dir,replay]=process.argv.slice(2), read=f=>JSON.parse(fs.readFileSync(path.join(dir,f+'.json'),'utf8'));
const sim=read('attack-sim').sim,players=new Set(read('clan-data').data.players_data.map(p=>p.player_code)),sessions=new Map(read('raid-sessions-summary').sessions.map(s=>[s.startedAt,s.buffType]));
const attacks=read('full-attack-log').attacks;
const locs=['Head','ChestUpper','ArmUpperLeft','ArmUpperRight','HandLeft','HandRight','LegUpperLeft','LegUpperRight'];
const rows=[],seen=new Set(),decks=new Map(),why={};
function add(m,k,v){if(!m.has(k))m.set(k,[]);m.get(k).push(v);}
function group(list,key){
 const m=new Map();for(const r of list)add(m,key(r),r);
 return Array.from(m,([key,v])=>({key,...summarize(v)})).sort((a,b)=>+b.flag-+a.flag||b.n-a.n);
}
const eligible=attacks.filter(a=>sim[(a.attackDatetime||a.ts)+'_'+a.player]?.b&&players.has(a.playerCode));
for(const line of fs.readFileSync(replay,'utf8').trim().split('\n')){
 const o=JSON.parse(line),a=attacks[o.i],e=sim[(a.attackDatetime||a.ts)+'_'+a.player];
 assert(e.b&&players.has(a.playerCode)&&!seen.has(o.i)&&o.total>0);seen.add(o.i);
 const cards=a.cards.map(c=>c.name).sort(),deck=cards.join('+'),actual=a.totalDamage;
 const d={},layers=new Set(),armor={},body={};
 for(const p of a.parts)if(p.damage>0){
   d[p.part]=(d[p.part]||0)+p.damage;layers.add(p.layer);
   const z=p.layer==='armor'?armor:body;z[p.part]=(z[p.part]||0)+p.damage;
 }
 const hit=Object.keys(d),top=Math.max(...Object.values(d));
 const target=hit.filter(k=>d[k]>=.25*top);
 const mainArmor=cards.includes('FlakShot')&&Object.keys(armor).length&&!hit.some(k=>!armor[k]&&d[k]>2*Math.max(...Object.keys(armor).map(l=>d[l])));
 const tg=mainArmor?Object.keys(armor).filter(k=>d[k]>=.25*Math.max(...Object.keys(armor).map(l=>d[l]))):target;
 const bad=hit.some(k=>!locs.includes(k))||!actual||a.imported||a.placeholder||Math.abs(Object.values(d).reduce((a,b)=>a+b,0)/actual-1)>.01;
 const mismatch=hit.some(k=>{const i=locs.indexOf(k);return (armor[k]||0)>1.05e6*e.ha?.[i]+1e6||(body[k]||0)>1.05e6*(e.h?.[i]-e.ha?.[i])+1e6;});
 const conflict=tg.some(k=>{const i=locs.indexOf(k);return /[SXx]/.test(e.b[i])||e.b[i]==='B'&&(armor[k]||0)>=top*.25;});
 const reason=bad?'invalid':!e.ha||!e.h||!e.cap?'missingHP':conflict?'boardConflict':mismatch?'layerHP':Math.max(actual,o.total)>=e.cap*.97?'capped':a.tapDamage<.25*o.tap?'shortTap':cards.includes('DecayingAttack')&&!e.ms?'missingDecay':'clean';
 why[reason]=(why[reason]||0)+1;
 const r={i:o.i,tap:a.tapDamage,simTap:o.tap,player:a.playerCode,session:a.raidStartedAt,deck,cards,buff:sessions.get(a.raidStartedAt),actual,expected:o.total,parts:tg.length,layers:[...layers].sort().join('+'),curse:tg.some(k=>/[ax]/.test(e.b[locs.indexOf(k)])),region:[...new Set(tg.map(k=>k==='Head'?'head':k==='ChestUpper'?'chest':'limb'))].sort().join('+'),reason,
  components:cards.filter(c=>o.by[c]>0&&a.cardDamage?.[c]>0).map(card=>({card,actual:a.cardDamage[card],expected:o.by[card]}))};
 add(decks,deck,r);if(reason==='clean')rows.push(r);
}
assert.equal(seen.size,eligible.length,'incomplete replay or changed snapshots');
const components=rows.flatMap(r=>r.components.map(c=>({...r,...c})));
const ratios=components.filter(r=>r.tap>0&&r.simTap>0).map(r=>({...r,actual:r.actual/r.tap,expected:r.expected/r.simTap}));
const byDeck=Array.from(decks,([key,v])=>({key,total:v.length,clean:summarize(v.filter(x=>x.reason==='clean'))}));
const context=r=>[r.parts,r.layers,r.region,r.curse?'cursed':'plain'].join('|');
console.log(JSON.stringify({why,thresholds:LIMIT,count:seen.size,all:summarize(rows),byDeck,bySession:group(rows,r=>r.session),byContext:group(rows,r=>r.deck+'|'+context(r)),byBuff:group(rows,r=>r.buff),byDeckBuff:group(rows,r=>r.deck+'|'+r.buff),byCard:group(rows.flatMap(r=>r.cards.map(card=>({...r,card}))),r=>r.card),byComponentRatioBuff:group(ratios,r=>r.card+'|'+r.buff),byComponentRatioContext:group(ratios,r=>r.card+'|'+context(r)),byComponentTapRatio:group(ratios,r=>r.card),byComponent:group(components,r=>r.card),byComponentBuff:group(components,r=>r.card+'|'+r.buff),byLayer:group(rows,r=>r.layers),byPartCount:group(rows,r=>r.parts)}));
