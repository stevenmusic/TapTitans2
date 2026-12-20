const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createClient } = require('@libsql/client');
const { sessionStore, lifetime } = require('./sessions');

test('session persists for 90 days across relay restarts, but not logout, expiry or password changes', async t => {
  const db = createClient({url: ':memory:'});
  t.after(() => db.close());
  const boot = (password = 'test-password') => {
    const guild = { id: 'A', password, db, config: {} };
    return { store: sessionStore([guild]), guild };
  };
  const { store, guild } = boot();
  const s = await store.issue(guild);
  assert.equal(lifetime, 90*86400000);
  assert.ok(s.expires > Date.now()+lifetime-5000);
  const rows = await db.execute('SELECT * FROM web_sessions');
  assert(!JSON.stringify(rows.rows).includes(s.token));
  const restarted = boot().store;
  const restored = await restarted.lookup(s.token);
  assert.equal(restored.guild.id, 'A');
  await restarted.revoke(s.token, restored);
  assert.equal(await boot().store.lookup(s.token), null);
  const s2 = await store.issue(guild);
  await db.execute('UPDATE web_sessions SET expires=1');
  assert.equal(await boot().store.lookup(s2.token), null);
  const s3 = await store.issue(guild);
  assert.equal(await boot('new-password').store.lookup(s3.token), null);
  assert.equal(await boot().store.lookup(s3.token), null);
});
