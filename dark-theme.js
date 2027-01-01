/* 深色模式：逐一讀每個元素實際的顏色，換成深色版（網站很多顏色是寫在程式裡的，CSS 變數蓋不到）。
   淺色底 → 深色底（保留色調）、深色字 → 淺色字（強調色同色系調亮）、本來就有顏色的按鈕／標籤維持原色、圖片不動。
   畫面重畫（推薦、攻擊紀錄更新）時，新出現的元素自動換色；關掉時還原原本的顏色。 */
(function () {
    const on = () => document.documentElement.classList.contains('dark-theme');
    const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c || ''); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    function toHsl({ r, g, b }) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
        if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; } return { h, s, l }; }
    function toRgb({ h, s, l }) { const f = (p, q, t) => { if (t < 0) t += 1; if (t > 1) t -= 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
        if (!s) { const v = Math.round(l * 255); return [v, v, v]; } const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; return [f(p, q, h + 1 / 3), f(p, q, h), f(p, q, h - 1 / 3)].map(x => Math.round(x * 255)); }
    const out = (hsl, a) => { const [r, g, b] = toRgb(hsl); return a < 1 ? `rgba(${r}, ${g}, ${b}, ${a})` : `rgb(${r}, ${g}, ${b})`; };
    // 底色：淺的變深（白→很深、米色→深咖啡）；有顏色的中間亮度（按鈕、標籤）不動；本來就深的不動
    function bg(c) { const x = parse(c); if (!x || x.a < 0.03) return null; const h = toHsl(x);
        if (h.l >= 0.55 && !(h.s > 0.55 && h.l < 0.75)) return out({ h: h.h, s: Math.min(h.s, 0.35) * 0.6, l: 0.11 + (1 - h.l) * 0.45 }, x.a);
        return null; }
    // 文字：深的變淺；強調色（綠、紅、紫）同色系調亮
    function fg(c) { const x = parse(c); if (!x || x.a < 0.03) return null; const h = toHsl(x);
        if (h.l < 0.6) return out({ h: h.h, s: Math.min(h.s, 0.7), l: h.s > 0.3 ? Math.max(0.68, 0.95 - h.l * 0.45) : 0.9 - h.l * 0.35 }, x.a);
        return null; }
    function bd(c) { const x = parse(c); if (!x || x.a < 0.03) return null; const h = toHsl(x);
        if (h.l >= 0.6 && h.s < 0.6) return out({ h: h.h, s: Math.min(h.s, 0.3) * 0.6, l: 0.2 + (1 - h.l) * 0.35 }, x.a);
        return null; }
    const PROPS = [['background-color', bg], ['color', fg], ['border-top-color', bd], ['border-bottom-color', bd], ['border-left-color', bd], ['border-right-color', bd]];
    const saved = new WeakMap(), touched = new Set(); let writing = false;
    function paint(el) {
        if (!el || el.nodeType !== 1 || /^(IMG|VIDEO|CANVAS|SCRIPT|STYLE|SVG|PATH|IMAGE|BR|HTML)$/i.test(el.tagName) || el.closest('svg')) return;
        let cs; try { cs = getComputedStyle(el); } catch (e) { return; }
        const ch = [];
        PROPS.forEach(([p, f]) => { const v = f(cs.getPropertyValue(p)); if (v) ch.push([p, v]); });
        const bi = cs.backgroundImage; if (bi && bi.includes('gradient') && !bi.includes('url(')) { const v = bi.replace(/rgba?\([^)]+\)/g, (m) => bg(m) || m); if (v !== bi) ch.push(['background-image', v]); }
        if (!ch.length) return;
        if (!saved.has(el)) saved.set(el, {});
        const sv = saved.get(el); writing = true;
        ch.forEach(([p, v]) => { if (!(p in sv)) sv[p] = [el.style.getPropertyValue(p), el.style.getPropertyPriority(p)]; el.style.setProperty(p, v, 'important'); });
        writing = false; touched.add(el); justWrote.add(el);
    }
    const justWrote = new WeakSet();
    const queue = new Set(); let timer = null;
    function schedule() { if (timer == null && queue.size) timer = setTimeout(() => { timer = null; flush(); }, 0); }
    function flush() {
        if (timer != null) { clearTimeout(timer); timer = null; }
        if (!on()) { queue.clear(); return; }
        const t0 = performance.now();
        for (const el of queue) {
            queue.delete(el);
            if (el.isConnected) paint(el);
            if (performance.now() - t0 >= 12) break;
        }
        schedule();
    }
    function add(root) { if (!on() || !root || root.nodeType !== 1 || !root.isConnected) return; queue.add(root); root.querySelectorAll('*').forEach(e => queue.add(e)); }
    // 以前 touched 是強引用：每次重畫被移除的卡片都留在記憶體，長時間開網頁會越來越慢。
    function release(root) {
        if (root.nodeType !== 1 || root.isConnected) return;
        const drop = el => { if (!el.isConnected) { touched.delete(el); queue.delete(el); } };
        drop(root); root.querySelectorAll('*').forEach(drop);
    }
    let obs = null;
    function start() {
        document.documentElement.style.setProperty('background-color', '#16120f', 'important');
        if (obs) return;
        add(document.body); schedule();
        obs = new MutationObserver(ms => {
            if (writing) return;
            const changed = new Set();
            ms.forEach(m => {
                if (m.type === 'childList') { m.removedNodes.forEach(release); m.addedNodes.forEach(add); }
                else if (m.target.nodeType === 1) changed.add(m.target);
            });
            for (const el of changed) {
                if (justWrote.has(el)) { justWrote.delete(el); continue; }
                if (el.isConnected) queue.add(el);
            }
            if (queue.size && timer == null) flush();
        });   // 在瀏覽器畫出來之前就換好色，不然重畫的卡片會先閃一下淺色
        obs.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] });
    }
    function stop() {
        if (obs) { obs.disconnect(); obs = null; }
        if (timer != null) { clearTimeout(timer); timer = null; } queue.clear();
        document.documentElement.style.removeProperty('background-color');
        writing = true; touched.forEach(el => { const sv = saved.get(el); if (!sv) return; Object.entries(sv).forEach(([p, [v, pr]]) => { if (v) el.style.setProperty(p, v, pr); else el.style.removeProperty(p); }); saved.delete(el); }); touched.clear(); writing = false;
    }
    window.darkThemeApply = function () { if (on()) start(); else stop(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', window.darkThemeApply); else window.darkThemeApply();
})();
