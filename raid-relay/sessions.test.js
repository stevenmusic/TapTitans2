const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createClient } = require('@libsql/client');
const { sessionStore, lifetime } = require('./sessions');

test('session persists for 90 days across relay restarts, but not logout, expiry or database credential changes', async t => {
  const db = createClient({url: ':memory:'});
  t.after(() => db.close());
  const boot = (credential = 'test-credential') => {
    const guild = { id: 'A', db, config: {TURSO_AUTH_TOKEN:credential} };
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
  assert.equal(await boot('new-credential').store.lookup(s3.token), null);
  assert.equal(await boot().store.lookup(s3.token), null);
});

test('admin expiry and password rotation do not promote or revoke member sessions', async t => {
  const db = createClient({url: ':memory:'});
  t.after(()=>db.close());
  const boot = secret => {
    const guild = {id:'C',db,config:{ADMIN_PASSWORD:secret}};
    return {store:sessionStore([guild]),guild};
  };
  const {store,guild}=boot('old-test');
  const member=await store.issue(guild);
  const admin=await store.issue(guild,true);
  const restored=boot('old-test').store;
  assert.equal((await restored.lookup(admin.token)).admin,true);
  assert.equal((await restored.lookup(member.token)).admin,false);
  const rotated=boot('new-test').store;
  assert.equal(await rotated.lookup(admin.token),null);
  assert.equal((await rotated.lookup(member.token)).admin,false);
});
