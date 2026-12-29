// Artist accounts for the submission form: create, sign in, stay signed in, sign out.
const SUPABASE_URL = 'https://lrscbszddohzowchbguy.supabase.co';
const SUPABASE_KEY = 'sb_publishable_jX5TVzLqsuew02q2AEeMsw_VEUqpPK6';   // publishable key: safe in public code
const Account = (function () {
  const KEY = 'ii_session';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };
  const save = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} };
  const clear = () => { try { localStorage.removeItem(KEY); } catch (e) {} };
  const toSession = (d) => ({ access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Date.now() + (Number(d.expires_in) || 3600) * 1000 });
  async function post(path, body) {
    const res = await fetch(SUPABASE_URL + path, { method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
  }
  const errText = (d) => (d && (d.msg || d.error_description || d.message || d.error)) || '';
  // A valid login, refreshed when it is about to expire. Null when signed out.
  async function session() {
    const s = load();
    if (!s || !s.access_token) return null;
    if (Date.now() < s.expires_at - 5 * 60 * 1000) return s;
    if (!s.refresh_token) { clear(); return null; }
    const r = await post('/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh_token });
    if (!r.ok) { clear(); return null; }
    const fresh = toSession(r.data); save(fresh); return fresh;
  }
  async function request(path, opts) {
    const s = await session();
    if (!s) throw new Error('Please sign in again.');
    const o = opts || {};
    const res = await fetch(SUPABASE_URL + path, { method: o.method || 'GET',
      headers: Object.assign({ apikey: SUPABASE_KEY, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' }, o.headers || {}), body: o.body });
    if (!res.ok) {
      let msg = 'Something went wrong (' + res.status + ').';
      try { const j = await res.json(); msg = j.message || j.msg || j.error_description || msg; } catch (e) {}
      if (res.status === 401) { clear(); msg = 'Your login has expired. Please sign in again.'; }
      throw new Error(msg);
    }
    const t = await res.text();
    return t ? JSON.parse(t) : null;
  }
  async function login(email, password) {
    const r = await post('/auth/v1/token?grant_type=password', { email: (email || '').trim().toLowerCase(), password });
    if (r.ok) { save(toSession(r.data)); return true; }
    if (/not confirmed/i.test(errText(r.data))) throw new Error('This account isn\u2019t confirmed yet. Write to intangibleinventory@gmail.com and we\u2019ll sort it out.');
    if (r.status === 429) throw new Error('Too many tries. Wait a minute and try again.');
    throw new Error('That email and password don\u2019t match an account. Check them and try again.');
  }
  async function signup(email, password, name, extra) {
    if ((password || '').length < 8) throw new Error('Use a password of at least 8 characters.');
    email = (email || '').trim().toLowerCase();
    const r = await post('/auth/v1/signup', { email, password, data: Object.assign({}, extra || {}, { role: 'artist', name: name || '' }) });
    if (!r.ok) {
      if (/registered|already/i.test(errText(r.data))) throw new Error('That email already has an account. Use \u201cI already have an account\u201d instead.');
      throw new Error(errText(r.data) || 'We couldn\u2019t create your account. Please try again.');
    }
    if (r.data && r.data.access_token) { save(toSession(r.data)); return true; }
    return login(email, password);
  }
  const user = () => request('/auth/v1/user');
  async function logout() {
    const s = load();
    if (s && s.access_token) {
      try { await Promise.race([fetch(SUPABASE_URL + '/auth/v1/logout?scope=local', { method: 'POST', keepalive: true, headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + s.access_token } }), new Promise((r) => setTimeout(r, 2500))]); } catch (e) {}
    }
    clear(); location.reload();
  }
  return { session, request, login, signup, user, logout };
})();
