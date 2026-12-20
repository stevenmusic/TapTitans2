const test = require('node:test');
const assert = require('node:assert/strict');
const failure = require('./subscription-diagnostics');

test('HTTP 200 failures are distinct without returning upstream text', () => {
  assert.deepEqual(failure({ refused: [{ reason: 'invalid player token: SECRET' }], ok: [] }, 200),
    { reason: 'refused', hint: 'player_token' });
  assert.deepEqual(failure({ _error: { http_code: 403, message: 'officer required SECRET' } }, 200),
    { reason: 'api_error', apiStatus: 403, hint: 'clan_role' });
  assert.deepEqual(failure({ refused: ['SECRET'] }, 200), { reason: 'refused', hint: 'unknown' });
  assert.deepEqual(failure({ ok: [] }, 200), { reason: 'empty_ok' });
  assert.deepEqual(failure(null, 200), { reason: 'invalid_response' });
  assert.deepEqual(failure({}, 503), { reason: 'http_error' });
  assert.equal(failure({ ok: [{}], refused: [] }, 200), null);
});
