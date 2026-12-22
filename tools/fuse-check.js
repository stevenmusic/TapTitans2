// node tools/fuse-check.js
const assert = require('node:assert/strict');
const client = require('../raid-sim/raidsim');
const relay = require('../raid-relay/sim/raidsim');
for (const sim of [client, relay]) {
  const original = sim.SK;
  // 強制每下觸發，第二下剛好碰到引信終點。
  sim.init({...original, Fuse: {...original.Fuse, ch: 1}});
  try {
    const run = (step, affDuration, taps = 2) => sim.simAttack({
      board: {Head:{layer:'armor'}}, deck:[['Fuse',50]], targets:['Head'],
      taps, dur:step*taps, tau:1000, seed:1000, buff:{affDuration}
    }).by.Fuse;
    const delay = original.Fuse.dur;
    const one = run(delay,0);
    assert.ok(one > 0);
    // 苦痛持續時間不延長引信，只加大引爆時的每秒傷害加成（0.5／秒）
    const boosted = one * (1 + 0.5*delay*1.5) / (1 + 0.5*delay);
    assert.ok(Math.abs(run(delay,0.5)-boosted) < 1e-6*one);
    assert.ok(Math.abs(run(delay,0.5,3)-2*boosted) < 1e-6*one);
    assert.equal(run(delay*0.75,0.5,3),0); // 提前刷新，尚未到期
  } finally { sim.init(original); }
}
console.log('Fuse timer, refresh and expiry checks passed');
