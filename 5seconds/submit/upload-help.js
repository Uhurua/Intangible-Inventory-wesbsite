// Two helpers for the song upload pages.
// 1. OpenInBrowser: links tapped inside Instagram, Threads, Facebook, TikTok and similar apps open in that app's own
//    browser, where song uploads have been failing. The page shows one button that opens it in Safari or Chrome.
//    A page can't leave the app by itself: the person has to tap, and the app can still refuse, so the menu
//    instructions and a Copy link button are always there too.
// 2. HeldFile: reads a chosen file as soon as it is picked and keeps that copy for the upload. Some app browsers stop
//    letting the page read the file by the time a long form is finished.
const OpenInBrowser = (function () {
  const APPS = [[/Barcelona/i, 'Threads'], [/Instagram/i, 'Instagram'], [/FBAN|FBAV|FB_IAB/i, 'Facebook'],
    [/musical_ly|BytedanceWebview|TikTok/i, 'TikTok'], [/Snapchat/i, 'Snapchat'], [/Twitter/i, 'X'],
    [/LinkedInApp/i, 'LinkedIn'], [/Pinterest/i, 'Pinterest'], [/\bLine\//i, 'LINE']];
  function detect(ua) {
    ua = ua || navigator.userAgent || '';
    if (window.Capacitor) return null;                       // our own phone app
    const hit = APPS.find((a) => a[0].test(ua));
    const android = /Android/i.test(ua), ios = /iPhone|iPad|iPod/i.test(ua);
    if (!android && !ios) return null;
    if (!hit && !(android && /; wv\)/.test(ua))) return null;
    return { app: hit ? hit[1] : 'this app', android: android, browser: android ? 'Chrome' : 'Safari' };
  }
  function outLink(url, env) {
    if (!env.android) return url.replace(/^https:/, 'x-safari-https:');
    return 'intent://' + url.replace(/^https?:\/\//, '') + '#Intent;scheme=https;action=android.intent.action.VIEW;package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent(url) + ';end';
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* older app browsers */ }
    const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.appendChild(t); t.select(); t.setSelectionRange(0, text.length);
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    t.remove(); return ok;
  }
  // o: { before: element the panel goes in front of, url: () => address to open, gate: hide the forms until the
  //      person chooses to stay, btn / ghost: button classes }. Returns null in a normal browser.
  function mount(o) {
    const env = detect(); if (!env || !o.before) return null;
    const own = env.app === 'this app', el = document.createElement('section');
    el.className = 'oib'; el.id = 'openInBrowser'; el.setAttribute('aria-labelledby', 'oibTitle');
    el.innerHTML = '<h2 id="oibTitle" tabindex="-1"></h2><p data-why></p>' +
      '<div class="oib-row"><a data-open></a><button type="button" data-copy>Copy link</button></div>' +
      '<p class="oib-help" data-help role="status"></p><p class="oib-url" data-url hidden></p>' +
      '<button type="button" class="oib-stay" data-stay>Continue here instead</button>';
    const q = (s) => el.querySelector(s);
    q('#oibTitle').textContent = 'Open this page in ' + env.browser + ' to send your song';
    q('[data-why]').textContent = (own ? 'This app\u2019s' : env.app + '\u2019s') + ' built-in browser may not upload songs. Switch now and do everything in one go.';
    const menu = 'tap the \u2022\u2022\u2022 menu and choose \u201COpen in ' + (env.android ? 'Chrome' : 'external browser') + '\u201D' + (env.android ? ' or \u201COpen in external browser\u201D.' : ' or \u201COpen in Safari\u201D.');
    q('[data-help]').textContent = 'Button not working? ' + menu[0].toUpperCase() + menu.slice(1);
    const a = q('[data-open]'); a.className = o.btn || ''; a.textContent = 'Open in ' + env.browser;
    q('[data-copy]').className = o.ghost || '';
    const refresh = () => { a.href = outLink(o.url(), env); };
    refresh(); a.addEventListener('pointerdown', refresh);
    a.addEventListener('click', () => { refresh(); setTimeout(() => {
      if (document.visibilityState === 'visible') q('[data-help]').textContent = 'Still here? ' + (own ? 'This app' : env.app) + ' blocked the button. ' + menu[0].toUpperCase() + menu.slice(1);
    }, 2000); });
    q('[data-copy]').addEventListener('click', async () => {
      const u = o.url();
      if (await copy(u)) q('[data-help]').textContent = 'Link copied. Open ' + env.browser + ' and paste it in the address bar.';
      else { q('[data-url]').textContent = u; q('[data-url]').hidden = false; q('[data-help]').textContent = 'Press and hold this link to copy it, then paste it in ' + env.browser + ':'; }
    });
    const gate = (on) => { if (o.gate) document.body.classList.toggle('oib-gate', on); q('[data-stay]').hidden = !on; };
    const seen = () => { try { return sessionStorage.getItem('oib_stay') === '1'; } catch (e) { return false; } };
    q('[data-stay]').addEventListener('click', () => { try { sessionStorage.setItem('oib_stay', '1'); } catch (e) { /* ignore */ } gate(false); });
    gate(!!o.gate && !seen());
    o.before.parentNode.insertBefore(el, o.before);
    return { env: env, el: el, refresh: refresh, focus: () => { el.hidden = false; refresh(); el.scrollIntoView({ block: 'start' }); q('#oibTitle').focus({ preventScroll: true }); } };
  }
  return { detect: detect, outLink: outLink, mount: mount };
})();

const HeldFile = (function () {
  const held = new WeakMap(), MAX = 50 * 1024 * 1024;
  function read(f) {
    const whole = Promise.resolve().then(() => f.arrayBuffer()).then((b) => {
      if (b.byteLength !== f.size || !b.byteLength) throw new Error('empty');
      return new File([b], f.name, { type: f.type });
    });
    return Promise.race([whole, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 60000))]);
  }
  function fail(err) {
    const e = new Error('We couldn\u2019t read that file here (' + ((err && (err.name !== 'Error' ? err.name : err.message)) || 'unknown') + '). Choose it again, or open this page in Safari or Chrome.');
    e.unreadable = true; return e;
  }
  // Start reading when a file is chosen. onFail(error) runs straight away if the file can't be read.
  function watch(input, onFail) {
    input.addEventListener('change', () => {
      const f = input.files[0]; held.delete(input);
      if (!f || f.size > MAX) return;
      const p = read(f); held.set(input, { src: f, p: p });
      p.catch((err) => { if (input.files[0] === f && onFail) onFail(fail(err)); });
    });
  }
  // The copy made when the file was chosen; reads it again if that failed.
  async function get(input) {
    const f = input.files[0], h = held.get(input);
    if (!f) return null;
    if (h && h.src === f) { try { return await h.p; } catch (e) { /* try once more below */ } }
    try { return await read(f); } catch (err) { throw fail(err); }
  }
  return { watch: watch, get: get };
})();
