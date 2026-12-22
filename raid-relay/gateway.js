'use strict';
const crypto = require('node:crypto');
const digest = value => crypto.createHash('sha256').update(value).digest();
const memberReads = new Set([
  '/current-boss-status', '/raid-sessions-summary', '/recent-attacks', '/attacks-since',
  '/full-attack-log', '/full-attack-log/summary', '/attack-context', '/attack-sim',
  '/raid-report', '/raid-players', '/clan-members', '/clan-data', '/card-levels',
  '/raid-raw-snapshots', '/raid-seed', '/deck-part-stats', '/deck-list',
  '/cycle-summaries', '/raid-titans', '/push/vapid-public-key', '/subscription-status'
]);
function memberAccess(req) {
  if (req.method === 'POST') return ['/push/subscribe','/push/unsubscribe'].includes(req.path);
  return req.method === 'GET' && (memberReads.has(req.path) ||
    /^\/kv\/(cal_spread_v1|sim_pick_v10_[0-9TZ.:%-]+)$/.test(req.path));
}
const express = require('express');
const { Server } = require('socket.io');

function configurations(env) {
  const out = [];
  const databases = new Set(), players = new Set();
  const backups = new Set();
  for (const id of ['A', 'B', 'C']) {
    const password = env['GUILD_' + id + '_PASSWORD'] || '';
    const prefix = id === 'A' ? '' : id + '_';
    if (prefix && !env[prefix + 'WATCHER_APP_TOKEN']?.trim()) continue;
    const config = !prefix ? env : Object.fromEntries(Object.entries(env)
      .filter(([key]) => key.startsWith(prefix)).map(([key, value]) => [key.slice(prefix.length), value]));
    for (const key of ['WATCHER_APP_TOKEN', 'WATCHER_PLAYER_TOKEN', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN'])
      if (!config[key]?.trim()) throw Error('Missing guild ' + id + ' ' + key);
    const url = new URL(config.TURSO_DATABASE_URL);
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    const player = config.WATCHER_PLAYER_TOKEN.replace(/\s/g, '');
    if (!host || !['libsql:', 'https:'].includes(url.protocol) || databases.has(host) || players.has(player))
      throw Error('Each guild needs a separate Turso host and player');
    databases.add(host);
    players.add(player);
    if (prefix) config.RENDER_GIT_COMMIT = env.RENDER_GIT_COMMIT;
    const repo = config.GITHUB_BACKUP_REPO?.trim().toLowerCase();
    if (repo && backups.has(repo)) throw Error('Use separate private backup repositories');
    if (repo) backups.add(repo);
    out.push({ id, config, password });
  }
  return out;
}

function gateway(guilds) {
  const app = express();
  const server = require('node:http').createServer(app);
  const io = new Server(server, { cors: { origin: '*' }, serveClient: false });
  const attempts = new Map();
  const sessions = require('./sessions').sessionStore(guilds);
  const timer = setInterval(() => {
    sessions.expire();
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
    bucket.count++;
    const guild = guilds.find(g => g.id === req.body?.guild);
    if (!guild) return res.sendStatus(401);
    const admin = req.body.admin === true;
    if (admin) {
      const secret = guild.config?.ADMIN_PASSWORD;
      if (guild.id === 'A' || !secret?.trim()) return res.sendStatus(403);
      if (typeof req.body.password !== 'string' ||
          !crypto.timingSafeEqual(digest(req.body.password), digest(secret))) return res.sendStatus(401);
    }
    sessions.issue(guild, admin).then(result => res.json(result), () => res.sendStatus(503));
  });
  app.use(async (req, res, next) => {
    const token = /^Bearer ([a-f0-9]{64})$/.exec(req.get('Authorization') || '')?.[1];
    try { req.guildSession = await sessions.lookup(token); }
    catch { return res.sendStatus(503); }
    if (!req.guildSession) return res.sendStatus(401);
    req.logout = () => sessions.revoke(token, req.guildSession);
    next();
  });
  app.get('/auth/session', (req, res) => res.json({ admin: req.guildSession.admin, guild: req.guildSession.guild.id, history: req.guildSession.guild.history, expires: req.guildSession.expires }));
  app.post('/auth/logout', (req, res) => { req.logout().then(() => res.sendStatus(204), () => res.sendStatus(503)); });
  app.use(require('./traffic'));
  app.use(require('compression')({ threshold: 512, level: 4 }));
  app.use((req, res) => {
    const { guild, admin } = req.guildSession;
    if (guild.id !== 'A' && !admin && !memberAccess(req)) return res.sendStatus(403);
    guild.app(req, res);
  });
  io.use(async (socket, next) => {
    let session;
    try { session = await sessions.lookup(socket.handshake.auth?.token); }
    catch { return next(Error('Session store unavailable')); }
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
