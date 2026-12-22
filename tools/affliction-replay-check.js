// node tools/affliction-replay-check.js
const assert = require('node:assert/strict');
const sim = require('../raid-sim/raidsim');
const relay = require('../raid-relay/sim/raidsim');
const {simFresh} = require('../raid-relay/simexp');
const targets = ['Head','LegUpperLeft','LegUpperRight'];
const opt = {
  board:Object.fromEntries(targets.map(l => [l,{layer:'body'}])),
  targets,taps:600,dur:30,seed:.999,tau:1000,buff:{affDuration:.5},
  miss:{Head:.2,LegUpperLeft:.8,LegUpperRight:.9},
  replayParts:targets.map((part,i)=>({part,damage:[30,23,47][i]}))
};
for (const name of ['Shadow','DecayingAttack']) {
  const a = {...opt,deck:[[name,50],['Weaken',50],['TriangleSupport',50]]};
  const run = options => sim.simMean(options,100,sim.P0);
  const result = run(a);
  assert.deepEqual(result,relay.simMean(a,100,relay.P0));
  assert.deepEqual(result,run({...a,replayParts:a.replayParts.map(p=>({...p,damage:p.damage*100}))}));
  const log={cards:a.deck.map(([name])=>({name})),parts:a.replayParts};
  assert.equal(simFresh({v:19,tg:targets},log),false);
  assert.equal(simFresh({v:20,tg:targets},log),true);
  assert.equal(simFresh({v:19,tg:targets},{...log,cards:[{name:'Haymaker'}]}),true);
}
console.log('Replay scaling, cache version and relay parity passed');
