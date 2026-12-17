'use strict';
/* Аккаунты Арены: имя + пароль, прогресс хранится на сервере.
   Хранилище: Supabase (бесплатно, переменные SUPABASE_URL и SUPABASE_KEY) — данные не пропадают.
   Если переменных нет — файл data/accounts.json (на бесплатном Render он стирается при перезапуске). */
const crypto = require('crypto'), fs = require('fs'), path = require('path');

module.exports = function (cfg) {
  const SB_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, ''), SB_KEY = process.env.SUPABASE_KEY || '';
  const useSb = !!(SB_URL && SB_KEY);
  const SECRET = process.env.AUTH_SECRET || SB_KEY || crypto.randomBytes(32).toString('hex');
  const FILE = path.join(cfg.dir || __dirname, 'data', 'accounts.json');
  const cache = new Map();           // имя -> аккаунт
  let fileLoaded = false, saveTimer = null;

  function loadFile() {
    if (fileLoaded) return; fileLoaded = true;
    try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); Object.keys(d).forEach(k => cache.set(k, d[k])); } catch (e) {}
  }
  function flushFile() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(writeNow, 100);
  }
  function writeNow() {
    try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); const o = {}; cache.forEach((v, k) => { o[k] = v; }); fs.writeFileSync(FILE, JSON.stringify(o)); } catch (e) { console.error('save failed', e.message); }
  }
  process.once('SIGTERM', () => { if (!useSb) writeNow(); process.exit(0); });
  const H = () => { const h = { apikey: SB_KEY, 'Content-Type': 'application/json' }; if (!SB_KEY.startsWith('sb_')) h.Authorization = 'Bearer ' + SB_KEY; return h; }; /* новые ключи sb_secret_… идут только в apikey */
  async function sbGet(key) {
    const r = await fetch(SB_URL + '/rest/v1/accounts?name=eq.' + encodeURIComponent(key) + '&select=data', { headers: H() });
    if (!r.ok) throw new Error('db get ' + r.status);
    const a = await r.json(); return a[0] ? a[0].data : null;
  }
  async function sbPut(key, data, createOnly) {
    const pref = createOnly ? 'resolution=ignore-duplicates,return=representation' : 'resolution=merge-duplicates,return=minimal';
    const r = await fetch(SB_URL + '/rest/v1/accounts', { method: 'POST', headers: Object.assign(H(), { Prefer: pref }), body: JSON.stringify({ name: key, data: data }) });
    if (!r.ok) throw new Error('db put ' + r.status);
    if (createOnly) { const a = await r.json(); return a.length > 0; }
    return true;
  }
  async function get(key) {
    if (cache.has(key)) return cache.get(key);
    if (useSb) { const d = await sbGet(key); if (d) cache.set(key, d); return d; }
    loadFile(); return cache.get(key) || null;
  }
  /* список записей по префиксу ключа (для панели жалоб) */
  async function list(prefix, limit) {
    if (useSb) {
      const r = await fetch(SB_URL + '/rest/v1/accounts?name=like.' + encodeURIComponent(prefix + '*') + '&select=name,data&order=name.desc&limit=' + (limit || 100), { headers: H() });
      if (!r.ok) throw new Error('db list ' + r.status);
      return (await r.json()).map(x => ({ key: x.name, data: x.data }));
    }
    loadFile(); const o = []; cache.forEach((v, k) => { if (k.startsWith(prefix)) o.push({ key: k, data: v }); });
    return o.sort((x, y) => (x.key < y.key ? 1 : -1)).slice(0, limit || 100);
  }
  async function put(key, acc) { cache.set(key, acc); if (useSb) await sbPut(key, acc, false); else flushFile(); }

  const cleanName = n => String(n || '').trim().replace(/\s+/g, ' ').replace(/[<>&"'\\\/]/g, '').slice(0, 14);
  const keyOf = n => cleanName(n).toLowerCase();
  const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
  /* токен: имя|срок|vN. N растёт при смене пароля — старые токены (другие устройства) перестают работать */
  function sign(key, tv) {
    const exp = Date.now() + 90 * 86400000, body = key + '|' + exp + '|v' + (tv | 0);
    return Buffer.from(body).toString('base64url') + '.' + crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  }
  function verify(tok) {
    try {
      const [b, s] = String(tok || '').split('.'), body = Buffer.from(b, 'base64url').toString();
      const ok = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
      if (s.length !== ok.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(ok))) return null;
      const mt = /^(.*)\|(\d+)\|v(\d+)$/.exec(body) || /^(.*)\|(\d+)$/.exec(body); if (!mt) return null;
      if (+mt[2] < Date.now()) return null;
      return { key: mt[1], tv: mt[3] ? +mt[3] : 0 };
    } catch (e) { return null; }
  }
  const dayOf = (t, off) => new Date((t || Date.now()) + 5 * 3600e3 + (off || 0) * 864e5).toISOString().slice(0, 10);
  const weekend = () => { const d = new Date(Date.now() + 5 * 3600e3).getUTCDay(); return d === 0 || d === 6; };
  const LOGIN = [100, 150, 200, 250, 300, 400, 600], QUESTS = [{ k: 'g', n: 3, r: 150 }, { k: 'w', n: 1, r: 200 }, { k: 'w', n: 3, r: 400 }];
  const BPR = lv => lv === 10 ? { sk: 0 } : lv === 20 ? { sk: 3 } : lv === 30 ? { sk: 5 } : lv % 5 === 0 ? { cry: 400 } : { cry: 50 + lv * 10 };
  const weekOf = off => { const d = new Date(Date.now() + 5 * 3600e3 + (off || 0) * 7 * 864e5); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  function trRoll(s) { const w = weekOf(); if (!s.tr || s.tr.w !== w) { if (s.tr && s.tr.p) s.tl = s.tr; s.tr = { w: w, p: 0 }; } return s.tr; }
  const TRW = [[1, 2000], [2, 1200], [3, 800], [10, 300]];
  let trC = { at: 0, v: [] };
  async function trAll() { if (Date.now() - trC.at < 30000) return trC.v; trC = { at: Date.now(), v: (await list('', 1000)).filter(x => x.data && x.data.save && x.data.disp) }; return trC.v; }
  async function tourney(tok) {
    const m = await me(tok); if (!m) return { err: 'auth' }; const s = m.acc.save; trRoll(s); const w = weekOf(), pw = weekOf(-1), all = await trAll();
    const pts = (a, W) => { const x = a.save; return x.tr && x.tr.w === W ? x.tr.p | 0 : x.tl && x.tl.w === W ? x.tl.p | 0 : 0; };
    const cur = all.map(x => ({ n: x.data.disp, p: pts(x.data, w), k: x.key })).filter(x => x.p > 0).sort((a, b) => b.p - a.p);
    const mine = s.tr.p | 0, rank = mine > 0 ? 1 + cur.filter(x => x.p > mine).length : 0;
    const prev = all.map(x => pts(x.data, pw)).filter(p => p > 0).sort((a, b) => b - a), pm = pts(m.acc, pw), pr = pm > 0 ? 1 + prev.filter(p => p > pm).length : 0;
    const rw = pr ? (TRW.find(t => pr <= t[0]) || [0, 0])[1] : 0;
    return { week: w, top: cur.slice(0, 10).map(x => ({ n: x.n, p: x.p })), mine: mine, rank: rank, prev: { rank: pr, reward: rw, can: !!rw && s.tc !== pw } };
  }
  async function tourneyClaim(tok) {
    const t = await tourney(tok); if (t.err) return t; if (!t.prev.can) return { err: 'Награды нет' };
    const m = await me(tok); m.acc.save.cry += t.prev.reward; m.acc.save.tc = weekOf(-1); await put(m.key, m.acc); return { save: pub(m.acc), t: await tourney(tok) };
  }
  /* герой дня: один на всех, меняется в полночь по Ташкенту; бой за него даёт +50% кристаллов */
  function hotd() { const k = cfg.keys().slice().sort(), d = dayOf(); let h = 7; for (const c of d) h = (h * 31 + c.charCodeAt(0)) >>> 0; return k.length ? k[h % k.length] : null; }
  const dayMul = hero => (weekend() ? 2 : 1) * (hero && hero === hotd() ? 1.5 : 1);
  function bproll(s) { const m = dayOf().slice(0, 7); if (!s.bp || s.bp.s !== m) s.bp = { s: m, xp: 0, c: [] }; return s.bp; }
  function bpAdd(s, win) { const b = bproll(s); b.xp = Math.min(3000, b.xp + (win ? 50 : 25)); }
  function qroll(s) { const d = dayOf(); if (!s.q || s.q.d !== d) s.q = { d: d, g: 0, w: 0, c: [0, 0, 0] }; return s.q; }
  function evOf(s) { const q = qroll(s), dl = s.dl || {}, today = dayOf(), nextS = dl.d === today ? dl.s : (dl.d === dayOf(0, -1) ? (dl.s | 0) + 1 : 1); return { wk: weekend(), hd: hotd(), wh: { can: !(s.wh && s.wh.d === today) }, login: { can: dl.d !== today, day: ((nextS - 1) % 7) + 1, streak: dl.d === today ? dl.s : (dl.d === dayOf(0, -1) ? dl.s : 0), rw: LOGIN }, q: { g: q.g, w: q.w, c: q.c, list: QUESTS } }; }
  function dealKeys() {
    const all = cfg.keys().filter(k => k !== 'tarn'), d = dayOf(); let x = 7; for (const c of d) x = (x * 31 + c.charCodeAt(0)) % 2147483647;
    const out = []; while (out.length < 4) { x = (x * 48271) % 2147483647; const k = all[x % all.length]; if (!out.includes(k)) out.push(k); } return out;
  }
  async function emblem(tok, k) {
    const m = await me(tok); if (!m) return { err: 'auth' }; if (!['a', 'h', 's', 'v'].includes(k)) return { err: 'Нет такой эмблемы' };
    const s = m.acc.save; s.emb = s.emb || {}; const lv = s.emb[k] | 0; if (lv >= 10) return { err: 'Максимальный уровень' };
    const cost = 200 * (lv + 1); if (s.cry < cost) return { err: 'Не хватает кристаллов' };
    s.cry -= cost; s.emb[k] = lv + 1; await put(m.key, m.acc); return { save: pub(m.acc) };
  }
  async function talent(tok, t, i) {
    const m = await me(tok); if (!m) return { err: 'auth' }; if (!(t >= 0 && t < 3 && i >= 0 && i < 3) || t % 1 || i % 1) return { err: 'Нет такого таланта' };
    const s = m.acc.save, e = s.emb || {}, sum = (e.a | 0) + (e.h | 0) + (e.s | 0) + (e.v | 0);
    if (sum < [0, 8, 20][t]) return { err: 'Ярус закрыт' };
    s.tal = (s.tal || [null, null, null]).slice(0, 3); s.tal[t] = i; await put(m.key, m.acc); return { save: pub(m.acc) };
  }
  async function skin(tok, op, i, prices) {
    const m = await me(tok); if (!m) return { err: 'auth' }; const s = m.acc.save; s.skins = s.skins || [];
    if (!(i >= -1 && i < prices.length) || i % 1) return { err: 'Нет такого скина' };
    if (op === 'equip') { if (i >= 0 && !s.skins.includes(i)) return { err: 'Скин не куплен' }; s.skin = i; }
    else if (op === 'buy') { if (i < 0 || s.skins.includes(i)) return { err: 'Нельзя купить' }; if (s.cry < prices[i]) return { err: 'Не хватает кристаллов' }; s.cry -= prices[i]; s.skins.push(i); s.skin = i; }
    else return { err: 'Неизвестное действие' };
    await put(m.key, m.acc); return { save: pub(m.acc) };
  }
  async function pass(tok, lv) {
    const m = await me(tok); if (!m) return { err: 'auth' }; const b = bproll(m.acc.save);
    if (!(lv >= 1 && lv <= 30) || lv % 1) return { err: 'Нет такого уровня' }; if (Math.floor(b.xp / 100) < lv) return { err: 'Уровень пропуска ещё не достигнут' }; if (b.c.includes(lv)) return { err: 'Уже получено' };
    const r = BPR(lv), s = m.acc.save; if (r.cry) s.cry += r.cry; else { s.skins = s.skins || []; if (!s.skins.includes(r.sk)) s.skins.push(r.sk); else s.cry += 600; }
    b.c.push(lv); await put(m.key, m.acc); return { save: pub(m.acc) };
  }
  const ACH = { g1: ['games', 1, 100], g10: ['games', 10, 200], g50: ['games', 50, 500], g200: ['games', 200, 1500], w1: ['wins', 1, 100], w10: ['wins', 10, 300], w50: ['wins', 50, 800], k25: ['kills', 25, 200], k250: ['kills', 250, 800], k1000: ['kills', 1000, 2500], h5: ['heroes', 5, 300], h20: ['heroes', 20, 1000], r4: ['tier', 4, 1000] };
  const achVals = s => ({ games: s.games | 0, wins: s.wins | 0, kills: (s.st && s.st.k) | 0, heroes: Object.keys(s.hs || {}).length, tier: tierOf(s.rp | 0) });
  async function ach(tok, id) {
    const m = await me(tok); if (!m) return { err: 'auth' }; const s = m.acc.save, d = ACH[id]; if (!d) return { err: 'Нет такого достижения' };
    s.ac = s.ac || []; if (s.ac.includes(id)) return { err: 'Уже получено' }; if (achVals(s)[d[0]] < d[1]) return { err: 'Достижение не выполнено' };
    s.ac.push(id); s.cry += d[2]; await put(m.key, m.acc); return { save: pub(m.acc) };
  }
  async function chest(tok) {
    const m = await me(tok); if (!m) return { err: 'auth' }; const s = m.acc.save, COST = 500;
    if (s.cry < COST) return { err: 'Нужно 500 кристаллов' };
    const left = cfg.keys().filter(k => k !== 'tarn' && !(s.own || []).includes(k)); s.cry -= COST; let hero = null;
    if (left.length) { hero = left[Math.floor(Math.random() * left.length)]; s.own.push(hero); } else s.cry += 300;
    await put(m.key, m.acc); return { save: pub(m.acc), hero: hero };
  }
  const pub = a => ({ lk: a.save.likes | 0, ms: a.save.hs || {}, av: achVals(a.save), ac: a.save.ac || [], sl: a.save.sl && !a.save.sl.c && a.save.sl.t ? { s: a.save.sl.s, rw: a.save.sl.t * 300 } : null, bp: (() => { const b = bproll(a.save); return { xp: b.xp, c: b.c, s: b.s }; })(), skins: a.save.skins || [], skin: a.save.skin == null ? -1 : a.save.skin, tal: a.save.tal || null, emb: a.save.emb || null, deals: dealKeys(), ev: evOf(a.save), cry: a.save.cry, own: ['tarn'].concat((a.save.own || []).filter(k => k !== 'tarn' && cfg.priceOf(k) != null)), games: a.save.games, wins: a.save.wins, rp: Math.max(0, a.save.rp | 0), hist: Array.isArray(a.save.hist) ? a.save.hist : [] });

  /* Бонус первым игрокам: первые FOUNDERS зарегистрированных аккаунтов получают FOUNDER_BONUS кристаллов.
     Счётчик лежит в записи 'meta/founders' (символ / в имени игрока вырезается, занять эту запись нельзя).
     Очередь fq нужна, чтобы два игрока, зарегистрировавшиеся одновременно, не получили один и тот же номер.
     С одного адреса бонус дают не больше FOUNDER_PER_IP раз: иначе один человек скриптом заберёт все места. */
  /* можно поменять в Environment на Render: FOUNDERS_LIMIT (сколько игроков, 0 = выключить) и FOUNDERS_BONUS (сколько кристаллов) */
  const envN = (v, d) => { const n = parseInt(v, 10); return n >= 0 ? n : d; };
  const FOUNDERS = envN(process.env.FOUNDERS_LIMIT, 150), FOUNDER_BONUS = envN(process.env.FOUNDERS_BONUS, 1000), FOUNDER_PER_IP = 2, FKEY = 'meta/founders';
  let fq = Promise.resolve();
  const ipHash = ip => crypto.createHmac('sha256', SECRET).update('ip|' + String(ip || '')).digest('hex').slice(0, 16);
  function founderSlot(ip) {
    const run = fq.then(async () => {
      const m = (await get(FKEY)) || { n: 0, ips: [] }; m.ips = m.ips || [];
      if (m.n >= FOUNDERS) return 0;
      const h = ip ? ipHash(ip) : null;
      if (h && m.ips.filter(x => x === h).length >= FOUNDER_PER_IP) return 0;
      m.n++; if (h) m.ips.push(h);
      await put(FKEY, m); return m.n;
    });
    fq = run.catch(() => {});
    return run;
  }
  async function foundersLeft() { const m = (await get(FKEY)) || { n: 0 }; return Math.max(0, FOUNDERS - (m.n | 0)); }

  async function auth(mode, name, pass, ip) {
    const key = keyOf(name);
    if (key.length < 3) return { err: 'Имя: от 3 до 14 символов' };
    if (String(pass || '').length < 6) return { err: 'Пароль: минимум 6 символов' };
    if (String(pass).length > 64) return { err: 'Пароль слишком длинный' };
    if (mode === 'reg') {
      const salt = crypto.randomBytes(16).toString('hex');
      const acc = { disp: cleanName(name), salt: salt, hash: hashPw(pass, salt), save: { cry: 0, own: ['tarn'], games: 0, wins: 0 }, last: 0, created: Date.now() };
      if (useSb) { if (!(await sbPut(key, acc, true))) return { err: 'Такое имя уже занято' }; cache.set(key, acc); }
      else { if (await get(key)) return { err: 'Такое имя уже занято' }; await put(key, acc); }
      let fd = 0;
      try { fd = await founderSlot(ip); if (fd) { acc.save.cry += FOUNDER_BONUS; acc.save.fd = fd; await put(key, acc); } }
      catch (e) { fd = 0; console.log('бонус первым игрокам не выдан:', e.message); }
      return { token: sign(key, 0), name: acc.disp, save: pub(acc), founder: fd || 0, bonus: fd ? FOUNDER_BONUS : 0 };
    }
    const acc = await get(key);
    if (!acc || !acc.salt || !acc.hash) return { err: 'Неверное имя или пароль' };
    if (acc.banned) return { err: 'Аккаунт заблокирован' };
    const F = fails.get(key), now = Date.now(), live = F && now - F.t < FAIL_WIN;
    if (live && F.n >= FAIL_MAX) return { err: 'Слишком много неверных паролей. Подождите 10 минут' };
    const h = hashPw(pass, acc.salt);
    if (!crypto.timingSafeEqual(Buffer.from(h), Buffer.from(acc.hash))) { fails.set(key, { n: (live ? F.n : 0) + 1, t: now }); return { err: 'Неверное имя или пароль' }; }
    fails.delete(key);
    return { token: sign(key, acc.tv), name: acc.disp, save: pub(acc) };
  }
  /* перебор пароля: не больше 8 неверных попыток на аккаунт за 10 минут, с любого адреса */
  const fails = new Map(), FAIL_MAX = 8, FAIL_WIN = 600000;
  setInterval(() => { const t = Date.now(); fails.forEach((v, k) => { if (t - v.t > FAIL_WIN) fails.delete(k); }); }, 600000).unref();
  async function changePass(tok, oldPass, newPass) {
    const m = await me(tok); if (!m) return { err: 'auth' };
    const a = m.acc, F = fails.get(m.key), now = Date.now(), live = F && now - F.t < FAIL_WIN;
    if (live && F.n >= FAIL_MAX) return { err: 'Слишком много неверных паролей. Подождите 10 минут' };
    if (String(newPass || '').length < 6) return { err: 'Новый пароль: минимум 6 символов' };
    if (String(newPass).length > 64) return { err: 'Пароль слишком длинный' };
    if (!a.salt || !a.hash || !crypto.timingSafeEqual(Buffer.from(hashPw(oldPass, a.salt)), Buffer.from(a.hash))) { fails.set(m.key, { n: (live ? F.n : 0) + 1, t: now }); return { err: 'Старый пароль неверный' }; }
    fails.delete(m.key); a.salt = crypto.randomBytes(16).toString('hex'); a.hash = hashPw(newPass, a.salt); a.tv = (a.tv | 0) + 1; await put(m.key, a);
    return { ok: 1, token: sign(m.key, a.tv) };
  }
  async function sbDel(key) {
    const r = await fetch(SB_URL + '/rest/v1/accounts?name=eq.' + encodeURIComponent(key), { method: 'DELETE', headers: H() });
    if (!r.ok) throw new Error('db del ' + r.status);
  }
  /* удаление аккаунта: пароль обязателен; запись заменяется пустой «могилой», имя остаётся занятым навсегда */
  async function deleteAcc(tok, pass) {
    const m = await me(tok); if (!m) return { err: 'auth' };
    const a = m.acc, F = fails.get(m.key), now = Date.now(), live = F && now - F.t < FAIL_WIN;
    if (live && F.n >= FAIL_MAX) return { err: 'Слишком много неверных паролей. Подождите 10 минут' };
    if (!a.salt || !a.hash || !crypto.timingSafeEqual(Buffer.from(hashPw(pass, a.salt)), Buffer.from(a.hash))) { fails.set(m.key, { n: (live ? F.n : 0) + 1, t: now }); return { err: 'Пароль неверный' }; }
    fails.delete(m.key); await put(m.key, { deleted: Date.now(), disp: '', tv: (a.tv | 0) + 1 });
    return { ok: 1 };
  }
  const BOT_DAY_CAP = 5000, TIERS = [0, 100, 250, 450, 700, 1000];
  const tierOf = rp => { let t = 0; TIERS.forEach((v, i) => { if (rp >= v) t = i; }); return t; };
  /* сезон — календарный месяц: в начале нового очки сгорают наполовину, за достигнутый ранг выдаётся награда */
  function seasonRoll(s) {
    const m = dayOf().slice(0, 7); if (!s.sea) { s.sea = m; return; }
    if (s.sea !== m) {
      if (s.sl && !s.sl.c && s.sl.t) s.cry = (s.cry | 0) + s.sl.t * 300; /* прошлая награда не забрана — начисляем, чтобы не сгорела */
      s.sl = { s: s.sea, t: tierOf(s.rp | 0), c: 0 }; s.rp = Math.floor((s.rp | 0) / 2); s.sea = m;
    }
  }
  async function me(tok) { const v = verify(tok); if (!v) return null; const a = await get(v.key); if (!a || a.deleted || (a.tv | 0) !== v.tv) return null; if (a.save) seasonRoll(a.save); return !a.banned ? { key: v.key, acc: a } : null; }
  async function seasonClaim(tok) {
    const m = await me(tok); if (!m) return { err: 'auth' }; const l = m.acc.save.sl;
    if (!l || l.c || !l.t) return { err: 'Награды нет' }; l.c = 1; m.acc.save.cry += l.t * 300; await put(m.key, m.acc); return { save: pub(m.acc) };
  }

  async function buy(tok, hero) {
    const m = await me(tok); if (!m) return { err: 'auth' };
    let price = cfg.priceOf(hero); if (price == null) return { err: 'Нет такого героя' };
    if (dealKeys().includes(hero)) price = Math.floor(price * 0.7);
    const s = m.acc.save;
    if (s.own.includes(hero)) return { save: pub(m.acc) };
    if (s.cry < price) return { err: 'Не хватает кристаллов' };
    s.cry -= price; s.own.push(hero); await put(m.key, m.acc); return { save: pub(m.acc) };
  }
  /* бой с ботами: награду присылает клиент, поэтому есть потолок и пауза между наградами */
  function addHist(s, gain, win, x) {
    x = x || {}; s.st = s.st || { k: 0, d: 0 }; s.st.k += Math.max(0, Math.min(99, Math.floor(+x.k || 0))); s.st.d += Math.max(0, Math.min(99, Math.floor(+x.d || 0)));
    if (typeof x.hero === 'string' && /^[a-z]{2,12}$/.test(x.hero)) { s.hs = s.hs || {}; if (Object.keys(s.hs).length < 300 || s.hs[x.hero]) s.hs[x.hero] = (s.hs[x.hero] | 0) + 1; } const hero = typeof x.hero === 'string' && /^[a-z]{2,12}$/.test(x.hero) ? x.hero : '';
    const n = v => Math.max(0, Math.min(99, Math.floor(+v || 0)));
    s.hist = (Array.isArray(s.hist) ? s.hist : []).concat([{ at: Date.now(), hero, win: !!win, gain: gain, k: n(x.k), d: n(x.d), on: x.on ? 1 : 0, md: ['rank', 'brawl', 'chaos', 'turbo'].includes(x.md) ? x.md : 'classic' }]).slice(-10);
  }
  async function reward(tok, gain, win, extra) {
    const m = await me(tok); if (!m) return { err: 'auth' };
    const s = m.acc.save, now = Date.now();
    if (now - (m.acc.last || 0) < 90000) return { save: pub(m.acc), note: 'Слишком часто' };
    gain = Math.max(0, Math.min(500, Math.floor(+gain || 0)));
    /* сумму называет клиент, поэтому за сутки с ботов можно получить не больше BOT_DAY_CAP (без учёта выходных) */
    const today = dayOf(); if (!s.bd || s.bd.d !== today) s.bd = { d: today, g: 0 };
    const room = Math.max(0, BOT_DAY_CAP - s.bd.g), capped = gain > room; gain = Math.min(gain, room); s.bd.g += gain;
    gain = Math.round(gain * dayMul(extra && extra.hero)); const rd = rdRoll(s), dmg = Math.max(30, gain); raidHit(dmg, !rd.d); rd.d += dmg; const q0 = qroll(s); q0.g++; if (win) q0.w++; bpAdd(s, win);
    s.cry += gain; s.games++; if (win) s.wins++; addHist(s, gain, win, extra); m.acc.last = now; await put(m.key, m.acc); return { save: pub(m.acc), gain: gain, capped: capped };
  }
  /* онлайн-бой: награду считает сервер */
  async function grant(key, gain, win, extra) {
    const a = await get(key); if (!a) return null;
    gain = Math.round(gain * dayMul(extra && extra.hero)); const rd = rdRoll(a.save), dmg = Math.max(30, gain); raidHit(dmg, !rd.d); rd.d += dmg; const q0 = qroll(a.save); q0.g++; if (win) q0.w++; bpAdd(a.save, win); trRoll(a.save).p += win ? 10 : 2;
    a.save.cry += gain; a.save.games++; if (win) a.save.wins++; if (extra && extra.rk) a.save.rp = Math.max(0, (a.save.rp | 0) + (win ? 25 : -15)); addHist(a.save, gain, win, extra); a.last = Date.now(); await put(key, a); return pub(a);
  }
  async function like(key) { const a = await get(key); if (!a) return; a.save.likes = Math.min(99999, (a.save.likes | 0) + 1); await put(key, a); }
  async function claim(tok, id) {
    const m = await me(tok); if (!m) return { err: 'auth' };
    const s = m.acc.save, q = qroll(s), today = dayOf();
    if (id === 'login') {
      const dl = s.dl || {}; if (dl.d === today) return { err: 'Уже получено сегодня' };
      const st = dl.d === dayOf(0, -1) ? (dl.s | 0) + 1 : 1; s.dl = { d: today, s: st }; s.cry += LOGIN[(st - 1) % 7];
    } else if (/^q[0-2]$/.test(id)) {
      const i = +id[1], Q = QUESTS[i]; if (q.c[i]) return { err: 'Уже получено' }; if (q[Q.k] < Q.n) return { err: 'Задание не выполнено' };
      q.c[i] = 1; s.cry += Q.r;
    } else return { err: 'Нет такой награды' };
    await put(m.key, m.acc); return { save: pub(m.acc) };
  }
  /* колесо удачи: раз в сутки, приз выбирает сервер */
  const WHEEL = [[50, 20], [100, 20], [150, 15], [75, 15], [200, 12], [300, 8], [500, 6], [0, 4]];
  async function wheel(tok) {
    const m = await me(tok); if (!m) return { err: 'auth' }; const s = m.acc.save, today = dayOf();
    if (s.wh && s.wh.d === today) return { err: 'Сегодня уже крутили. Завтра новая попытка' };
    let r = Math.random() * 100, i = 0; for (; i < WHEEL.length - 1; i++) { if (r < WHEEL[i][1]) break; r -= WHEEL[i][1]; }
    let hero = null, gain = WHEEL[i][0];
    if (!gain) { const left = cfg.keys().filter(k => k !== 'tarn' && !(s.own || []).includes(k)); if (left.length) { hero = left[Math.floor(Math.random() * left.length)]; s.own.push(hero); } else gain = 1000; }
    s.cry += gain; s.wh = { d: today }; await put(m.key, m.acc); return { save: pub(m.acc), i: i, gain: gain, hero: hero };
  }
  /* босс недели: общий запас здоровья на всех, урон даёт каждый бой (по заработанным кристаллам, минимум 30) */
  const RAID_HP = 60000, RAID_BOSS = [['Древний Голем', '🗿'], ['Король Теней', '👑'], ['Дракон Бездны', '🐉'], ['Ледяной Титан', '🧊']], RAID_TIERS = [[300, 100], [1000, 200], [3000, 400]], RAID_WIN = 500, RAID_MIN = 100;
  const raidBoss = w => { let h = 3; for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0; return RAID_BOSS[h % RAID_BOSS.length]; };
  const rdRoll = s => { const w = weekOf(); if (!s.rd || s.rd.w !== w) s.rd = { w: w, d: 0, c: [0, 0, 0], k: 0 }; return s.rd; };
  let raidQ = Promise.resolve();
  const raidKey = () => 'raid:' + weekOf();
  async function raidGet() { const k = raidKey(); let g = await get(k); if (!g) { g = { raid: 1, w: weekOf(), dmg: 0, n: 0 }; } return g; }
  function raidHit(dmg, first) {
    raidQ = raidQ.then(async () => { const g = await raidGet(); g.dmg += dmg; if (first) g.n++; await put(raidKey(), g); }).catch(() => {});
    return raidQ;
  }
  async function raidView(tok) {
    const m = await me(tok); if (!m) return { err: 'auth' }; const r = rdRoll(m.acc.save), g = await raidGet(), b = raidBoss(g.w);
    return { w: g.w, boss: b[0], em: b[1], max: RAID_HP, dmg: Math.min(g.dmg, RAID_HP), n: g.n, dead: g.dmg >= RAID_HP, me: { d: r.d, c: r.c, k: r.k }, tiers: RAID_TIERS, win: RAID_WIN, min: RAID_MIN };
  }
  async function raidClaim(tok, id) {
    const m = await me(tok); if (!m) return { err: 'auth' }; const s = m.acc.save, r = rdRoll(s);
    if (id === 'win') {
      const g = await raidGet(); if (g.dmg < RAID_HP) return { err: 'Босс ещё жив' }; if (r.d < RAID_MIN) return { err: 'Нужно нанести хотя бы ' + RAID_MIN + ' урона' }; if (r.k) return { err: 'Уже получено' };
      r.k = 1; s.cry += RAID_WIN;
    } else if (/^t[0-2]$/.test(id)) { const i = +id[1]; if (r.c[i]) return { err: 'Уже получено' }; if (r.d < RAID_TIERS[i][0]) return { err: 'Мало урона' }; r.c[i] = 1; s.cry += RAID_TIERS[i][1]; }
    else return { err: 'Нет такой награды' };
    await put(m.key, m.acc); return { save: pub(m.acc), r: await raidView(tok) };
  }
  async function penalty(key) { const a = await get(key); if (!a) return; a.save.rp = Math.max(0, (a.save.rp | 0) - 20); await put(key, a); }
  let topC = { at: 0, v: [] };
  async function top() {
    if (Date.now() - topC.at < 60000) return topC.v;
    const L = await list('', 1000);
    topC = { at: Date.now(), v: L.filter(x => x.data && x.data.save && x.data.disp && (x.data.save.rp | 0) > 0).map(x => ({ n: x.data.disp, rp: x.data.save.rp | 0, w: x.data.save.wins | 0 })).sort((a, b) => b.rp - a.rp).slice(0, 20) };
    return topC.v;
  }
  return { raidView, raidClaim, hotd, wheel, foundersLeft, FOUNDERS, FOUNDER_BONUS, like, changePass, deleteAcc, ach, seasonClaim, tourney, tourneyClaim, pass, skin, talent, emblem, chest, claim, penalty, top, auth, me, buy, reward, grant, verify, keyOf, useSb, pub, get, put, list };
};
