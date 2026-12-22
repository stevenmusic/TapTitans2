'use strict';
const crypto = require('node:crypto');
const lifetime = 90 * 86400000;
const fingerprint = token => crypto.createHash('sha256').update(token).digest('hex');

// One Render instance. Load only digests at startup so normal HTTP and socket
// traffic does not add a database read per request.
function sessionStore(guilds) {
  const sessions = new Map();
  function remember(key, guild, expires, admin = false) {
    const session = { guild, expires, admin, sockets: new Set(),
      active: () => sessions.get(key) === session && expires > Date.now() };
    sessions.set(key, session);
  }
  async function load(guild) {
    const { db, config } = guild;
    if (!db) return; // in-memory test gateway
    // Bind stored sessions to this guild and database credential, independent of passwords.
    guild.binding = crypto.createHmac('sha256', config?.TURSO_AUTH_TOKEN || 'local-test')
      .update(JSON.stringify([guild.id, 'passwordless-v1'])).digest('hex');
    // Separate bindings keep member sessions valid when an admin password rotates.
    guild.adminBinding = guild.config?.ADMIN_PASSWORD
      ? crypto.createHmac('sha256', guild.config.ADMIN_PASSWORD).update('admin:' + guild.binding).digest('hex')
      : null;
    const result = await db.batch([
      'CREATE TABLE IF NOT EXISTS web_sessions (digest TEXT PRIMARY KEY, binding TEXT NOT NULL, expires INTEGER NOT NULL)',
      { sql: 'DELETE FROM web_sessions WHERE expires <= ? OR binding NOT IN (?, ?)', args: [Date.now(), guild.binding, guild.adminBinding || guild.binding] },
      'SELECT digest, expires, binding FROM web_sessions'
    ], 'write');
    for (const row of result[2].rows) remember(row.digest, guild, Number(row.expires), row.binding === guild.adminBinding);
  }
  function ready(guild) {
    if (!guild.loadingSessions) guild.loadingSessions = load(guild).catch(() => {
      guild.loadingSessions = null;
      console.error('登入紀錄暫時無法載入', guild.id);
      return false;
    });
    return guild.loadingSessions;
  }
  guilds.forEach(ready);
  async function issue(guild, admin = false) {
    if (await ready(guild) === false) throw Error('Session store unavailable');
    const token = crypto.randomBytes(32).toString('hex');
    const key = fingerprint(token), expires = Date.now() + lifetime;
    if (guild.db) await guild.db.execute({
      sql: 'INSERT INTO web_sessions (digest, binding, expires) VALUES (?, ?, ?)',
      args: [key, admin ? guild.adminBinding : guild.binding, expires]
    });
    remember(key, guild, expires, admin);
    return { token, guild: guild.id, expires, admin };
  }
  async function lookup(token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
    const key = fingerprint(token);
    if (!sessions.has(key)) {
      const results = await Promise.all(guilds.map(ready));
      if (!sessions.has(key) && results.includes(false)) throw Error('Session store unavailable');
    }
    const session = sessions.get(key);
    return session?.active() ? session : null;
  }
  function disconnect(key, session) {
    sessions.delete(key);
    for (const socket of session.sockets) socket.disconnect(true);
  }
  async function revoke(token, session) {
    const key = fingerprint(token);
    if (session.guild.db) await session.guild.db.execute({
      sql: 'DELETE FROM web_sessions WHERE digest = ?', args: [key]
    });
    disconnect(key, session);
  }
  function expire() {
    for (const [key, session] of sessions) if (!session.active()) disconnect(key, session);
  }
  return { issue, lookup, revoke, expire };
}
module.exports = { sessionStore, lifetime };
