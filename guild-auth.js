// This origin is fixed. Never forward passwords or sessions to a URL from the query string.
const guildAuth = (() => {
  const origin = 'https://taptitans2.onrender.com';
  const nativeFetch = window.fetch.bind(window);
  const storage = window.localStorage;
  const sessionKey = 'tt2_relay_session_A_v1';
  let token = storage.getItem(sessionKey) || (() => { try { const saved = JSON.parse(storage.getItem('tt2_saved_guild_A')); if (saved?.expires > Date.now() && /^[a-f0-9]{64}$/.test(saved.token)) { storage.setItem(sessionKey, saved.token); return saved.token; } } catch {} return null; })();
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

  const ids = ['A'];
  const slot = id => 'tt2_saved_guild_' + id;
  function saved(id) {
    try {
      const entry = JSON.parse(storage.getItem(slot(id)));
      if (entry?.expires > Date.now() && /^[a-f0-9]{64}$/.test(entry.token)) return entry;
    } catch {}
    return null;
  }
  function remember(entry) {
    const value = JSON.stringify({ token: entry.token, expires: entry.expires });
    if (storage.getItem(slot(entry.guild)) !== value) storage.setItem(slot(entry.guild), value);
  }
  function forget(value) {
    for (const id of ids) if (saved(id)?.token === value) storage.removeItem(slot(id));
  }
  function activate(value) {
    storage.setItem(sessionKey, value);
    root.style.visibility = 'hidden';
    location.hash = 'raid';
    location.reload();
  }
  let recovering = null;
  async function recover() {
    if (recovering) return recovering;
    if (!token || storage.getItem(sessionKey) !== token) return false;
    const id = ids.find(id => { try { return JSON.parse(storage.getItem(slot(id)))?.token === token; } catch { return false; } });
    if (!id) { reset(); return false; }
    const key = 'tt2_recover_at_' + id;
    if (Date.now() - Number(storage.getItem(key) || 0) < 60000) return false;
    storage.setItem(key, String(Date.now()));
    recovering = (async () => {
      try {
        const r = await nativeFetch(origin + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error', body: JSON.stringify({ guild: id }) });
        if (!r.ok) return false;
        const entry = await r.json();
        if (entry.guild !== id || !/^[a-f0-9]{64}$/.test(entry.token) || !(entry.expires > Date.now()) || storage.getItem(sessionKey) !== token) return false;
        remember(entry); activate(entry.token); return true;
      } catch { return false; }
    })();
    try { return await recovering; } finally { recovering = null; }
  }
  function reset() {
    root.style.visibility = 'hidden';
    if (storage.getItem(sessionKey) === token) {
      forget(token);
      storage.removeItem(sessionKey);
    }
    location.reload();
  }
  function sync() {
    if (storage.getItem(sessionKey) !== token) reset();
  }
  window.addEventListener('storage', sync);
  window.addEventListener('pageshow', sync);
  const ready = (async () => {
    if (!token) {
      try {
        const response = await nativeFetch(origin + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error', body: JSON.stringify({ guild: 'A' }) });
        if (!response.ok) return false;
        const entry = await response.json();
        if (entry.guild !== 'A' || !/^[a-f0-9]{64}$/.test(entry.token) || !(entry.expires > Date.now())) return false;
        token = entry.token;
        headers.Authorization = 'Bearer ' + token;
        remember(entry);
        storage.setItem(sessionKey, token);
      } catch { return false; }
    }
    try {
      const response = await nativeFetch(origin + '/auth/session', { headers, redirect: 'error' });
      if (response.status === 401) { await recover(); return false; }
      if (!response.ok) return false;
      const { guild, expires, history } = await response.json();
      if (!ids.includes(guild) || !(expires > Date.now())) return false;
      if (storage.getItem(sessionKey) !== token) return false;
      remember({ guild, expires, token });
      Object.assign(levels, history?.levels || {});
      buffs.push(...(history?.buffs || []));
      prefix = 'tt2_guild_' + guild + ':';
      root.dataset.guild = guild;
      // Browser timers overflow after ~24.8 days.
      function checkExpiry() {
        const left = expires - Date.now();
        if (left <= 0) recover();
        else setTimeout(checkExpiry, Math.min(left, 86400000));
      }
      checkExpiry();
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
    if (r.status === 401 && (await nativeFetch(origin + '/auth/session', { headers })).status === 401) await recover();
    return r;
  };
  async function login(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const status = form.querySelector('output');
    const button = form.querySelector('button[type=submit]');
    button.disabled = true;
    status.textContent = '正在進入公會…';
    try {
      const response = await nativeFetch(origin + '/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
        body: JSON.stringify({ guild: 'A' })
      });
      if (!response.ok) {
        status.textContent = response.status === 429 ? '請稍等一分鐘再試' :
          response.status === 401 ? '此公會尚未啟用' : '目前無法登入，請稍後再試';
        return;
      }
      const session = await response.json();
      if (!/^[a-f0-9]{64}$/.test(session.token)) throw Error();
      if (!ids.includes(session.guild) || !(session.expires > Date.now())) throw Error();
      const old = saved(session.guild);
      remember(session);
      if (old && old.token !== session.token) await revoke(old.token);
      activate(session.token);
    } catch { status.textContent = '連線失敗，請確認網路及瀏覽器儲存權限'; }
    finally { button.disabled = false; form.reset(); }
  }
  async function revoke(value) {
    try {
      const r = await nativeFetch(origin + '/auth/logout', { method: 'POST', redirect: 'error',
        headers: { Authorization: 'Bearer ' + value } });
      return r.ok || r.status === 401;
    } catch { return false; }
  }
  async function logout(value) {
    if (!(await revoke(value))) return alert('無法確認登出，請確認網路後重試。');
    forget(value);
    if (value === token) reset();
    else renderSaved();
  }
  function renderSaved() {
    const list = document.querySelector('#guild-list');
    const quick = document.querySelector('#guild-quick');
    const guest = document.querySelector('#guild-saved');
    for (const el of [list, quick, guest]) el.replaceChildren();
    const add = (parent, label, click) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.onclick = click;
      parent.append(btn);
    };
    const records = ids.map(id => ({ id, ...saved(id) })).filter(r => r.token);
    document.querySelector('#guild-bar strong').textContent = '亞瑟斯';
    for (const entry of records) {
      const current = entry.token === token && active;
      const row = document.createElement('div');
      const label = document.createElement('span');
      label.textContent = '亞瑟斯';
      const until = document.createElement('small');
      until.textContent = new Date(entry.expires).toLocaleDateString('zh-TW') + ' 到期';
      // Expiration is managed automatically; do not display it.
      row.append(label);
      if (false) {
        const select = () => {
          const latest = saved(entry.id);
          if (latest) activate(latest.token);
          else renderSaved();
        };
        add(active ? quick : guest, '進入 亞瑟斯', select);
      }
      add(row, '登出', () => logout(entry.token));
      list.append(row);
    }
    if (records.length > 1) add(list, '登出此裝置所有公會', async () => {
      for (const entry of records) {
        if (entry.token === token) continue;
        if (!(await revoke(entry.token))) return alert('部分登入無法移除，請重試。');
        forget(entry.token);
      }
      await logout(token);
    });
    document.querySelector('#guild-add').style.display = 'none';
    quick.style.display = 'none';
    document.querySelectorAll('#guild-login select, #guild-login label[for="guild-password"]').forEach(el => el.style.display = 'none');
  }
  window.addEventListener('DOMContentLoaded', async () => {
    for (const form of document.querySelectorAll('#guild-login, #guild-add')) {
      form.addEventListener('submit', login);
      form.querySelector('button[type=submit]').disabled = false;
    }
    const dialog = document.querySelector('#guild-dialog');
    document.querySelector('#guild-manage').onclick = () => { renderSaved(); dialog.showModal(); dialog.scrollTop = 0; };
    dialog.onclose = () => { dialog.querySelector('form').reset(); dialog.querySelectorAll('output').forEach(el => el.textContent = ''); dialog.querySelector('details').open = false; };
    if (!(await ready)) {
      root.dataset.guild = 'guest';
      if (token) document.querySelector('#guild-login output').textContent = '無法驗證登入狀態，請重新整理或再次登入。';
    }
    renderSaved();
    window.addEventListener('storage', event => {
      if (ids.some(id => slot(id) === event.key)) renderSaved();
    });
  });
  return { ready, origin, levels, buffs, get active() { return active; }, get prefix() { return prefix; },
    recover, socketAuth: () => ({ token }) };
})();
