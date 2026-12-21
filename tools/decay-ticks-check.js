// node tools/decay-ticks-check.js
const assert = require('node:assert/strict');
const client = require('../raid-sim/raidsim');
const relay = require('../raid-relay/sim/raidsim');
const P = {...client.P0,...require('../raid-sim/calibration.json')};
const deck = ['DecayingAttack','PlagueAttack','CrushingVoid'].map(id=>[id,50]);
const board = {Head:{layer:'body'}, ChestUpper:{layer:'armor'}};
const base = {deck,board,taps:600,dur:30,tau:1000,targets:['Head'],seed:1000};
function decay(hp,max,seed=1000) {
  return client.simAttack({...base,seed,hp:{Head:[0,hp]},hpMax:{Head:[0,max]}},P).by.DecayingAttack;
}
// 滿血起刀，先前敲擊造成的缺血必須增加後續腐敗傷害。
assert.ok(decay(4e9,4e9)>0);
assert.ok(decay(4e9,4e9)>decay(8e9,8e9));
assert.ok(decay(4e9,5e9)>decay(4e9,4e9));
assert.equal(decay(3e9,1e10),decay(2e9,1e10));
assert.ok(decay(3.01e9,1e10)<decay(3e9,1e10));
for (const a of [1,2e5,4e9]) {
  const hp = {Head:[0,4e9],ChestUpper:[a,2e9]};
  const hpMax = {Head:[0,5e9],ChestUpper:[6e9,2e9]};
  const miss = {Head:[1,0.2],ChestUpper:[1-a/6e9,0]};
  for (let seed=1000;seed<1100;seed++) {
    const opt = {...base,seed,hp,targets:['Head','ChestUpper']};
    const r = client.simAttack({...opt,hpMax},P);
    const h = client.simAttack({...opt,miss},P);
    const s = relay.simAttack({...opt,hpMax},P);
    assert.ok(Math.abs(r.total-h.total)<0.001);
    assert.ok(Math.abs(r.total-s.total)<0.001);
    assert.ok(Math.abs(r.by.DecayingAttack-s.by.DecayingAttack)<0.001);
  }
  assert.deepEqual(hp.ChestUpper,[a,2e9]);
  assert.equal(board.ChestUpper.layer,'armor');
}
console.log('Decay scaling, 70% cap, layer change and 300 client/relay/history comparisons passed');
