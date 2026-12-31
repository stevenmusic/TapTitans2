'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const D=path.resolve(__dirname,'../raid-sim');
const S=require(D+'/raidsim.js'),F=require(D+'/fastsim.js'),SK=require(D+'/skills.json'),cal=require(D+'/calibration.json');
const p={...S.P0,...cal,deckK:{},tapK:1};
const board=Object.fromEntries(S.LOCS.map(l=>[l,{layer:'armor',cursed:false}]));

const calculate=(deck,buff,P=p)=>{
  const opt={deck,buff,board,targets:['Head'],tau:1000,taps:600,dur:30,seed:.999};
  const fast=F.compile(opt,P,SK);assert.ok(fast,'fast engine exists');
  for(let seed=1000;seed<1010;seed++)assert.deepEqual(fast(seed),S.simAttack({...opt,seed},P));
  return S.simMean(opt,100,P).total;
};
const deck=[['TotemFairySkill',50],['MoonBeam',50],['SkullBash',50]];
const normal=calculate(deck,{}),buffed=calculate(deck,{supportEffect:.15});
assert.ok(buffed>normal*1.1 && buffed<normal*1.15,'full support effect increases totem contribution, not the base damage');
assert.ok(calculate(deck,{supportEffect:.15},{...p,totemExtra:false})>calculate(deck,{},{...p,totemExtra:false}));
const noSupport=[['MoonBeam',50],['SkullBash',50],['Fragmentize',50]];
assert.equal(calculate(noSupport,{}),calculate(noSupport,{supportEffect:.15}),'no support card: exact same result');
console.log('PASS: 100-run seed range, fast/slow parity, support effect scope');

const gas=[['MentalFocus',60],['RuinousRust',60],['TotemFairySkill',60]];
assert(calculate(gas,{supportEffect:.15})>calculate(gas,{}));
for (const layer of ['armor','body']) {
  for(const part of S.LOCS) board[part].layer=layer;
  for(const buff of [{affDuration:.5},{supportEffect:.15},{}]){
    calculate([['MentalFocus',60],['PlagueAttack',60],['SandsOfTime',60]],buff);
    calculate([['MirrorForce',60],['ExecutionersAxe',60],['InnerTruth',60]],buff);
  }
}
console.log('PASS: gas, head/torso, armor and body parity');
const html=fs.readFileSync(path.resolve(D,'../index.html'),'utf8');
const fn=html.slice(html.indexOf('function raidRestoreHitBoard('),html.indexOf('function raidReplayStale('));
const restore=new Function('RAID_LOCS8',fn+'\nreturn raidRestoreHitBoard;')(S.LOCS);
const snap={b:'XSSSSSBB',h:[36282,1099,0,0,0,0,784,1323],ha:[14164,1099,0,0,0,0,0,0]};
const attack={parts:[{part:'ChestUpper',layer:'armor',damage:1098540447},{part:'ArmUpperLeft',layer:'armor',damage:7000}]};
const fixed=restore(attack,snap);
assert.equal(fixed.b,'XASSSSBB');assert.equal(snap.b,'XSSSSSBB');
assert.equal(restore(attack,fixed),fixed);
assert.equal(restore({parts:[{part:'Head',layer:'armor',damage:1e8}]},snap),snap);
const split=restore({parts:[{part:'ChestUpper',layer:'armor',damage:2e8},{part:'ChestUpper',layer:'body',damage:1e8}]},{...snap,b:'XBSSSSBB',h:Array(8).fill(0),ha:Array(8).fill(0)});
assert.equal(split.b,'XASSSSBB');assert.equal(split.ha[1],200);assert.equal(split.h[1],300);
console.log('PASS: skeleton, splash, banned, armor break and immutable snapshot');
