'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const S=require('../raid-sim/raidsim');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const c=vm.createContext({CARD_LIMITS:{}}),take=(a,b)=>vm.runInContext(html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a))),c);
take('function raidMorningCounts(','function raidMorningNow(');
take('function raidLayerPlans(','/* 四肢比頭肚晚破');
const L=S.LOCS,ms=['BarbedMorningstar','MoonBeam','BurstBoost'],plans=L.map(k=>({tg:[k]}));
const b=(lays)=>Object.fromEntries(L.map((k,i)=>[k,{layer:lays[i]}]));
let cases=0,now=0,later=0;
for(let i=0;i<3**8;i++){
 let t=i;const board=b(L.map(()=>{const n=t%3;t=Math.floor(t/3);return ['armor','body','skeleton'][n];}));
 // Test real state of one randomly designated banned part, including banned body.
 if(i%2===0){const k=L[(i>>1)%8];board[k]={layer:'banned',under:board[k].layer};}
 const hpA=Object.fromEntries(L.map(k=>[k,board[k].layer==='armor'?1e9:0]));
 const hpB=Object.fromEntries(L.map(k=>[k,board[k].layer==='skeleton'?0:2e9]));
 const allowed=c.raidLayerPlans({board,hp:hpB},ms,plans);
 for(const p of allowed){const k=p.tg[0],n=c.raidMorningCounts(board);assert(board[k].layer==='armor'?n.body>=5:board[k].layer==='body'&&n.armor>=5);}
 const p=c.raidMorningPlan(board,hpA,hpB,L);
 if(p){assert(c.raidMorningFull(p.board,p.tg));if(p.now){now++;assert(c.raidMorningFull(board,p.tg));}else later++;}
 cases++;
}
assert.equal(c.raidMorningTargets(['Head','ChestUpper','ArmUpperLeft']).length,7);
const four=b(['body','body','body','body','armor','armor','armor','armor']);
assert.equal(c.raidLayerPlans({board:four},ms,plans).length,0);
const five=b(['body','body','body','body','body','armor','armor','armor']);
assert.equal(c.raidLayerPlans({board:five},ms,plans).length,3);
const banned={...four,HandLeft:{layer:'banned',under:'body'}};
assert.equal(c.raidMorningCounts(banned).body,5);
assert(c.raidMorningFull(banned,['HandRight']));
const armor=b(['body','body','armor','armor','armor','armor','armor','skeleton']);
assert(c.raidMorningFull(armor,['Head']));assert(!c.raidMorningFull(armor,['ArmUpperLeft']));
const F=require('../raid-sim/fastsim'),SK=require('../raid-sim/skills.json'),P={...S.P0,...require('../raid-sim/calibration.json'),deckK:{}};
let equalCases=0;
for(const target of L)for(const layer of ['body','armor']){
 const opposite=layer==='body'?'armor':'body',rest=L.filter(k=>k!==target);let ref;
 for(const n of [5,6,7]){
  const board=Object.fromEntries(L.map(k=>[k,{layer:rest.slice(0,n).includes(k)?opposite:layer,cursed:false}]));
  const hpA=Object.fromEntries(L.map(k=>[k,board[k].layer==='armor'?3e9:0])),hpB=Object.fromEntries(L.map(k=>[k,3e9]));
  assert(c.raidMorningFull(board,[target]),target+' '+layer+' '+n);
  const plan=c.raidMorningPlan(board,hpA,hpB,L);assert(plan.now);assert(plan.tg.includes(target));assert.equal(plan.mode,layer);
  const opt={deck:[['BarbedMorningstar',60]],targets:[target],board,tau:1450,taps:600,dur:30,mirror:.2,necro:{armor:.1,body:.1,head:.1,chest:.1,limb:.1,enemy:.1}};
  const r=S.simAttack({...opt,seed:1000},P);const fast=F.compile(opt,P,SK);assert(fast);assert.deepEqual(fast(1000),r);assert(r.by.BarbedMorningstar>0);
  if(ref===undefined)ref=r.by.BarbedMorningstar;else assert.equal(r.by.BarbedMorningstar,ref);
  equalCases++;
 }
}
assert(html.includes('帶刺的晨星丨5 盔甲再打肉體'));assert(html.includes('帶刺的晨星丨5 肉體再打盔甲'));
console.log(JSON.stringify({states:cases,now,later,equalDamageCases:equalCases,invalidFour:'blocked',bannedActualState:'counted',labels:'PASS'}));
