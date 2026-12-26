// TT2 Toolkit Service Worker
// 負責接收伺服器主動推播的通知（換王／凱旋行軍／瘋狂無效），
// 就算網頁沒開著，手機系統也能跳出通知

self.addEventListener('install', (event) => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
    let data = {};
    try {
        data = event.data ? event.data.json() : {};
    } catch (e) {
        data = { title: 'TT2 突襲通知', body: event.data ? event.data.text() : '' };
    }

    const title = data.title || 'TT2 突襲通知';
    const options = {
        body: data.body || '',
        icon: data.icon || 'icon-192.png',
        badge: data.badge || 'icon-192.png',
        tag: data.tag || 'tt2-raid',
        renotify: true,
        data: { url: data.url || '/' }
    };

    event.waitUntil(self.registration.showNotification(title, options));
});

// 點擊通知時，嘗試切到已開啟的分頁，沒有的話才開新分頁
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const targetUrl = (event.notification.data && event.notification.data.url) || '/';
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            for (const client of clientList) {
                if ('focus' in client) return client.focus();
            }
            if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
        })
    );
});

// 打開網頁：先跟伺服器確認最新版再顯示（沒改版只回「沒變」，很快），不要先出現手機裡的舊版、過一下又跳成新版。
// 4 秒沒回應或離線才用手機裡留的那一份
const PAGE_CACHE = 'tt2-page-v1' + new URL(self.registration.scope).pathname;
self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.mode !== 'navigate' || req.method !== 'GET') return;
    event.respondWith((async () => {
        const key = req.url.split(/[?#]/)[0]; let saved;
        const fresh = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(r => {
            if (!r.ok || r.redirected) return null;
            const copy = r.clone(); saved = caches.open(PAGE_CACHE).then(c => c.put(key, copy)).catch(() => {});
            return r;
        }).catch(() => null);
        event.waitUntil(fresh.then(() => saved));   // 就算先給了舊的，也等新的存好
        const first = await Promise.race([fresh, new Promise(z => setTimeout(() => z(null), 4000))]);
        if (first) return first;
        try { const old = await (await caches.open(PAGE_CACHE)).match(key); if (old) return old; } catch (e) {}
        return (await fresh) || fetch(req);
    })());
});

// 圖片快取：卡片、王、法術、深淵技能圖片存在手機上，第二次打開直接用（不用再下載）；
// 背景同時跟伺服器確認有沒有更新，有的話下次就用新的（先用舊的、背景更新）
const IMG_CACHE = 'tt2-img-v1';
const imgChecked = new Set();
self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== self.location.origin || !url.pathname.includes('/images/')) return;
    event.respondWith(caches.open(IMG_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        // 同一張圖每次開網頁只在背景檢查一次更新，不要每次顯示都重新下載（會拖慢圖片出現）
        if (cached && imgChecked.has(url.pathname)) return cached;
        imgChecked.add(url.pathname);
        const network = fetch(req).then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
        }).catch(() => cached);
        if (cached) { event.waitUntil(network); return cached; }
        return network;
    }));
});
