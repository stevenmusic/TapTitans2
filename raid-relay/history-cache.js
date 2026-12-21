'use strict';
const { Readable, pipeline } = require('node:stream');

// Only internal SQL constants. Keyset paging bounds libSQL response size at startup.
async function loadPages(db, select, consume, size = 1000) {
  let cursor = 0;
  for (;;) {
    const { rows } = await db.execute({
      sql: select + ' WHERE rowid > ? ORDER BY rowid LIMIT ?', args: [cursor, size]
    });
    for (const row of rows) consume(row);
    if (rows.length < size) return;
    cursor = rows[rows.length - 1].cursor_id;
  }
}

// Keep nested objects serialized between requests. Only insert JSON.stringify output.
class JsonHistory {
  constructor() { this.rows = new Map(); }
  get size() { return this.rows.size; }
  get(key) {
    const entry = this.rows.get(key);
    return entry && JSON.parse(entry.text);
  }
  set(key, ts, value) {
    this.rows.set(key, { ts, text: JSON.stringify(value) });
  }
  *chunks(field, since, status) {
    let chunk = '{"' + field + '":{', count = 0;
    for (const [key, entry] of this.rows) {
      if (entry.ts < since) continue;
      chunk += (count++ ? ',' : '') + JSON.stringify(key) + ':' + entry.text;
      if (chunk.length >= 32768) { yield chunk; chunk = ''; }
    }
    yield chunk + '},' + (status ? '"status":' + JSON.stringify(status) : '"count":' + count) + '}';
  }
  send(res, field, since, status) {
    res.type('application/json');
    pipeline(Readable.from(this.chunks(field, since, status)), res, err => {
      if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('[history]', err.message);
    });
  }
}
module.exports = { loadPages, JsonHistory };
