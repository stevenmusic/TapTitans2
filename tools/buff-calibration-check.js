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
const sim = snapshot ? snapshot.sim.sim : Object.fromEntries(rows.map(a=>[key(a),{v:23,t:40e6,by:{Haymaker:200e6},tg:['Head'],cap:1e12}]));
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

const extra=vm.runInContext('({raidBuffCalMerge,raidHistoricalPrior,raidCalBuffNow})',C);
const make=()=>({card:{},deck:{},sup:{},pair:{}});
const current={startedAt:sa,buffType:'support'},other={startedAt:'2026-12-27',buffType:'burstDamage'};
const a0={...rows[0],raidStartedAt:sa},a1={...rows[0],raidStartedAt:other.startedAt,totalDamage:1e10,cardDamage:{Haymaker:1e10}};
C.serverSessionsSummary=[current,other];
const e={t:40e6,b:{Haymaker:200e6}};
let sameOnly=make(),mixed=make();
extra.raidBuffCalMerge(sameOnly,[a0],()=>e,1,'support');
extra.raidBuffCalMerge(mixed,[a0,a1],()=>e,1,'support');
assert.deepEqual(sameOnly,mixed);
let first=make(),second=make();
extra.raidBuffCalMerge(first,[a1],()=>e,1,'burstDamage');
extra.raidBuffCalMerge(second,[a1,a0],()=>e,1,'burstDamage');
assert.deepEqual(first,second);
C.raidPreview={buff:'burstDamage'};
assert.equal(extra.raidCalBuffNow(),'burstDamage');
const preview=t.raidDeckCalCompute();
assert.deepEqual(preview,extra.raidHistoricalPrior('burstDamage'));
C.raidPreview=null;
assert.equal(extra.raidCalBuffNow(),'support');
const cal=t.raidDeckCalCompute();
assert(cal&&cal.card&&cal.deck);
t.raidCalShareUse({raidCardCal:{Haymaker:2},raidDeckCal:{},raidTapCal:2,raidCalBuff:'support'});
const historic={...a1,attackDatetime:'old',totalDamage:240e6};
C.raidCsExpBy.set(key(historic),e);
assert(t.raidExpAdjusted(historic,240e6)<400e6,'historical record must not use current support multiplier');
console.log('PASS: historical buff, next-raid buff, unknown data isolation, common coefficients');
