'use strict';
const crypto = require('node:crypto');
const express = require('express');
const { Server } = require('socket.io');

function configurations(env) {
  const out = [];
  const databases = new Set(), players = new Set();
  for (const id of ['A', 'B']) {
    const password = env['GUILD_' + id + '_PASSWORD'];
    if (id === 'B' && !password) continue;
    if (id === 'B' && !env.B_WATCHER_APP_TOKEN?.trim()) {
      console.warn('B_WATCHER_APP_TOKEN 尚未設定，僅啟用 A 公會。');
      continue;
    }
    if (!password || password.trim().length < 12 || out.some(g => g.password === password))
      throw Error('Set distinct GUILD_A_PASSWORD and GUILD_B_PASSWORD (12+ characters)');
    const config = id === 'A' ? env : Object.fromEntries(Object.entries(env)
      .filter(([key]) => key.startsWith('B_')).map(([key, value]) => [key.slice(2), value]));
    for (const key of ['WATCHER_APP_TOKEN', 'WATCHER_PLAYER_TOKEN', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN'])
      if (!config[key]?.trim()) throw Error('Missing guild ' + id + ' ' + key);
    const url = new URL(config.TURSO_DATABASE_URL);
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    const player = config.WATCHER_PLAYER_TOKEN.replace(/\s/g, '');
    if (!host || !['libsql:', 'https:'].includes(url.protocol) || databases.has(host) || players.has(player))
      throw Error('Each guild needs a separate Turso host and player');
    databases.add(host);
    players.add(player);
    if (id === 'B') {
      config.RENDER_GIT_COMMIT = env.RENDER_GIT_COMMIT;
      if (config.GITHUB_BACKUP_REPO && config.GITHUB_BACKUP_REPO.toLowerCase() === env.GITHUB_BACKUP_REPO?.toLowerCase())
        throw Error('Use separate private backup repositories');
    }
    out.push({ id, config, password });
  }
  return out;
}

function gateway(guilds) {
  const app = express();
  const server = require('node:http').createServer(app);
  const io = new Server(server, { cors: { origin: '*' }, serveClient: false });
  const sessions = new Map(), attempts = new Map();
  const digest = s => crypto.createHash('sha256').update(s).digest();
  function lookup(token) {
    const session = sessions.get(token);
    return session && session.expires > Date.now() ? session : null;
  }
  function revoke(token) {
    const session = sessions.get(token);
    sessions.delete(token);
    if (session) for (const socket of session.sockets) socket.disconnect(true);
  }
  const timer = setInterval(() => {
    for (const token of sessions.keys()) if (!lookup(token)) revoke(token);
    for (const [ip, bucket] of attempts) if (bucket.until <= Date.now()) attempts.delete(ip);
  }, 30000);
  timer.unref();
  server.on('close', () => clearInterval(timer));
  app.set('trust proxy', 1);
  app.use(require('cors')({ maxAge: 600 }));
  app.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
  app.get('/', (_, res) => res.set('X-Relay-Version', (process.env.RENDER_GIT_COMMIT || 'local').slice(0, 7)).send('TT2 Raid Relay is running.'));
  app.post('/auth/login', express.json({ limit: '2kb' }), (req, res) => {
    let bucket = attempts.get(req.ip);
    if (!bucket || bucket.until <= Date.now()) {
      bucket = { count: 0, until: Date.now() + 60000 };
      attempts.set(req.ip, bucket);
    }
    if (bucket.count >= 10) return res.sendStatus(429);
    const password = req.body?.password;
    const hash = digest(typeof password === 'string' ? password : '');
    const guild = guilds.find(g => crypto.timingSafeEqual(hash, digest(g.password)));
    if (!guild) { bucket.count++; return res.sendStatus(401); }
    const token = crypto.randomBytes(32).toString('hex');
    const expires = Date.now() + 7 * 86400000;
    sessions.set(token, { guild, expires, sockets: new Set(), active: () => !!lookup(token) });
    res.json({ token, guild: guild.id, expires });
  });
  app.use((req, res, next) => {
    const token = /^Bearer ([a-f0-9]{64})$/.exec(req.get('Authorization') || '')?.[1];
    req.guildSession = lookup(token);
    if (!req.guildSession) return res.sendStatus(401);
    req.logout = () => revoke(token);
    next();
  });
  app.get('/auth/session', (req, res) => res.json({ guild: req.guildSession.guild.id, history: req.guildSession.guild.history, expires: req.guildSession.expires }));
  app.post('/auth/logout', (req, res) => { req.logout(); res.sendStatus(204); });
  app.use(require('./traffic'));
  app.use(require('compression')({ threshold: 512, level: 4 }));
  app.use((req, res) => req.guildSession.guild.app(req, res));
  io.use((socket, next) => {
    const session = lookup(socket.handshake.auth?.token);
    if (!session) return next(Error('Unauthorized'));
    socket.data.session = session;
    next();
  });
  io.on('connection', socket => {
    const session = socket.data.session;
    if (!session.active()) return socket.disconnect(true);
    session.sockets.add(socket);
    socket.on('disconnect', () => session.sockets.delete(socket));
    session.guild.connect(socket);
  });
  return server;
}
module.exports = { configurations, gateway };
