// Give Us 5 Seconds: the artist submission form. One song per artist; nothing is published from here.
(function () {
  // ---- settings ----
  const CAMPAIGN = 'intangible_inventory_2027';
  // Change this address when the agreement page is published.
  const AGREEMENT_URL = '../';
  const AGREEMENT_VERSION = 'ii-5s-2026-12-27';
  const VIDEO_AGREEMENT_URL = '../';
  const VIDEO_AGREEMENT_VERSION = 'ii-video-2026-12-27';
  const PLATFORM_AGREEMENT_URL = '';   // add the address before any artist is accepted: the form stays hidden until then
  const PLATFORM_AGREEMENT_VERSION = '2026-12-15';
  const MAX_BYTES = 50 * 1024 * 1024;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const plain = (m) => String(m || 'Something went wrong. Please try again.').replace(/ from K..p or S..p/g, '').replace(/K..p or S..p/g, 'This project');
  const say = (form, msg, bad) => { const p = form.querySelector('.status') || form; p.textContent = msg ? plain(msg) : ''; p.classList.toggle('err', !!bad); };
  const api = (path, opts) => Account.request(path, opts);
  const rpc = (fn, body) => api('/rest/v1/rpc/' + fn, { method: 'POST', body: JSON.stringify(body || {}) });
  const show = (...ids) => ['authBox', 'profileBox', 'songBox', 'doneBox', 'loading'].forEach((x) => { $(x).hidden = !ids.includes(x); });
  document.querySelectorAll('[data-agreement]').forEach((a) => { a.href = AGREEMENT_URL; });
  document.querySelectorAll('[data-video-agreement]').forEach((a) => { a.href = VIDEO_AGREEMENT_URL; });
  document.querySelectorAll('[data-platform-agreement]').forEach((a) => { a.href = PLATFORM_AGREEMENT_URL; });

  let state = null;   // campaign_my_status()

  // ---------- signed out ----------
  function tab(which) {
    document.querySelectorAll('.tab').forEach((b) => { const on = b.dataset.tab === which; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    $('joinForm').hidden = which !== 'join'; $('inForm').hidden = which !== 'in';
  }
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => tab(b.dataset.tab)));

  $('joinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector('button[type=submit]');
    if (!f.agree.checked) return say(f, 'Please agree to the submission agreement first.', true);
    btn.disabled = true; say(f, 'Creating your artist account\u2026');
    try {
      await Account.signup(f.email.value, f.password.value, f.name.value.trim(),
        { signup_source: CAMPAIGN, campaign: CAMPAIGN, campaign_agreement_version: AGREEMENT_VERSION });
      say(f, ''); await start();
    } catch (err) { say(f, err.message, true); }
    finally { btn.disabled = false; }
  });

  $('inForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector('button[type=submit]');
    btn.disabled = true; say(f, 'Signing in\u2026');
    try { await Account.login(f.email.value, f.password.value); await start(); }
    catch (err) { say(f, err.message, true); }
    finally { btn.disabled = false; }
  });

  // ---------- storage + upload helpers (same steps as the artist dashboard's upload) ----------
  async function token() { const s = await Account.session(); if (!s) throw new Error('Your login has expired. Please sign in again.'); return s.access_token; }
  async function putFile(bucket, path, blob, type) {
    const res = await fetch(SUPABASE_URL + '/storage/v1/object/' + bucket + '/' + path, { method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + await token(), 'Content-Type': type, 'x-upsert': 'false' }, body: blob });
    if (!res.ok) throw new Error('Upload failed (' + res.status + '). Check the file and try again.');
  }
  const publicUrl = (bucket, path) => SUPABASE_URL + '/storage/v1/object/public/' + bucket + '/' + path;
  // First 5 seconds as a WAV clip, made in the browser (same as the artist dashboard).
  // ---------- 5-second preview clip (made in the browser) ----------
  // Never loads the whole song into memory. WAV files are read directly from their first seconds (16, 24 or 32-bit,
  // or float: formats some phones can't decode). Other files are decoded from their first 3 MB, then the whole file
  // as a last try if it's under 25 MB. Returns null when the browser can't read the file at all.
  async function makeClip(file) {
    const SEC = 5;
    if (/\.wav$/i.test(file.name || '') || /wav/i.test(file.type || '')) {
      const c = await wavClip(file, SEC).catch(() => null);
      if (c) return c;
    }
    const parts = [file.slice(0, 3 * 1024 * 1024)];
    if (file.size <= 25 * 1024 * 1024 && file.size > 3 * 1024 * 1024) parts.push(file);
    for (const part of parts) {
      try { const d = await decodeAudio(await part.arrayBuffer()); if (d && d.duration > 0) return encodeClip(d, SEC); } catch (e) { /* try the next way */ }
    }
    return null;
  }
  function decodeAudio(buf) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return Promise.reject(new Error('no audio support'));
    const ctx = new AC();
    const done = () => { try { if (ctx.close) ctx.close(); } catch (e) { /* ignore */ } };
    return new Promise((resolve, reject) => {   // older Safari only supports the callback form
      const p = ctx.decodeAudioData(buf, resolve, reject);
      if (p && p.then) p.then(resolve, reject);
    }).then((d) => { done(); return d; }, (e) => { done(); throw e; });
  }
  async function wavClip(file, sec) {
    const head = new DataView(await file.slice(0, Math.min(file.size, 1 << 20)).arrayBuffer());
    const tag = (o) => String.fromCharCode(head.getUint8(o), head.getUint8(o + 1), head.getUint8(o + 2), head.getUint8(o + 3));
    if (head.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
    let o = 12, fmt = null, dataOff = -1, dataLen = 0;
    while (o + 8 <= head.byteLength) {
      const id = tag(o), len = head.getUint32(o + 4, true);
      if (id === 'fmt ' && o + 24 <= head.byteLength) {
        let f = head.getUint16(o + 8, true);
        if (f === 0xFFFE && len >= 26 && o + 34 <= head.byteLength) f = head.getUint16(o + 32, true);   // WAVE_FORMAT_EXTENSIBLE
        fmt = { f: f, ch: head.getUint16(o + 10, true), rate: head.getUint32(o + 12, true), bits: head.getUint16(o + 22, true) };
      } else if (id === 'data') { dataOff = o + 8; dataLen = len; break; }
      o += 8 + len + (len & 1);
    }
    if (!fmt || dataOff < 0 || !fmt.ch || !fmt.rate) return null;
    if (!((fmt.f === 1 && [8, 16, 24, 32].indexOf(fmt.bits) >= 0) || (fmt.f === 3 && (fmt.bits === 32 || fmt.bits === 64)))) return null;
    const bps = fmt.bits / 8, block = bps * fmt.ch;
    const avail = Math.min(dataLen > 0 && dataLen < 0xFFFFFFFF ? dataLen : Infinity, file.size - dataOff);
    const frames = Math.floor(Math.min(sec * fmt.rate, avail / block));
    if (frames <= 0) return null;
    const dv = new DataView(await file.slice(dataOff, dataOff + frames * block).arrayBuffer());
    const chans = []; for (let c = 0; c < fmt.ch; c++) chans.push(new Float32Array(frames));
    for (let i = 0; i < frames; i++) {
      for (let c = 0; c < fmt.ch; c++) {
        const p = i * block + c * bps; let s;
        if (fmt.f === 3) s = bps === 4 ? dv.getFloat32(p, true) : dv.getFloat64(p, true);
        else if (bps === 1) s = (dv.getUint8(p) - 128) / 128;
        else if (bps === 2) s = dv.getInt16(p, true) / 32768;
        else if (bps === 3) s = (dv.getUint8(p) | (dv.getUint8(p + 1) << 8) | (dv.getInt8(p + 2) << 16)) / 8388608;
        else s = dv.getInt32(p, true) / 2147483648;
        chans[c][i] = s;
      }
    }
    return encodeClip({ sampleRate: fmt.rate, numberOfChannels: fmt.ch, duration: frames / fmt.rate, getChannelData: (c) => chans[c] }, sec);
  }
  // 16-bit WAV of the first `sec` seconds. Mono and stereo stay as they are; more channels are mixed down to mono.
  function encodeClip(d, sec) {
    if (d.numberOfChannels > 2) {
      const n = d.numberOfChannels, len = Math.floor(Math.min(sec, d.duration) * d.sampleRate), mix = new Float32Array(len);
      for (let c = 0; c < n; c++) { const x = d.getChannelData(c); for (let i = 0; i < len; i++) mix[i] += x[i] / Math.sqrt(n); }
      d = { sampleRate: d.sampleRate, numberOfChannels: 1, duration: len / d.sampleRate, getChannelData: () => mix };
    }
    const frames = Math.floor(Math.min(sec, d.duration) * d.sampleRate), channels = Math.min(2, d.numberOfChannels);
    const out = new ArrayBuffer(44 + frames * channels * 2), v = new DataView(out);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + frames * channels * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, channels, true); v.setUint32(24, d.sampleRate, true);
    v.setUint32(28, d.sampleRate * channels * 2, true); v.setUint16(32, channels * 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, frames * channels * 2, true);
    const ch = []; for (let c = 0; c < channels; c++) ch.push(d.getChannelData(c));
    let off = 44;
    for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) { const s = Math.max(-1, Math.min(1, ch[c][i])); v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true); off += 2; }
    return new Blob([out], { type: 'audio/wav' });
  }

  // ---------- profile ----------
  let photoUrl = null;
  const LINKS = { instagram_handle: 'instagram', youtube_url: 'youtube', spotify_url: 'spotify', apple_music_url: 'applemusic' };
  function fillProfile() {
    const a = state.artist || {}, f = $('profileForm');
    f.name.value = a.name || ''; f.bio.value = a.bio || '';
    Object.keys(LINKS).forEach((k) => { f[k].value = (typeof ProfileLinks !== 'undefined' && ProfileLinks.href(LINKS[k], a[k])) || a[k] || ''; });
    photoUrl = a.photo_url || null;
    $('photoPreview').src = photoUrl || 'data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22/>';
  }
  $('photoInput').addEventListener('change', async () => {
    const file = $('photoInput').files[0]; $('photoInput').value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return ($('photoStatus').textContent = 'Please choose a JPG, PNG or WebP image.');
    if (file.size > 5 * 1024 * 1024) return ($('photoStatus').textContent = 'That image is over 5 MB.');
    $('photoPreview').src = URL.createObjectURL(file); $('photoStatus').textContent = 'Uploading\u2026';
    try {
      const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      const path = state.artist.id + '/photo-' + Date.now() + '.' + ext;
      await putFile('artist-photos', path, file, file.type);
      photoUrl = publicUrl('artist-photos', path); $('photoStatus').textContent = 'Photo ready.';
    } catch (err) { $('photoStatus').textContent = plain(err.message); }
  });
  $('profileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector('button[type=submit]');
    const body = { name: f.name.value.trim(), bio: f.bio.value.trim() || null, photo_url: photoUrl };
    if (!body.name) return say(f, 'Please enter your artist name.', true);
    for (const k of Object.keys(LINKS)) {
      const r = typeof ProfileLinks !== 'undefined' ? ProfileLinks.clean(LINKS[k], f[k].value) : { url: f[k].value.trim() || null };
      if (r.error) { say(f, r.error, true); f[k].focus(); return; }
      body[k] = r.url;
    }
    btn.disabled = true; say(f, 'Saving\u2026');
    try {
      await api('/rest/v1/artists?id=eq.' + state.artist.id, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(body) });
      Object.assign(state.artist, body); say(f, '');
      show('songBox'); $('songBox').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) { say(f, err.message, true); }
    finally { btn.disabled = false; }
  });

  // ---------- the one song ----------
  const RIGHTS = ['owns_recording', 'owns_composition', 'no_uncleared_samples', 'pro_status_ok', 'others_authorized', 'human_made'];
  $('songForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector('button[type=submit]');
    let file = f.file.files[0], cover = f.cover.files[0]; const title = f.title.value.trim();
    if (!title) return say(f, 'Add the song title.', true);
    if (!file || !/\.(mp3|wav)$/i.test(file.name)) return say(f, 'Choose an MP3 or WAV file.', true);
    if (file.size > MAX_BYTES) return say(f, 'That file is over 50 MB.', true);
    if (!cover || !/^image\/(jpeg|png)$/.test(cover.type)) return say(f, 'Add cover art as a JPG or PNG.', true);
    if (cover.size > 5 * 1024 * 1024) return say(f, 'Cover art must be under 5 MB.', true);
    if (!['none', 'assisted'].includes(f.ai_use.value)) return say(f, 'Say whether you used AI tools.', true);
    if (!RIGHTS.every((k) => f[k].checked)) return say(f, 'Please confirm every statement about your rights.', true);
    if (!f.agree.checked) return say(f, 'Please agree to the submission agreement.', true);
    btn.disabled = true;
    try {
      const allowance = await rpc('my_upload_allowance').catch(() => null);
      if (allowance && allowance.limit != null && allowance.remaining <= 0) throw new Error('Your account has already used its ' + allowance.limit + ' free song uploads.');
      say(f, 'Reading your song\u2026');
      file = await HeldFile.get(f.file); cover = await HeldFile.get(f.cover);   // copies made when they were chosen
      say(f, 'Preparing your 5-second clip\u2026');
      // If this device can't read the file, the song still goes in without its 5-second clip; we make the clip
      // from Admin, so the artist is never stuck here.
      const clip = await makeClip(file);
      const trackId = crypto.randomUUID(), ext = /\.wav$/i.test(file.name) ? 'wav' : 'mp3';
      const coverExt = cover.type === 'image/png' ? 'png' : 'jpg', base = state.artist.id + '/' + trackId + '/';
      say(f, 'Uploading your song\u2026');
      await putFile('track-uploads', base + 'full.' + ext, file, ext === 'wav' ? 'audio/wav' : 'audio/mpeg');
      await putFile('track-covers', base + 'cover.' + coverExt, cover, cover.type);
      if (clip) await putFile('track-clips', base + 'clip.wav', clip, 'audio/wav');
      say(f, 'Saving your submission\u2026');
      // Unpublished from the start (hidden, no platform agreement); campaign_submit_song then holds it for review.
      await api('/rest/v1/tracks', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({
        id: trackId, artist_id: state.artist.id, title: title, status: 'draft', hidden: true,
        clip_url: clip ? publicUrl('track-clips', base + 'clip.wav') : null, cover_url: publicUrl('track-covers', base + 'cover.' + coverExt),
        genre: f.genre.value || null, ai_use: f.ai_use.value, rights_confirmed_at: new Date().toISOString() }) });
      await api('/rest/v1/track_private', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ track_id: trackId, full_track_url: 'track-uploads/' + base + 'full.' + ext }) });
      const rights = {}; RIGHTS.forEach((k) => { rights[k] = true; }); rights.ai_use = f.ai_use.value; rights.user_agent = navigator.userAgent.slice(0, 200);
      state = await rpc('campaign_submit_song', { p_track: trackId, p_version: AGREEMENT_VERSION, p_rights: rights });
      say(f, 'Checking the audio (this can take up to a minute)\u2026');
      const res = await fetch(SUPABASE_URL + '/functions/v1/screen-track', { method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' }, body: JSON.stringify({ track_id: trackId }) });
      const verdict = await res.json().catch(() => ({}));
      state = await rpc('campaign_my_status');
      f.reset(); say(f, '');
      renderDone(res.status === 422 ? (plain(verdict.error || '') && verdict.error ? plain(verdict.error) : 'The automatic check matched a commercial recording or sample, so this song can\u2019t be accepted.') : '');
    } catch (err) { say(f, err.message, true); if (outside) outside.focus(); }
    finally { btn.disabled = false; }
  });

  // ---------- submitted: status, permissions, withdraw ----------
  const LABEL = {
    creative: { received: 'Received', under_review: 'Under review', selected: 'Selected for the video', not_selected: 'Not selected for the video' },
    platform: { pending: 'Pending review', accepted: 'Accepted', not_accepted: 'Not accepted', withdrawn: 'Withdrawn' },
    check: { pending: 'Checking', passed: 'Passed', unverified: 'Passed (no match found)', rejected: 'Not accepted' }
  };
  function renderDone(note) {
    const s = state, t = s.track || {};
    show('doneBox');
    $('doneTitle').textContent = s.withdrawn ? 'Your submission is withdrawn.' : note ? 'Your song couldn\u2019t be accepted.' : 'Your song is in.';
    $('doneSong').innerHTML = t.id ? '<img src="' + esc(t.cover_url) + '" alt=""><div><b>' + esc(t.title) + '</b><span class="fine">' + esc(s.artist && s.artist.name) + '</span></div>' : '';
    const when = (d) => d ? new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '';
    $('statusList').innerHTML =
      '<dt>SUBMITTED</dt><dd>' + esc(when(s.submitted_at)) + '</dd>' +
      '<dt>AUDIO CHECK</dt><dd>' + esc(note || LABEL.check[t.screening_status] || 'Checking') + '</dd>' +
      '<dt>VIDEO PROJECT</dt><dd>' + esc(LABEL.creative[s.creative_status] || '') + (s.video_permission === 'granted' ? ' \u00b7 permission given' : '') + '</dd>' +
      '<dt>PLATFORM</dt><dd>' + esc(LABEL.platform[s.platform_status] || '') + (s.published ? ' \u00b7 your song is live' : ' \u00b7 not published') + '</dd>';
    const fnd = s.founding && s.founding.number;
    $('founding').hidden = !fnd;
    if (fnd) $('founding').innerHTML = '<span class="mono">FOUNDING ARTIST</span><b>#' + String(fnd).padStart(4, '0') + ' of the first 100</b><span class="fine" style="color:#cfcfcf">One of the first 100 artists to join the platform. This stays yours whether or not your song is selected.</span>';
    $('videoAsk').hidden = !(s.creative_status === 'selected' && s.video_permission === 'requested' && !s.withdrawn);
    $('platformAsk').hidden = !(PLATFORM_AGREEMENT_URL && s.platform_status === 'accepted' && s.platform_permission === 'requested' && !s.withdrawn);
    $('withdraw').hidden = !!(s.withdrawn || s.published);
    $('withdraw').textContent = 'Withdraw my submission'; delete $('withdraw').dataset.armed;
  }
  $('videoForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target;
    const rights = {}; ['controls_recording', 'controls_composition', 'all_rights_holders_agree', 'agrees_to_video_terms'].forEach((k) => { rights[k] = f[k].checked; });
    if (Object.values(rights).some((v) => !v)) return say(f, 'Please confirm every statement.', true);
    try { state = await rpc('campaign_grant_video_permission', { p_version: VIDEO_AGREEMENT_VERSION, p_rights: rights }); renderDone(''); }
    catch (err) { say(f, err.message, true); }
  });
  $('platformForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target;
    const clauses = [...f.querySelectorAll('input[name=c]:checked')].map((x) => x.value);
    if (clauses.length < 6) return say(f, 'Please tick every part of the agreement.', true);
    try { state = await rpc('campaign_grant_platform_permission', { p_version: PLATFORM_AGREEMENT_VERSION, p_clauses: clauses }); renderDone(''); }
    catch (err) { say(f, err.message, true); }
  });
  $('withdraw').addEventListener('click', async () => {
    const b = $('withdraw');
    if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Press again to withdraw (your song stays unpublished)'; return; }
    try { state = await rpc('campaign_withdraw'); renderDone(''); $('withdrawStatus').textContent = 'Withdrawn. Your song was never published.'; }
    catch (err) { $('withdrawStatus').textContent = plain(err.message); }
  });

  // ---------- opened inside Instagram, Threads and similar ----------
  // Shown first, before sign-up. Someone already signed in here gets the sign-in form in the other browser.
  const outside = OpenInBrowser.mount({ before: document.querySelector('main').firstElementChild, gate: true, btn: 'btn', ghost: 'btn ghost',
    url: () => { let known = false; try { known = !!localStorage.getItem('ii_session'); } catch (e) { /* ignore */ } return location.origin + location.pathname + (known ? '?signin=1' : ''); } });
  ['file', 'cover'].forEach((k) => HeldFile.watch($('songForm')[k], (err) => { say($('songForm'), err.message, true); if (outside) outside.focus(); }));

  // ---------- start ----------
  async function start() {
    show('loading');
    const s = await Account.session().catch(() => null);
    if (!s) { show('authBox'); tab(location.hash === '#signin' || /[?&]signin=1/.test(location.search) ? 'in' : 'join'); $('signedIn').hidden = true; return; }
    try {
      const u = await Account.user().catch(() => null);
      if (u && u.email) { $('signedIn').hidden = false; $('signedIn').innerHTML = 'Signed in as ' + esc(u.email) + ' \u00b7 <button class="link" type="button" id="signOut">Sign out</button>'; $('signOut').onclick = async () => { await Account.logout(); }; }
      state = await rpc('campaign_join', { p_campaign: CAMPAIGN });
    } catch (err) {
      show('authBox'); tab('in'); say($('inForm'), err.message, true); return;
    }
    if (state.track && state.track.screening_status !== 'rejected') return renderDone('');
    if (state.withdrawn) return renderDone('');
    fillProfile(); show('profileBox', 'songBox');
    $('songBox').hidden = true;
  }
  start();
})();
