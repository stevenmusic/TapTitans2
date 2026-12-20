// This origin is fixed. Never forward passwords or sessions to a URL from the query string.
const guildAuth = (() => {
  const origin = 'https://taptitans2.onrender.com';
  const nativeFetch = window.fetch.bind(window);
  const storage = window.localStorage;
  const sessionKey = 'tt2_relay_session_v1';
  const token = storage.getItem(sessionKey);
  const levels = {}, buffs = [];
  const root = document.documentElement;
  let prefix = 'guest:', active = false;
  const headers = { Authorization: 'Bearer ' + token };
  const shared = new Set(['tt2_theme', 'tt2_lang', 'tt2_card_config', 'tt2_raid_crystal_config']);
  for (const key of ['tt2_raid_app_token', 'tt2_raid_player_token', 'tt2_raid_guild_profiles'])
    storage.removeItem(key);

  // Do not read legacy unscoped raid records, including when signed out.
  for (const name of ['localStorage', 'sessionStorage']) {
    const real = window[name];
    const key = k => shared.has(k) ? k : prefix + k;
    const keys = () => Array.from({ length: real.length }, (_, i) => real.key(i))
      .filter(k => k?.startsWith(prefix)).map(k => k.slice(prefix.length));
    const scoped = {
      getItem: k => real.getItem(key(k)),
      setItem: (k, v) => real.setItem(key(k), v),
      removeItem: k => real.removeItem(key(k)),
      clear: () => keys().forEach(k => real.removeItem(prefix + k)),
      key: i => keys()[i] ?? null,
      get length() { return keys().length; }
    };
    Object.defineProperty(window, name, { configurable: true, value: scoped });
  }

  function reset() {
    root.style.visibility = 'hidden';
    if (storage.getItem(sessionKey) === token) storage.removeItem(sessionKey);
    location.reload();
  }
  function sync() {
    if (storage.getItem(sessionKey) !== token) reset();
  }
  window.addEventListener('storage', sync);
  window.addEventListener('pageshow', sync);
  const ready = (async () => {
    if (!token) return false;
    try {
      const response = await nativeFetch(origin + '/auth/session', { headers, redirect: 'error' });
      if (response.status === 401) { reset(); return false; }
      if (!response.ok) return false;
      const { guild, expires, history } = await response.json();
      if (!['A', 'B'].includes(guild) || !(expires > Date.now())) return false;
      Object.assign(levels, history?.levels || {});
      buffs.push(...(history?.buffs || []));
      prefix = 'tt2_guild_' + guild + ':';
      root.dataset.guild = guild;
      setTimeout(reset, expires - Date.now());
      active = true;
      return true;
    } catch { return false; }
  })();

  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.origin !== origin) return nativeFetch(input, init);
    if (!(await ready)) return new Response(null, { status: 401 });
    const h = new Headers(init?.headers || input.headers);
    h.set('Authorization', headers.Authorization);
    const r = await nativeFetch(input, { ...init, headers: h, redirect: 'error', cache: init?.cache || 'default' });
    if (r.status === 401 && !(await nativeFetch(origin + '/auth/session', { headers })).ok) reset();
    return r;
  };
  async function login(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const status = form.querySelector('output');
    const button = form.querySelector('button');
    button.disabled = true;
    status.textContent = '正在驗證…';
    try {
      const response = await nativeFetch(origin + '/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
        body: JSON.stringify({ password: form.elements.password.value })
      });
      if (!response.ok) {
        status.textContent = response.status === 429 ? '請稍等一分鐘再試' :
          response.status === 401 ? '密碼錯誤，請再試一次' : '目前無法登入，請稍後再試';
        return;
      }
      const session = await response.json();
      if (!/^[a-f0-9]{64}$/.test(session.token)) throw Error();
      storage.setItem(sessionKey, session.token);
      location.hash = 'raid';
      location.reload();
    } catch { status.textContent = '連線失敗，請確認網路及瀏覽器儲存權限'; }
    finally { button.disabled = false; form.reset(); }
  }
  async function logout() {
    try {
      const r = await nativeFetch(origin + '/auth/logout', { method: 'POST', headers });
      if (!r.ok && r.status !== 401) throw Error();
    } catch { alert('伺服器未確認登出，請確認網路後重試。'); return; }
    reset();
  }
  window.addEventListener('DOMContentLoaded', async () => {
    document.querySelector('#guild-login').addEventListener('submit', login);
    document.querySelector('#guild-login button').disabled = false;
    document.querySelector('#guild-logout').addEventListener('click', logout);
    if (!(await ready)) {
      root.dataset.guild = 'guest';
      if (token) document.querySelector('#guild-login output').textContent = '無法驗證登入狀態，請重新整理或再次登入。';
    }
  });
  return { ready, origin, levels, buffs, get active() { return active; }, get prefix() { return prefix; },
    socketAuth: () => ({ token }) };
})();
