'use strict';

// Count response bodies after compression. Never log query strings, tokens or player names.
const routes = new Set([
  '/full-attack-log', '/raid-sessions-summary', '/attacks-since', '/recent-attacks',
  '/current-boss-status', '/clan-data', '/clan-data/history', '/attack-context',
  '/raid-raw-snapshots', '/attack-sim', '/card-levels', '/raid-seed',
  '/deck-list', '/deck-scenarios', '/deck-part-stats', '/kv'
]);
const totals = new Map();
function count(req, res, next) {
  const path = req.path;
  const route = routes.has(path) ? path : path.startsWith('/kv/') ? '/kv' : 'other';
  const key = req.guildSession.guild.id + ' ' + route;
  let bytes = 0;
  for (const method of ['write', 'end']) {
    const original = res[method];
    res[method] = function (chunk, encoding) {
      if (typeof chunk === 'string') bytes += Buffer.byteLength(chunk, typeof encoding === 'string' ? encoding : 'utf8');
      else if (chunk) bytes += chunk.byteLength || 0;
      return original.apply(this, arguments);
    };
  }
  res.once('finish', () => {
    const stat = totals.get(key) || { requests: 0, bytes: 0, unchanged: 0 };
    stat.requests++;
    stat.bytes += bytes;
    if (res.statusCode === 304) stat.unchanged++;
    totals.set(key, stat);
  });
  // Revalidate each read after authentication. A new login never shares a cache entry.
  if (req.method === 'GET' && routes.has(path) && req.query.all !== 'true') {
    res.vary('Authorization');
    res.set('Cache-Control', 'private, no-cache, must-revalidate');
  }
  next();
}

setInterval(() => {
  if (totals.size) console.log('[traffic] 15m HTTP body bytes', JSON.stringify(
    [...totals].sort((a, b) => b[1].bytes - a[1].bytes)));
  totals.clear();
}, 15 * 60 * 1000).unref();

module.exports = count;
