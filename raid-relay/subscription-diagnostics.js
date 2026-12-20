'use strict';

// Emit only fixed labels and numeric HTTP codes. Upstream text can contain credentials.
function subscriptionFailure(body, status) {
  if (!body) return { reason: 'invalid_response' };
  const refused = body.refused?.[0];
  const error = body._error || refused;
  const reason = body.refused?.length ? 'refused' : body._error ? 'api_error'
    : status < 200 || status >= 300 ? 'http_error'
    : body.ok && body.ok.length === 0 ? 'empty_ok' : null;
  if (!reason) return null;

  const result = { reason };
  const code = error?.http_code;
  if (Number.isInteger(code) && code >= 100 && code <= 599) result.apiStatus = code;
  const message = typeof error === 'string' ? error : error?.reason || error?.message;
  if (typeof message === 'string') {
    const hints = [
      [/rate.limit|too many requests/i, 'rate_limit'],
      [/not in (a )?clan|no clan/i, 'no_clan'],
      [/officer|grand master|clan rank/i, 'clan_role'],
      [/permission|forbidden|not authorized/i, 'permission'],
      [/expired/i, 'expired'],
      [/player[ _-]?token/i, 'player_token'],
      [/(app(lication)?|api)[ _-]?token/i, 'app_token'],
      [/already subscribed/i, 'already_subscribed']
    ];
    result.hint = hints.find(([pattern]) => pattern.test(message))?.[1] || 'unknown';
  }
  return result;
}
module.exports = subscriptionFailure;
