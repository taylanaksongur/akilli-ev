// Imou kamera köprüsü — Tekne paneli ve Akıllı ev paneli
// Gizliler: IMOU_APPID, IMOU_SECRET. Erişim Aksi hesap belirteciyle (Authorization: Bearer) ve kameranın alan iznine göre verilir.
const KAYNAKLAR = ['https://taylanaksongur.github.io', 'https://aksi.systems']; // izinli sayfa kaynakları
const HOST = 'https://openapi-fk.easy4ip.com/openapi/';
// alan: kameranın bağlı olduğu alan (ev | tekne). Hesap servisindeki KAMERA_ALAN ile aynı tutulmalı.
const KAMERALAR = {
  on: { dev: '9C0483FPAZF65E9', name: 'Ön kamera', alan: 'tekne' },
  arka: { dev: '9E095B7PAZF85AE', name: 'Arka kamera', alan: 'tekne' },
  yemek: { dev: 'D9B38BDPSFBED9B', name: 'Yemek', alan: 'ev' },
  oturma: { dev: 'D9B38BDPSF69332', name: 'Oturma odası', alan: 'ev' },
  bahce: { dev: 'D9B38BDPSF912E0', name: 'Bahçe', alan: 'ev' },
  cocuk: { dev: 'D9B38BDPSF0FBD9', name: 'Çocuk', alan: 'ev' },
};
const TOK = new Map(); // appId -> {t, exp}
const ANA = 'aksi';
const LIVE = new Map(); // dev -> {data, exp}

async function md5(s) { const b = await crypto.subtle.digest('MD5', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
async function call(env, method, params) {
  const time = Math.floor(Date.now() / 1000), nonce = crypto.randomUUID().replace(/-/g, '');
  const sign = await md5(`time:${time},nonce:${nonce},appSecret:${env.IMOU_SECRET}`);   // env: evin Imou bilgileri (ana ev: Worker gizlileri)
  const r = await fetch(HOST + method, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ system: { ver: '1.0', appId: env.IMOU_APPID, sign, time, nonce }, params, id: nonce }) });
  const j = await r.json(); return j.result || {};
}
async function token(env) {
  const c = TOK.get(env.IMOU_APPID + ':' + env.IMOU_SECRET);
  if (c && Date.now() < c.exp) return c.t;
  const r = await call(env, 'accessToken', {});
  if (r.code !== '0') throw new Error('Imou oturum: ' + (r.msg || 'appId/appSecret hatalı'));
  TOK.set(env.IMOU_APPID + ':' + env.IMOU_SECRET, { t: r.data.accessToken, exp: Date.now() + Math.min(r.data.expireTime - 600, 86400) * 1000 });
  return r.data.accessToken;
}
async function live(env, dev) {
  const c = LIVE.get(dev); if (c && Date.now() < c.exp) return c.data;
  const t = await token(env);
  let r = await call(env, 'getLiveStreamInfo', { token: t, deviceId: dev, channelId: '0' });
  if (r.code !== '0') r = await call(env, 'bindDeviceLive', { token: t, deviceId: dev, channelId: '0', streamId: 1 });
  if (r.code !== '0') throw new Error(r.msg || 'Canlı yayın alınamadı');
  const pick = id => (r.data.streams.find(s => s.streamId === id && s.hls.startsWith('https')) || {}).hls || '';
  const data = { hd: pick(0), sd: pick(1) };
  LIVE.set(dev, { data, exp: Date.now() + 30 * 60000 }); return data;
}
async function status(env, devs) {
  const t = await token(env);
  const r = await call(env, 'listDeviceDetailsByPage', { token: t, page: 1, pageSize: 50 });
  const m = {}, ab = {}; (r.data?.deviceList || []).forEach(d => {
    m[d.deviceId] = (d.channelList?.[0]?.channelStatus || d.deviceStatus) === 'online';
    const yet = [d.ability, d.channelList?.[0]?.channelAbility].filter(x => typeof x === 'string').join(',');
    ab[d.deviceId] = yet ? /(^|,)(PT|PTZ)(,|$)/.test(yet) : null; // null: bilinmiyor
  });
  return { m, ab };
}
/* Pan/tilt/yakınlaştırma: op 0 yukarı,1 aşağı,2 sol,3 sağ,4 sol-üst,5 sol-alt,6 sağ-üst,7 sağ-alt,8 yakınlaş,9 uzaklaş,10 dur */
async function ptz(env, dev, op, ms) {
  const t = await token(env);
  const r = await call(env, 'controlMovePTZ', { token: t, deviceId: dev, channelId: '0', operation: String(op), duration: ms });
  if (r.code !== '0') throw new Error(r.msg || 'Kamera bu hareketi desteklemiyor');
  return { ok: true };
}
/* Kayıt geçmişi: önce SD kart (queryLocalRecords), kayıt yoksa bulut (queryCloudRecords). Saatler cihaz saatiyle, olduğu gibi iletilir. */
async function records(env, dev, day) {
  const t = await token(env), base = { token: t, deviceId: dev, channelId: '0', beginTime: day + ' 00:00:00', endTime: day + ' 23:59:59', queryRange: '1-100' };
  const list = r => (r.data?.records || []).map(x => ({ b: x.beginTime, e: x.endTime, t: x.type || '' }));
  let r = await call(env, 'queryLocalRecords', { ...base, type: 'All' }), l = r.code === '0' ? list(r) : [];
  if (l.length) return { kaynak: 'localRecord', records: l };
  r = await call(env, 'queryCloudRecords', base); l = r.code === '0' ? list(r) : [];
  return { kaynak: 'cloudRecord', records: l, ...(r.code !== '0' && !l.length ? { not: r.msg || '' } : {}) };
}
async function play(env, dev, b, e, kaynak) {
  const t = await token(env);
  const r = await call(env, 'createDeviceRecordHls', { token: t, deviceId: dev, channelId: '0', streamId: 1, beginTime: b, endTime: e, recordType: kaynak });
  if (r.code !== '0') throw new Error(r.msg || 'Kayıt açılamadı');
  const url = r.data?.url || r.data?.hls || r.data?.streams?.[0]?.hls || '';
  if (!url) throw new Error('Kayıt adresi gelmedi');
  return { url };
}
/* Aksi hesabı: her kamera yalnızca kendi alanı için izni olana açılır (ev -> ev kameraları, tekne -> tekne kameraları).
   Oturum yanıtı 60 sn önbelleklenir: alan izni değişikliği en geç 1 dk içinde geçerli olur. */
const OTURUM = new Map(), OTURUM_MS = 60e3;
/* Ev, belirtecin önekinden anlaşılır ("<evkodu>.…"); öneksiz belirteç ana evdir (Taylan). Yeni evlerin Imou bilgileri ve
   kamera listesi her istekte hesap servisinin iç kapısından (IcKamera, yalnız servis bağlantısıyla) alınır: kurulumdaki değişiklik hemen görünür. */
async function evAyar(env, grup) {
  const j = await env.IC.kamera(grup);   // hesap servisinin iç kapısı (servis bağlantısı)
  if (!j) throw Object.assign(new Error('Ev bulunamadı'), { kod: 403 });
  const v = { kimlik: j.imou ? { IMOU_APPID: j.imou.appId, IMOU_SECRET: j.imou.secret } : null,
    kameralar: {} };
  // Tekne paneli kameraları "on" ve "arka" kimlikleriyle arar: teknenin ilk iki kamerası bu kimlikleri alır.
  const tekneId = ['on', 'arka']; let t = 0;
  (j.kameralar || []).filter(k => k && k.dev).forEach((k, i) => {
    const alan = k.alan === 'tekne' ? 'tekne' : 'ev';
    v.kameralar[alan === 'tekne' ? (tekneId[t++] || 'tk' + i) : 'k' + i] = { dev: k.dev, name: k.ad || k.dev, alan };
  });
  return v;
}
async function groupForAksi(env, auth) {
  if (!auth || !auth.startsWith('Bearer ') || !env.HESAP) return { durum: 401 };
  const on = auth.match(/^Bearer ([0-9a-f]{8})\./), grup = on ? on[1] : ANA;
  const c = OTURUM.get(auth);
  let k = c && c.son > Date.now() ? c.k : null;
  if (!k) {
    OTURUM.delete(auth);
    let r;
    try { r = await env.HESAP.fetch(new Request('https://aksi-hesap/ben' + (grup === ANA ? '' : '?grup=' + grup), { headers: { Authorization: auth } })); }
    catch { return { durum: 503 }; }
    if (r.status === 401 || r.status === 403) return { durum: r.status };
    if (!r.ok) return { durum: 503 };
    try { k = (await r.json()).kullanici; } catch { return { durum: 503 }; }
    if (!k) return { durum: 401 };
    OTURUM.set(auth, { k, son: Date.now() + OTURUM_MS });
    if (OTURUM.size > 100) OTURUM.delete(OTURUM.keys().next().value);
  }
  const al = k.rol === 'yonetici' ? ['ev', 'tekne'] : (k.alanlar || []);
  let kimlik = env, liste = KAMERALAR;
  if (grup !== ANA) { const e = await evAyar(env, grup); kimlik = e.kimlik; liste = e.kameralar; }
  const g = Object.fromEntries(Object.entries(liste).filter(([, c]) => al.includes(c.alan)));
  return { g, kimlik, k, grup };
}

/* ---------- Şirket ağı yolu: Imou yayınını bu servis üzerinden geçirir (Imou sunucusunu engelleyen ağlar için) ----------
   /live ve /play ?vekil=1 ile istenince adresler imzalı ve süreli /v/ adreslerine çevrilir; oynatma listesindeki her satır da
   aynı imzayla yeniden yazılır. İmzasız ya da süresi geçmiş istek geçmez, yani açık bir vekil değildir. */
const VEKIL_SURE = 6 * 3600, YAZI = new TextEncoder();
const b64u = s => btoa(String.fromCharCode(...YAZI.encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uCoz = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));
let vAnahtar = null;
async function imza(env, s) {
  if (!vAnahtar) { const g = env.IMOU_SECRET; if (!g) throw new Error('Vekil anahtarı yok');
    vAnahtar = await crypto.subtle.importKey('raw', YAZI.encode('aksi-vekil:' + g), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); }
  const b = new Uint8Array(await crypto.subtle.sign('HMAC', vAnahtar, YAZI.encode(s))).slice(0, 18);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_');
}
async function vekilAdres(env, kok, url, exp) {
  if (!/^https:\/\//i.test(url || '')) return url;
  exp = exp || Math.floor(Date.now() / 1000) + VEKIL_SURE;
  const p = b64u(url);
  return kok + '/v/' + exp + '.' + await imza(env, exp + '.' + p) + '/' + p;
}
async function vekil(req, env, kok) {
  const cors = { 'Access-Control-Allow-Origin': '*' }, yok = (k, m) => new Response(m, { status: k, headers: cors });
  const m = new URL(req.url).pathname.match(/^\/v\/(\d{10})\.([\w-]{24})\/([\w-]{8,3000})$/);
  if (!m || req.method !== 'GET') return yok(404, 'yok');
  const exp = +m[1]; if (exp * 1000 < Date.now()) return yok(410, 'Süresi doldu');
  if (await imza(env, exp + '.' + m[3]) !== m[2]) return yok(403, 'Geçersiz imza');
  let hedef; try { hedef = new URL(b64uCoz(m[3])); } catch { return yok(404, 'yok'); }
  if (hedef.protocol !== 'https:') return yok(404, 'yok');
  let r; try { r = await fetch(hedef.href, { headers: { 'User-Agent': req.headers.get('User-Agent') || 'Aksi' } }); } catch { return yok(502, 'Imou sunucusuna ulaşılamadı'); }
  const h = new Headers(cors); for (const k of ['Content-Type', 'Cache-Control', 'Content-Length']) { const v = r.headers.get(k); if (v) h.set(k, v); }
  if (r.ok && (/mpegurl/i.test(r.headers.get('Content-Type') || '') || /\.m3u8$/i.test(hedef.pathname))) {
    const cik = [];
    for (const l of (await r.text()).split(/\r?\n/)) {
      if (l && !l.startsWith('#')) cik.push(await vekilAdres(env, kok, new URL(l.trim(), hedef).href, exp));
      else if (/URI="[^"]+"/.test(l)) { const u = l.match(/URI="([^"]+)"/)[1]; cik.push(l.replace(u, await vekilAdres(env, kok, new URL(u, hedef).href, exp))); }
      else cik.push(l);
    }
    h.set('Content-Type', 'application/vnd.apple.mpegurl'); h.set('Cache-Control', 'no-store'); h.delete('Content-Length');
    return new Response(cik.join('\n'), { status: 200, headers: h });
  }
  return new Response(r.body, { status: r.status, headers: h });
}

export default {
  async fetch(req, env) {
    const orj = req.headers.get('Origin');
    const cors = { 'Access-Control-Allow-Origin': KAYNAKLAR.includes(orj) ? orj : KAYNAKLAR[0], 'Vary': 'Origin', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization', 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const u = new URL(req.url), out = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: cors });
    if (u.pathname.startsWith('/v/')) return vekil(req, env, u.origin);   // medya istekleri belirteç taşımaz; imza denetler
    const vk = u.searchParams.get('vekil') === '1', sar = async d => { if (vk) for (const k of ['hd', 'sd', 'url']) if (d[k]) d[k] = await vekilAdres(env, u.origin, d[k]); return d; };
    let o;
    try { o = await groupForAksi(env, req.headers.get('Authorization')); } catch (e) { o = { durum: e.kod || 503 }; }
    // Kurulum: yönetici, Imou hesabındaki cihazları listeler (kamera listesi boşken de çalışır)
    if (u.pathname === '/kesfet' && o.k) {
      if (o.k.rol !== 'yonetici') return out({ error: 'Yalnız yönetici' }, 403);
      if (!o.kimlik) return out({ error: 'Önce Imou appId ve appSecret gir' }, 409);
      try {
        const r = await call(o.kimlik, 'listDeviceDetailsByPage', { token: await token(o.kimlik), page: 1, pageSize: 50 });
        if (r.code !== '0') return out({ error: r.msg || 'Imou cihaz listesi alınamadı' }, 502);
        return out({ cihazlar: (r.data?.deviceList || []).map(d => ({ dev: d.deviceId, ad: d.deviceName || d.channelList?.[0]?.channelName || d.deviceId, online: (d.channelList?.[0]?.channelStatus || d.deviceStatus) === 'online' })) });
      } catch (e) { return out({ error: String(e.message || e) }, 502); }
    }
    if (o.g && !Object.keys(o.g).length) o = { durum: o.k ? 403 : 401 };
    if (!o.g) return out({ error: o.durum === 401 ? 'Aksi girişi gerekli' : o.durum === 403 ? 'Kamera alanına erişimin yok' : 'Hesap servisine ulaşılamadı' }, o.durum);
    const g = o.g, kimlik = o.kimlik;
    if (!kimlik) return out({ error: 'Bu evin Imou bilgileri girilmemiş' }, 409);
    try {
      if (u.pathname === '/cams') {
        const st = await status(kimlik);
        return out({ cams: Object.entries(g).map(([id, c]) => ({ id, name: c.name, online: !!st.m[c.dev], ptz: st.ab[c.dev] ?? null })) });
      }
      const ck = () => { const c = g[u.searchParams.get('cam')]; if (!c) throw Object.assign(new Error('Kamera yok'), { kod: 404 }); return c; };
      const zam = x => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(x || '');
      if (u.pathname === '/ptz') {
        const op = +u.searchParams.get('op'), ms = Math.min(Math.max(+u.searchParams.get('ms') || 400, 100), 2000);
        if (!Number.isInteger(op) || op < 0 || op > 10) return out({ error: 'Geçersiz hareket' }, 400);
        return out(await ptz(kimlik, ck().dev, op, ms));
      }
      if (u.pathname === '/records') {
        const day = u.searchParams.get('day') || '';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return out({ error: 'Geçersiz gün' }, 400);
        return out(await records(kimlik, ck().dev, day));
      }
      if (u.pathname === '/play') {
        const b = u.searchParams.get('b'), e = u.searchParams.get('e'), k = u.searchParams.get('k') === 'cloudRecord' ? 'cloudRecord' : 'localRecord';
        if (!zam(b) || !zam(e) || b.slice(0, 10) !== e.slice(0, 10)) return out({ error: 'Geçersiz saat aralığı (aynı gün olmalı)' }, 400);
        return out(await sar(await play(kimlik, ck().dev, b, e, k)));
      }
      if (u.pathname === '/live') {
        const c = g[u.searchParams.get('cam')]; if (!c) return out({ error: 'Kamera yok' }, 404);
        return out(await sar({ ...await live(kimlik, c.dev) }));
      }
      return out({ error: 'Bilinmeyen istek' }, 404);
    } catch (e) { return out({ error: String(e.message || e) }, e.kod || 502); }
  }
};
