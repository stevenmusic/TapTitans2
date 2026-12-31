#!/usr/bin/env node
/* Run without browser: node tools/personal-calibration-check.js
   Optional local audit snapshot JSON (not committed): --snapshot path.json */
const fs = require('fs'), vm = require('vm'), assert = require('node:assert/strict'), path = require('path');
const html = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
script.filter(s => s.trim()).forEach(s => new vm.Script(s));
const between = (a,b) => { const i=html.indexOf(a), j=html.indexOf(b,i+1); assert(i>=0&&j>i,a); return html.slice(i,j); };
const line = a => { const x=html.split('\n').find(l=>l.trimStart().startsWith(a)); assert(x,a); return x; };
const players = ['a','b','c','d'];
const cards = [{name:'Haymaker',level:40},{name:'AstralEcho',level:40},{name:'TotemFairySkill',level:40}];
const sa = '2026-12-30T14:30:15Z';
const rows = Array.from({length:64},(_,i)=>({player:players[i%4],playerCode:players[i%4],attackDatetime:new Date(Date.parse(sa)+i*1000).toISOString(),raidStartedAt:sa,cards,parts:[{part:'Head',damage:200e6,layer:'armor'}],tapDamage:(i%4===0?0.8:1.1)*40e6,cardDamage:{Haymaker:(i%4===0?0.8:1.1)*200e6},totalDamage:(i%4===0?0.8:1.1)*240e6}));
const key=a=> a.attackDatetime+'_'+a.player;
const idx = process.argv.indexOf('--snapshot'), snapshot=idx>=0 ? JSON.parse(fs.readFileSync(process.argv[idx+1],'utf8')) : null;
const realRows = snapshot ? Object.values(snapshot.attacks).flat() : rows;
const sim = snapshot ? snapshot.sim.sim : Object.fromEntries(rows.map(a=>[key(a),{v:22,t:40e6,by:{Haymaker:200e6},tg:['Head'],cap:1e12}]));
const C = vm.createContext({console, window:{}, raidPreview:null, raidCardCal:{}, raidDeckCal:null, raidDeckCalBase:{}, raidTapCal:1, raidLogCal:null, raidCalBuff:'', raidCalSpread:[.96,1.04], raidCalSpreadFromData:false, raidCalSpreadSave(v){C.raidCalSpread=v;}, raidCsExpBy:new Map(Object.entries(sim).map(([k,s])=>[k,{t:s.t,b:s.by}])), raidSimExpMap:new Map(Object.entries(sim)), sessionAttacksCache:new Map(), serverAttackLogCache:realRows,
  serverSessionsSummary:snapshot?snapshot.sessions:[{startedAt:sa,buffType:'support',attackCount:64}], sessionBuffFor:s=>s.buffType, raidSimPickStore:{}, raidSimHash:JSON.stringify, raidSimStable:v=>v,
  // Poison legacy state deliberately: even if present, none may affect current calculations.
  raidPlayerTau:{a:.75,b:1.25},raidPlayerCal:{tap:{a:.7,b:1.3},card:{a:{Haymaker:.5},b:{Haymaker:2}}},raidComboF:{a:.5,b:1.5}});
const parts=[
  line('const raidSimExpKey ='),line('const RAID_LOCS8 ='),between('        function raidAttackTargets','        const raidCsExpMem'),
  line('const RAID_CAL_PAIR_ON ='),line('const RAID_RANGE_Q ='),line('const RAID_RANGE_MIN_N ='),line('const raidDeckKeyOf ='),
  line('const RAID_BUFF_CAL ='),between('        function raidCalBuffNow','        let raidLogCal'),between('        function raidExpAdjusted','        // 攻擊紀錄和推薦共用校正。'),
  between('        function raidCalShareTake','        function refreshRaidLogCalibration()'),line('const RAID_SIM_PICK_VER ='),line('const raidPickUsable ='),line('function raidPickStored'),line('const RAID_RECO_VER ='),line('const RAID_CAL_SHARE_KV =')
];
vm.runInContext(parts.join('\n')+'\nthis.test={raidDeckCalCompute,raidDamageCalibration,raidExpAdjusted,raidPlayerP,raidCalShareTake,raidCalShareUse,raidPickUsable,raidPickStored,raidDeckKf,raidClickCount,RAID_RECO_VER,RAID_CAL_SHARE_KV,RAID_SIM_PICK_VER};',C);
const t=C.test;
const cal=t.raidDeckCalCompute();
assert(cal&&cal.card&&cal.deck);
assert(!('ptau' in cal)&&!('player' in cal));
t.raidCalShareUse({raidCardCal:{Haymaker:1.1},raidDeckCal:{'AstralEcho+Haymaker+TotemFairySkill':1.05},raidTapCal:1.02,raidPlayerTau:{a:.5,b:2},raidPlayerCal:{tap:{a:.5,b:2},card:{a:{Haymaker:.5},b:{Haymaker:2}}}});
const a=t.raidDamageCalibration('a',cards), b=t.raidDamageCalibration('b',cards);
assert.deepEqual(a,b); assert.equal(a.card.Haymaker,1.1); assert.equal(a.tap,1.02); assert.equal(a.deck,1.05);
const P={tapK:1.1,k:{Haymaker:1.03}}; assert.equal(t.raidPlayerP(P,'a'),P); assert.equal(t.raidPlayerP(P,'b'),P);
assert(!('raidPlayerTau' in t.raidCalShareTake())); assert(!('raidPlayerCal' in t.raidCalShareTake()));
const same={...rows[0],player:'b',playerCode:'b'}; C.raidCsExpBy.set(key(rows[0]), {t:40e6,b:{Haymaker:200e6}}); C.raidCsExpBy.set(key(same), {t:40e6,b:{Haymaker:200e6}});
assert.equal(t.raidExpAdjusted(rows[0],240e6),t.raidExpAdjusted(same,240e6));
C.raidSimPickStore[key(rows[0])]={v:10,o:10,x:10,ver:t.RAID_SIM_PICK_VER-1}; assert.equal(t.raidPickStored(rows[0]),null); assert(!t.raidPickUsable(C.raidSimPickStore[key(rows[0])]));
C.raidSimPickStore[key(rows[0])].ver=t.RAID_SIM_PICK_VER; assert(t.raidPickUsable(t.raidPickStored(rows[0])));
assert(t.RAID_RECO_VER>=172); assert.equal(t.RAID_CAL_SHARE_KV,'deck_cal_share_v2'); assert(html.includes('const vers = [RAID_RECO_VER]'));
console.log('PASS: HTML scripts, shared calibration, equal inputs across players, legacy cache isolation, pick cache version, recommendation cache version');
if(snapshot) {
 t.raidCalShareUse({raidCardCal:cal.card,raidDeckCal:cal.deck,raidTapCal:cal.tap,raidSupCal:cal.sup,raidPairCal:cal.pair});
 const current=snapshot.sessions[0].startedAt, j=realRows.filter(a=>a.raidStartedAt===current&&a.player.toLowerCase()==='junjin'&&sim[key(a)]?.by);
 const old=snapshot.share.v, calcOld=a=>{const e=sim[key(a)], who=a.playerCode||a.player, pc=old.raidPlayerCal?.card?.[who]||{}, names=a.cards.map(c=>c.name), dk=names.slice().sort().join('+'); return Math.min((e.t*old.raidTapCal*(old.raidPlayerCal?.tap?.[who]||1)+Object.entries(e.by).reduce((s,[c,v])=>s+v*(old.raidCardCal?.[c]||1)*(pc[c]||1),0))*t.raidDeckKf(old.raidDeckCal?.[dk],t.raidClickCount(a,e))*names.reduce((s,c)=>s*(old.raidSupCal?.[c]||1),1)*(old.raidPlayerTau?.[who]||1),e.cap||Infinity);};
 // Old formula for this player has no combo-specific/pair correction in these rows; the old shared snapshot is the actual comparison baseline.
 const avg=f=>j.reduce((s,a)=>s+f(a),0)/j.length;
 console.log(JSON.stringify({sampleCount:realRows.length,junjin:j.length,actual:avg(a=>a.totalDamage),oldExpected:avg(calcOld),newExpected:avg(a=>t.raidExpAdjusted(a,sim[key(a)].exp)),oldPersonal:snapshot.share.v.raidPlayerTau?.[j[0]?.playerCode],newPersonal:1},null,2));
}
