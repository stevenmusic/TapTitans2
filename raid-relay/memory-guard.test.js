'use strict';
const test = require('node:test'), assert = require('node:assert'), { limitMemory, FLAGS } = require('./memory-guard');
const { spawnSync } = require('node:child_process'), path = require('node:path');
const fake = (o = {}) => { const calls = []; return { calls, p: { env: {}, execArgv: [], execPath: 'node', argv: ['node', 'server.js', 'x'], execve: (...a) => calls.push(a), ...o } }; };
test('帶上記憶體上限、保留原本的參數和環境變數', () => {
  const { calls, p } = fake({ env: { PORT: '1' }, execArgv: ['--trace-warnings'] }); limitMemory(p);
  assert.deepEqual(calls[0][1], ['node', ...FLAGS, '--trace-warnings', 'server.js', 'x']); assert.equal(calls[0][2].PORT, '1'); assert.equal(calls[0][2].TT2_MEMORY_GUARD, '1');
});
test('換過、或自己指定過上限，不再換（不會無限重開）', () => {
  for (const o of [{ env: { TT2_MEMORY_GUARD: '1' } }, { env: { NODE_OPTIONS: '--max-old-space-size=400' } }, { execArgv: ['--max_old_space_size=400'] }]) { const { calls, p } = fake(o); limitMemory(p); assert.equal(calls.length, 0); }
});
test('換不了就照原本的跑，不會讓伺服器起不來', () => {
  limitMemory(fake({ execve: undefined }).p); limitMemory(fake({ execve() { throw Error('no'); } }).p);
});
test('真的換一次：上限生效、輸出和結束碼正常', { skip: typeof process.execve !== 'function' }, () => {
  const env = { ...process.env }; delete env.TT2_MEMORY_GUARD; delete env.NODE_OPTIONS;
  const r = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(__dirname, 'memory-guard.js'))}).limitMemory(Object.assign(Object.create(process),{execArgv:[],argv:[process.execPath,'-e','console.log(process.execArgv.join(),require("v8").getHeapStatistics().heap_size_limit/1048576|0);process.exit(3)'],execve:process.execve.bind(process),execPath:process.execPath,env:process.env}))`], { env, encoding: 'utf8' });
  assert.equal(r.status, 3, r.stderr); const mb = Number(r.stdout.trim().split(' ')[1]); assert.ok(mb >= 320 && mb < 360, r.stdout);
});
