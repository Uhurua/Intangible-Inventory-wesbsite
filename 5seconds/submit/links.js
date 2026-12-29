// Profile links: artists paste a link (or an @handle for Instagram, X and TikTok); we turn it into a clean
// https address, check it, and refuse anything that is not a normal web link (javascript:, data:, etc.).
const ProfileLinks = (function () {
  const SITES = {
    website:    { label: 'Website',     hosts: null },
    instagram:  { label: 'Instagram',   hosts: ['instagram.com'], handle: (h) => 'https://www.instagram.com/' + h },
    facebook:   { label: 'Facebook',    hosts: ['facebook.com', 'fb.com', 'fb.me'] },
    tiktok:     { label: 'TikTok',      hosts: ['tiktok.com'], handle: (h) => 'https://www.tiktok.com/@' + h },
    youtube:    { label: 'YouTube',     hosts: ['youtube.com', 'youtu.be'] },
    x:          { label: 'X (Twitter)', hosts: ['x.com', 'twitter.com'], handle: (h) => 'https://x.com/' + h },
    spotify:    { label: 'Spotify',     hosts: ['spotify.com', 'spotify.link'] },
    applemusic: { label: 'Apple Music', hosts: ['apple.com'] },
  };
  const HANDLE = /^@?([A-Za-z0-9._-]{1,60})$/;
  // Returns { url } (url null when empty) or { error }.
  function clean(kind, raw) {
    const site = SITES[kind];
    let v = String(raw == null ? '' : raw).trim();
    if (!v) return { url: null };
    if (site.handle && HANDLE.test(v) && !/\./.test(v.replace(/^@/, '').slice(-4))) return { url: site.handle(v.match(HANDLE)[1]) };
    if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^https?:\/\//i.test(v)) return { error: site.label + ': only normal web links (https://…) are allowed.' };
    if (!/^https?:\/\//i.test(v)) v = 'https://' + v.replace(/^\/+/, '');
    let u;
    try { u = new URL(v); } catch (e) { return { error: site.label + ': that does not look like a link.' }; }
    if (!/\./.test(u.hostname) || /\s/.test(v)) return { error: site.label + ': that does not look like a link.' };
    if (site.hosts && !site.hosts.some((h) => u.hostname === h || u.hostname.endsWith('.' + h)))
      return { error: site.label + ': please paste a ' + site.label + ' link (' + site.hosts[0] + ').' };
    u.protocol = 'https:';
    const out = u.toString();
    if (out.length > 300) return { error: site.label + ': that link is too long.' };
    return { url: out };
  }
  // For showing a stored value: old @handles become links; anything unsafe returns null and is not shown.
  function href(kind, stored) {
    if (!stored) return null;
    const r = clean(kind, stored);
    if (r.url) return r.url;
    // Links saved before host checks existed still show if they are plain https addresses.
    return /^https?:\/\/[^\s]+$/i.test(stored) && stored.length <= 300 ? stored.replace(/^http:/i, 'https:') : null;
  }
  return { SITES, clean, href };
})();
