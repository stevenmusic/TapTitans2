const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { io } = require('socket.io-client');
const { gateway, configurations } = require('./gateway');

test('rejects shared credentials or storage', () => {
  const env = { GUILD_A_PASSWORD: 'test-password-A', GUILD_B_PASSWORD: 'test-password-B' };
  for (const prefix of ['', 'B_']) {
    env[prefix+'TURSO_DATABASE_URL'] = 'libsql://example.turso.io';
    env[prefix+'TURSO_AUTH_TOKEN'] = 'test';
    env[prefix+'WATCHER_APP_TOKEN'] = 'app';
    env[prefix+'WATCHER_PLAYER_TOKEN'] = 'player';
  }
  assert.throws(() => configurations(env));
  env.B_WATCHER_PLAYER_TOKEN = 'player2';
  assert.throws(() => configurations(env));
  env.B_TURSO_DATABASE_URL = 'libsql://example2.turso.io';
  assert.equal(configurations(env).length, 2);
  const abc = { ...env, C_WATCHER_APP_TOKEN: 'app3', C_WATCHER_PLAYER_TOKEN: 'player3',
    C_TURSO_DATABASE_URL: 'libsql://example3.turso.io', C_TURSO_AUTH_TOKEN: 'test3' };
  assert.deepEqual(configurations(abc).map(g => g.config.WATCHER_PLAYER_TOKEN), ['player','player2','player3']);
  assert.throws(() => configurations({...abc, C_TURSO_DATABASE_URL: env.B_TURSO_DATABASE_URL}));
  assert.throws(() => configurations({...abc, C_WATCHER_PLAYER_TOKEN: 'player2'}));
  assert.throws(() => configurations({...abc, C_GITHUB_BACKUP_REPO:'org/data', B_GITHUB_BACKUP_REPO:'Org/Data'}));
  const pending = configurations({ ...env, B_WATCHER_APP_TOKEN: '  ' });
  assert.deepEqual(pending.map(g => g.id), ['A']);
  assert.equal(pending[0].config.WATCHER_PLAYER_TOKEN, 'player');
  delete env.GUILD_A_PASSWORD;
  delete env.GUILD_B_PASSWORD;
  assert.equal(configurations(env).length, 2);
});

test('guild selection is server-side for HTTP and sockets', { timeout: 8000 }, async t => {
  const guilds = ['A','B','C'].map(id => ({
    id, password: 'test-password-' + id,
    app: (req, res) => res.send(id),
    connect: socket => socket.emit('guild', id)
  }));
  const server = gateway(guilds).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  const sockets = [];
  t.after(() => { sockets.forEach(s => s.close()); server.close(); });
  function socket(token) {
    const s = io(url, { transports: ['websocket'], auth: { token, guild:'A' }, reconnection:false });
    sockets.push(s);
    return s;
  }
  const login = guild => fetch(url + '/auth/login', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ guild })
  });
  assert.equal((await login('wrong')).status, 401);
  assert.equal((await fetch(url+'/full-attack-log')).status, 401);
  assert.equal((await fetch(url+'/kv/demo',{method:'POST'})).status, 401);
  await once(socket('invalid'), 'connect_error');
  for (const { id } of guilds) {
    const { token } = await (await login(id)).json();
    const headers = { Authorization:'Bearer '+token };
    assert.equal(await (await fetch(url+'/current-boss-status?guild=A',{ headers })).text(), id);
    const s = socket(token);
    assert.deepEqual(await once(s,'guild'),[id]);
    const disconnected = once(s,'disconnect');
    assert.equal((await fetch(url+'/auth/logout',{headers,method:'POST'})).status,204);
    await disconnected;
    assert.equal((await fetch(url+'/auth/session',{headers})).status,401);
  }
  for (let i=0;i<9;i++) await login('bad');
  assert.equal((await login('bad')).status,429);
});

test('private JSON is compressed and revalidated only after authentication', async t => {
  const payload = { data: 'sample '.repeat(1000) };
  const server = gateway([{ id: 'A', password: 'test-password-A',
    app: (req, res) => res.json(payload) }]).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  const { token } = await (await fetch(url + '/auth/login', { method: 'POST',
    headers: {'Content-Type':'application/json'}, body: JSON.stringify({ guild:'A' }) })).json();
  const headers = { Authorization: 'Bearer ' + token, 'Accept-Encoding': 'gzip' };
  const r = await fetch(url + '/clan-data', { headers });
  assert.equal(r.headers.get('content-encoding'), 'gzip');
  assert.match(r.headers.get('vary'), /Authorization/i);
  assert.match(r.headers.get('cache-control'), /private, no-cache, must-revalidate/);
  assert.deepEqual(await r.json(), payload);
  headers['If-None-Match'] = r.headers.get('etag');
  headers['Cache-Control'] = 'max-age=0'; // Model browser revalidation, not a forced reload.
  const read = () => fetch(url + '/clan-data', { headers, cache: 'default' });
  assert.equal((await read()).status, 304);
  payload.data = 'updated';
  assert.deepEqual(await (await read()).json(), payload);
  await fetch(url+'/auth/logout', { method:'POST', headers });
  assert.equal((await read()).status, 401);
});

test('B and C members get raid and recommendation reads, admin sessions are guild specific', async t => {
  const guilds = ['A','B','C'].map(id => ({
    id, config:{ADMIN_PASSWORD:id+'-test-only'}, app:(_req,res)=>res.send(id)
  }));
  const server = gateway(guilds).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port;
  const login = data => fetch(url+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const get = (session,path,method='GET') => fetch(url+path,{method,headers:{Authorization:'Bearer '+session.token}});
  for (const guild of ['B','C']) {
    const member=await (await login({guild})).json();
    assert.equal(member.admin,false);
    for (const p of ['/attack-sim','/deck-list','/clan-data','/full-attack-log','/deck-part-stats','/raid-report'])
      assert.equal((await get(member,p)).status,200);
    for (const p of ['/watcher-debug','/card-level-history','/kv','/clan-data/history','/deck-scenarios/backups'])
      assert.equal((await get(member,p)).status,403);
    assert.equal((await get(member,'/full-attack-log/import','POST')).status,403);
    assert.equal((await login({guild,admin:true,password:(guild==='C'?'B':'C')+'-test-only'})).status,401);
    const admin=await (await login({guild,admin:true,password:guild+'-test-only'})).json();
    assert.equal((await (await get(admin,'/auth/session')).json()).admin,true);
    assert.equal(await (await get(admin,'/watcher-debug?guild=A')).text(),guild);
    assert.equal((await get(admin,'/auth/logout','POST')).status,204);
    assert.equal((await get(admin,'/watcher-debug')).status,401);
  }
  delete guilds[1].config.ADMIN_PASSWORD;
  assert.equal((await login({guild:'B',admin:true,password:''})).status,403);
  assert.equal((await get(await (await login({guild:'A'})).json(),'/watcher-debug')).status,200);
});
