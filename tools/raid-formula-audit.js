#!/usr/bin/env node
'use strict';
// Read-only audit: node tools/raid-formula-audit.js sessions.json sim.json attacks*.json
// Input: /sessions summary, /attack-sim response, per-session raw attack exports.
// No network, player multipliers, writes, or automatic changes to formulas.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const LIMIT = { minAttacks: 20, minPlayers: 5, minSessions: 2, share: .75, median: .05, deadband: .02 };
const LOCS = ['Head','ChestUpper','ArmUpperLeft','ArmUpperRight','HandLeft','HandRight','LegUpperLeft','LegUpperRight'];
const mean = a => a.reduce((s,x) => s+x,0)/a.length;
const median = a => { const v = [...a].sort((x,y)=>x-y); return (v[(v.length-1)>>1]+v[v.length>>1])/2; };
const pct = x => Math.round(x*10000)/100;
const uniq = a => [...new Set(a)];
function summarize(rows, limit=LIMIT) {
  const n=rows.length, players=uniq(rows.map(r=>r.player)).length, sessions=uniq(rows.map(r=>r.session)).length;
  if(!n) return null;
  // positive: actual damage was below the estimate; negative: estimate too low.
  const err=rows.map(r=>r.expected/r.actual-1);
  const over=err.filter(x=>x>limit.deadband).length/n, under=err.filter(x=>x < -limit.deadband).length/n;
  const med=median(err), dir=med>0?'expected-high':'expected-low';
  const share=med>0?over:under;
  // Require a consistent direction across sessions, not a single raid driving the pooled signal.
  const bySession=Object.fromEntries(uniq(rows.map(r=>r.session)).map(k=>[k,median(rows.filter(r=>r.session===k).map(r=>r.expected/r.actual-1))]));
  const supports=Object.values(bySession).filter(x=>Math.sign(x)===Math.sign(med) && Math.abs(x)>limit.deadband).length;
  return {n,players,sessions,actualLowPct:pct(over),actualHighPct:pct(under),medianBiasPct:pct(med),mapePct:pct(mean(err.map(Math.abs))),direction:dir,
    flag:n>=limit.minAttacks&&players>=limit.minPlayers&&sessions>=limit.minSessions&&supports>=limit.minSessions&&share>=limit.share&&Math.abs(med)>=limit.median};
}
function group(rows, fn) {
  const m=new Map();for(const r of rows){const key=fn(r);if(!m.has(key))m.set(key,[]);m.get(key).push(r);}
  return [...m].map(([key,v])=>({key,...summarize(v)})).sort((a,b)=>Number(b.flag)-Number(a.flag)||b.n-a.n);
}
function audit(rows) {
  const byDeck=group(rows,r=>r.deck);
  const byContext=group(rows,r=>[r.deck,r.buff,r.parts,r.layers].join('|'));
  const byCard=group(rows.flatMap(r=>r.cards.map(card=>({...r,card}))),r=>r.card);
  const byCardBuff=group(rows.flatMap(r=>r.cards.map(card=>({...r,card}))),r=>r.card+'|'+r.buff);
  const components=rows.flatMap(r=>(r.components||[]).map(c=>({...r,...c})));
  const byComponent=group(components,r=>r.card), byComponentContext=group(components,r=>[r.card,r.deck,r.buff,r.parts,r.layers].join('|'));
  return {byComponent,byComponentContext,thresholds:LIMIT,all:summarize(rows),byDeck,byContext,byCard,byCardBuff};
}
function hit(a,layer) {return uniq((a.parts||[]).filter(p=>p.damage>0&&LOCS.includes(p.part)&&(!layer||p.layer===layer)).map(p=>p.part));}
function targets(a) {
  const h=hit(a),armor=a.cards.some(c=>c.name==='FlakShot')?hit(a,'armor'):[];
  if(!armor.length)return h;
  const damage=l=>(a.parts||[]).filter(p=>p.part===l).reduce((n,p)=>n+p.damage,0);
  return h.some(l=>!armor.includes(l)&&damage(l)>2*Math.max(...armor.map(damage)))?h:armor;
}
function normalize(a,e,sessions,minVersion) {
  if(a.placeholder||a.imported||a.cards?.length!==3||!a.playerCode||!a.raidStartedAt||!e?.by||!e.b||!(e.exp>0)||!(a.totalDamage>0)||!Array.isArray(e.tg)||!(e.v>=22))return null;
  if(!Array.isArray(a.parts)||!a.parts.length||a.parts.some(p=>!Number.isFinite(p.damage)||p.damage<0))return null;
  const cards=a.cards.map(c=>c.name).sort();if(new Set(cards).size!==3)return null;
  if(e.v<minVersion && (e.v!==22 || minVersion!==23 || cards.includes("TotemFairySkill")))return null;
  const sum=a.parts.reduce((x,p)=>x+p.damage,0); if(Math.abs(sum/a.totalDamage-1)>.01)return null;
  // Do not flag capped/finishing attacks, target mismatches, or unreliable armor history.
  if(!(e.cap>0)||Math.max(e.exp,a.totalDamage)>=e.cap*.97)return null;
  const tg=targets(a); if(!tg.length||tg.length!==e.tg.length||tg.some((l,i)=>l!==e.tg[i]))return null;
  if(a.parts.some(p=>p.layer==='armor'&&p.damage>(Number(e.ha?.[LOCS.indexOf(p.part)])||0)*1.05e6+1e6))return null;
  const sums={};for(const p of a.parts)if(tg.includes(p.part))sums[p.part]=(sums[p.part]||0)+p.damage;
  const top=Math.max(...Object.values(sums));const parts=Object.values(sums).filter(x=>x>=top*.25).length;
  if(!(parts>0))return null;
  const layers=uniq(a.parts.filter(p=>p.damage>0).map(p=>p.layer)).sort().join('+');
  const components=cards.map(card=>({card,actual:a.cardDamage?.[card],expected:e.by[card]}))
    .filter(c=>Number.isFinite(c.actual)&&c.actual>0&&Number.isFinite(c.expected)&&c.expected>0);
  return {layers,components,player:a.playerCode,session:a.raidStartedAt,deck:cards.join('+'),cards,buff:sessions.get(a.raidStartedAt)||'unknown',parts,actual:a.totalDamage,expected:e.exp};
}
function main(args) {
  if(args[0]==='--self-test'){
    const row=i=>({player:'p'+i%10,session:'s'+i%2,deck:'A+B+C',cards:['A','B','C'],buff:'support',parts:1,actual:100,expected:110});
    let r=Array.from({length:24},(_,i)=>row(i));
    assert.equal(summarize(r).flag,true);assert.equal(summarize(r).actualLowPct,100);
    assert.equal(summarize(r.map(x=>({...x,expected:90}))).direction,'expected-low');
    assert.equal(summarize(r.map(x=>({...x,expected:101}))).flag,false);
    assert.equal(summarize(r.slice(0,10)).flag,false);
    assert.equal(summarize(r.map(x=>({...x,player:'p1'}))).flag,false);
    assert.equal(summarize(r.map(x=>({...x,session:'s1'}))).flag,false);
    assert.equal(summarize(r.map((x,i)=>({...x,expected:i%2?90:110}))).flag,false);
    console.log('PASS: direction, deadband, sample size, player count, cross-raid consistency');return;
  }
  let minVersion=23;
  if(args[0]==='--min-version'){minVersion=Number(args[1]);args=args.slice(2);}
  if(args.length<3||!Number.isInteger(minVersion)||minVersion<22)throw Error('Usage: node tools/raid-formula-audit.js [--min-version 22] sessions.json sim.json attacks*.json (default v23; v22 for pre-change baseline)');
  const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
  const unwrap=(f,key)=>{const data=read(f);return data[key]??data;};
  const sessions=new Map(unwrap(args[0],'sessions').map(s=>[s.startedAt,s.buffType]));
  const data=read(args[1]),sim=data.sim||data;
  const rows=[],seen=new Set();let excluded=0;
  for(const f of args.slice(2))for(const a of unwrap(f,'attacks')){
    const k=(a.attackDatetime||a.ts)+'_'+a.player;if(seen.has(k))continue;seen.add(k);
    const r=normalize(a,sim[k],sessions,minVersion);if(r)rows.push(r);else excluded++;
  }
  console.log(JSON.stringify({minVersion,eligible:rows.length,excluded,...audit(rows)},null,2));
}
if(require.main===module)main(process.argv.slice(2));
module.exports={summarize,audit,normalize,LIMIT};
