// node tools/reco-batch-check.js — 批次精算與逐次精算必須使用相同種子，結果逐項相等。
const assert = require('node:assert/strict');
const sim = require('../raid-sim/raidsim');
const params = { ...sim.P0, ...require('../raid-sim/calibration.json') };
const board = Object.fromEntries(sim.LOCS.map((k,i) => [k, { layer: i%2 ? 'body' : 'armor', cursed: i===0 }]));
const decks = [
  ['MoonBeam','MirrorForce','BurstBoost'],
  ['SkullBash','Haymaker','TeamTactics'],
  ['BarbedMorningstar','CelestialStatic','ImpactAttack'],
  ['LimbBurst','Fragmentize','RazorWind'],
  ['Shadow','Disease','BattleDrums'],
  ['PlagueAttack','SandsOfTime','CrushingVoid'],
  ['FlakShot','AstralEcho','Weaken']
];
for (const [i,cards] of decks.entries()) {
  for (const withHp of [false,true]) {
    const opt = { deck:cards.map(c=>[c,50]), board, targets:sim.LOCS.slice(0,7),
      hp:withHp ? {Head:[1500,3500]} : undefined, taps:600, dur:30, tau:1000, trackPart:true,
      buff:{burstChance:0.1,affDuration:0.5}, mirror:0.35 };
    const batch = {};
    for (let seed=1000; seed<1100; seed++) {
      opt.seed = seed;
      const got = batch.run ? batch.run(seed) : sim.simAttack(opt,params,batch);
      assert.deepEqual(got,sim.simAttack(opt,params),cards.join('+')+' seed '+seed);
      assert.equal(!!batch.run,!withHp && i<4);
    }
  }
}
console.log('1,400 batch comparisons passed');
