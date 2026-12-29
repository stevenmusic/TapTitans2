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
    // fuseKeep：還沒爆時再觸發不重來，照第一次的時間爆（攻擊紀錄 703 刀，打幾個部位都一樣準）
    const keep = (step, affDuration, taps) => sim.simAttack({
      board: {Head:{layer:'armor'}}, deck:[['Fuse',50]], targets:['Head'],
      taps, dur:step*taps, tau:1000, seed:1000, buff:{affDuration}
    }, {...sim.P0, fuseKeep:true}).by.Fuse;
    assert.ok(Math.abs(keep(delay*0.75,0.5,3)-boosted) < 1e-6*one);
    // fuseDurX：苦痛持續時間場，每秒加成只吃到幾成的延長（兩場 39 刀擬合 0.7）
    const partX = sim.simAttack({ board: {Head:{layer:'armor'}}, deck:[['Fuse',50]], targets:['Head'], taps:2, dur:delay*2, tau:1000, seed:1000, buff:{affDuration:0.5} }, {...sim.P0, fuseDurX:0.7}).by.Fuse;
    assert.ok(Math.abs(partX - one * (1 + 0.5*delay*(1+0.7*0.5)) / (1 + 0.5*delay)) < 1e-6*one);
    // fuseEven：沒有重播、打 2 個部位以上才打折；重播（攻擊紀錄）不打折
    const two = (extra, replay) => sim.simAttack({
      board: {Head:{layer:'armor'},ChestUpper:{layer:'armor'}}, deck:[['Fuse',50]], targets:['Head','ChestUpper'],
      taps:4, dur:delay*4, tau:1000, seed:1000, buff:{}, ...(replay ? {replayParts:[{part:'Head',damage:1},{part:'ChestUpper',damage:1}]} : {})
    }, {...sim.P0, ...extra}).by.Fuse;
    assert.ok(Math.abs(two({fuseEven:0.9},false)-0.9*two({},false)) < 1e-6*one);
    assert.equal(two({fuseEven:0.9},true), two({},true));
  } finally { sim.init(original); }
}
console.log('Fuse timer, refresh and expiry checks passed');
