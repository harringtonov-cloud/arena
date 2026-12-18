'use strict';
/* Сервер Арены: главный по игре. Логика боя берётся из public/index.html (между маркерами SIM-START/SIM-END),
   поэтому клиент и сервер всегда считают бой одинаково. */
const express = require('express'), http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PUB = fs.existsSync(path.join(__dirname, 'public', 'index.html')) ? path.join(__dirname, 'public') : __dirname, PORT = process.env.PORT || 3000;
const HTML = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const mm = /\/\*SIM-START\*\/([\s\S]*?)\/\*SIM-END\*\//.exec(HTML);
if (!mm) throw new Error('В index.html нет маркеров SIM-START/SIM-END');
const SRC = mm[1].replace(/G\.tx\.push\(/g, 'txp(').replace(/'Ваша команда'/g, "'Синие'").replace(/'Враги'/g, "'Красные'")
  .replace('if (u === G.P) playerAct(u); else ai(u);', 'if (u.human) playerAct(u); else ai(u);');
const mkSim = new Function('rand', 'store', SRC + `
  var EV = [], NID = 0, TPS = 60;
  function txp(o) { EV.push(Object.assign({ a: 'tx' }, o)); }
  function fx(o) { EV.push(Object.assign({ a: 'fx' }, o)); }
  function feed(t) { EV.push({ a: 'feed', t: t }); }
  function playerAct(u) {
    var i = u.inp, vx = i.y, vy = -i.x, m = Math.hypot(vx, vy);
    if (m > 0.08) u.fv = { x: vx / m, y: vy / m };
    if (m > 1) { vx /= m; vy /= m; }
    var s = spd(u); u.x = clamp(u.x + vx * s, 12, WW - 12); u.y = clamp(u.y + vy * s, 12, WH - 12);
    if (i.a && u.cdt <= 0) { var t = nearest(u, u.rng); if (t) { u.fv = norm(t.x - u.x, t.y - u.y); attack(u, t); } }
  }
  function initRoom(slots, mode) {
    init(slots[0].key, mode);
    G.u = G.u.filter(function (o) { return o.k !== 'h'; });
    var cnt = [0, 0], LN = [LANES[1], LANES[0], LANES[2]];
    G.hero = slots.map(function (s) {
      var u = mkHero(s.team, s.key, LN[cnt[s.team]++]);
      u.skn = s.skin >= 0 && s.skin < SKINS.length ? s.skin + 1 : 0; applyEmb(u, s.emb); applyTal(u, s.tal); u.human = !!s.pid; u.pid = s.pid; u.pn = s.name || ''; u.inp = { x: 0, y: 0, a: 0 }; u.hcd = 0; u.spell = SPELLS[s.spell] ? s.spell : 'heal'; return u;
    });
    G.u = G.u.concat(G.hero); G.P = null; G.live = true; modeStart(); assign();
  }
  function assign() { G.u.forEach(function (o) { if (!o.i) o.i = ++NID; }); }
  function step() {
    if (G.over) return;
    G.t++;
    G.open = [towersAlive(0) <= 3, towersAlive(1) <= 3];
    if (G.t % 60 === 0) G.hero.forEach(function (h) { h.gold += 2; });
    if (G.t % 600 === 30) spawnWave();
    if (G.t === BOSSP.turtle.at) spawnBoss('turtle'); if (G.t === BOSSP.lord.at) spawnBoss('lord');
    G.resp = G.resp.filter(function (r) { if (G.t >= r.t) { if (r.boss) spawnBoss(r.boss); else spawnCamp(r.c); return false; } return true; });
    G.u.forEach(function (o) { if (o.atkt > 0) o.atkt--; if (o.hit > 0) o.hit--; });
    G.u.slice().forEach(act);
    G.u = G.u.filter(function (o) { return !o.gone; });
    assign();
  }
  function snap() {
    var u = G.u.map(function (o) {
      var d = { i: o.i, k: o.k, team: o.team, x: +o.x.toFixed(1), y: +o.y.toFixed(1), hp: Math.round(o.hp), mhp: o.mhp, r: o.r };
      if (o.hid) d.hid = 1; if (o.atkt > 0) d.a = 1; if (o.hit > 0) d.ht = 1; if (o.slow > 0) d.slow = 1;
      if (o.k === 'h') Object.assign(d, { sp: +o.sp.toFixed(2), key: o.key, n: o.n, pn: o.pn, lvl: o.lvl, xp: Math.round(o.xp), buff: o.buff, dead: o.dead, rs: o.rs, kills: o.kills, deaths: o.deaths, gold: Math.floor(o.gold), cds: o.cds, hcd: o.hcd || 0, spell: o.spell, sn: o.skn || 0, cl: o.cld ? 1 : 0, ps: o.pas, ac: o.act ? { k: o.act.k, cd: o.act.cd } : 0, it: o.items, bossK: o.bossK || 0 });
      else if (o.k === 'm') { if (o.lord) d.lord = 1; if (o.siege) d.sg = 1; }
      else if (o.k === 'tw') { d.cdt = o.cdt; d.cd = o.cd; }
      else if (o.k === 'n') d.c = { x: o.c.x, y: o.c.y, b: o.c.b, boss: o.c.boss, buf: o.c.buf };
      return d;
    });
    var ev = EV; EV = [];
    return { t: 's', T: G.t, tk: G.tk, twk: G.twk, open: G.open, o: G.over, u: u, ev: ev };
  }
  return { initRoom: initRoom, step: step, snap: snap, castSpell: castSpell, useItem: useItem, G: function () { return G; }, castSkill: castSkill, recall: recall, buy: buy, sell: sell, ITEMS: ITEMS, HEROES: HEROES, SKINS: SKINS };
`);
const noStore = { get: (k, d) => d, set() {} }, rnd = n => Math.floor(Math.random() * n);
const MODE_IDS = ['classic', 'rank', 'brawl', 'chaos', 'turbo'], modeOf = m => (MODE_IDS.includes(m) ? m : 'classic');
const SIM0 = mkSim(rnd, noStore), HERO_DEF = SIM0.HEROES, KEYS = Object.keys(HERO_DEF), SKIN_PRICES = SIM0.SKINS.map(x => x.price);
const ACC = require('./accounts')({ dir: __dirname, priceOf: k => (HERO_DEF[k] ? HERO_DEF[k].price || 0 : null), keys: () => KEYS });

/* одна ошибка не должна ронять сервер: на бесплатном Render он перезапускается долго, а все бои и комнаты пропадают */
process.on('uncaughtException', e => console.log('uncaught', e && e.stack || e));
process.on('unhandledRejection', e => console.log('unhandled', e && e.stack || e));
const rooms = new Map();
const onlineOf = key => { for (const R of rooms.values()) if (R.players.some(p => p.key === key)) return { room: R.started ? null : R.code }; return null; };
const SOC = require('./social')(ACC, onlineOf);
const BAD = String(process.env.CHAT_BLOCKLIST || '').toLowerCase().split(',').map(w => w.trim()).filter(w => w.length >= 3);
function cleanChat(t) {
  let x = String(t == null ? '' : t).slice(0, 400).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, ' ').replace(/\s+/g, ' ').trim();
  x = x.replace(/(https?:\/\/|www\.)\S+/gi, '***');
  BAD.forEach(w => { x = x.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => '*'.repeat(m.length)); });
  return x.slice(0, 100).trim();
}
const AL = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => { let c; do { c = Array.from({ length: 4 }, () => AL[rnd(AL.length)]).join(''); } while (rooms.has(c)); return c; };
const send = (ws, o) => { try { if (ws.readyState === 1) ws.send(JSON.stringify(o)); } catch (e) {} };
const humans = (R, t) => R.players.filter(p => p.team === t).length;
let PID = 0;
const SUR_MIN = process.env.ARENA_TEST ? 60 : 10800; /* сдаваться можно после 3-й минуты боя (в тестах меньше) */

function roomInfo(R) {
  R.players.forEach(p => send(p.ws, { t: 'room', mode: R.mode || 'classic', ban: R.ban || [null, null], code: R.code, you: p.id, players: R.players.map(q => ({ id: q.id, name: q.name, hero: q.hero, team: q.team, host: q === R.host, pk: q.picked ? 1 : 0 })), draft: R.draft ? { turn: R.draft.order[R.draft.i], left: Math.max(0, Math.ceil((R.draft.dl - Date.now()) / 1000)), taken: R.players.filter(q => q.picked).map(q => q.hero) } : undefined, startIn: R.pub ? Math.max(0, Math.ceil((R.startAt - Date.now()) / 1000)) : undefined }));
}
function addPlayer(R, ws, m) {
  const A = m._acc, own = ['tarn'].concat(A.acc.save.own.filter(k => k !== 'tarn' && KEYS.includes(k)));
  const p = { rp: (A.acc.save && A.acc.save.rp) | 0, id: ++PID, skin: A.acc.save && A.acc.save.skin >= 0 ? A.acc.save.skin | 0 : -1, emb: (A.acc.save && A.acc.save.emb) || null, tal: (A.acc.save && A.acc.save.tal) || null, ws, key: A.key, bl: (A.acc.soc && A.acc.soc.bl) || [], mute: A.acc.muteUntil || 0, lastChat: 0, spell: ['heal', 'flash', 'purify', 'smite'].includes(m.spell) ? m.spell : 'heal', own, name: A.acc.disp, hero: own.includes(m.hero) ? m.hero : own[0] || KEYS[0], team: humans(R, 0) <= humans(R, 1) ? 0 : 1 };
  R.players.push(p); ws.P = p; ws.R = R; if (!R.host) R.host = p; return p;
}
/* пошаговый выбор героев: игроки по очереди (синий, красный, …) занимают героев, один герой на всех */
const DRAFT_MS = +process.env.DRAFT_MS || 20000;
const takenBy = (R, k, except) => R.players.some(q => q !== except && q.picked && q.hero === k);
const banned = (R, p, k) => !!(R.ban && R.ban[1 - p.team] === k);
function beginDraft(R) {
  clearInterval(R.tick);
  const t0 = R.players.filter(p => p.team === 0), t1 = R.players.filter(p => p.team === 1), order = [];
  for (let i = 0; i < 3; i++) { if (t0[i]) order.push(t0[i].id); if (t1[i]) order.push(t1[i].id); }
  R.players.forEach(p => { p.picked = false; });
  R.draft = { order, i: 0, dl: Date.now() + DRAFT_MS };
  R.dtick = setInterval(() => draftTick(R), 1000); roomInfo(R);
}
function draftLock(R, p, hero) {
  if (!p.own.includes(hero) || takenBy(R, hero, p) || banned(R, p, hero)) return false;
  p.hero = hero; p.picked = true;
  R.players.forEach(q => { if (!q.picked && q.hero === hero) q.hero = q.own.find(k => !takenBy(R, k, q) && !banned(R, q, k)) || q.hero; });
  return true;
}
function draftNext(R) {
  R.draft.i++;
  while (R.draft.i < R.draft.order.length && !R.players.some(q => q.id === R.draft.order[R.draft.i])) R.draft.i++;
  R.draft.dl = Date.now() + DRAFT_MS;
  if (R.draft.i >= R.draft.order.length) { clearInterval(R.dtick); R.draftDone = true; R.draft = null; return startRoom(R); }
  roomInfo(R);
}
function draftTick(R) {
  if (!R.draft) return clearInterval(R.dtick);
  const p = R.players.find(q => q.id === R.draft.order[R.draft.i]);
  if (!p) return draftNext(R);
  if (Date.now() < R.draft.dl) return roomInfo(R);
  if (!draftLock(R, p, p.hero)) { const k = p.own.find(x => !takenBy(R, x, p) && !banned(R, p, x)); if (k) draftLock(R, p, k); else p.picked = true; }
  draftNext(R);
}
function startRoom(R) {
  if (R.started || R.draft) return;
  if (!R.draftDone && (R.mode === 'classic' || R.mode === 'rank') && R.players.length >= 2) return beginDraft(R);
  R.started = true; clearInterval(R.tick); R.rec = []; R.specs = [];
  const used = new Set(R.players.map(p => p.hero)), slots = [];
  for (let t = 0; t < 2; t++) {
    R.players.filter(p => p.team === t).slice(0, 3).forEach(p => slots.push({ team: t, key: p.hero, pid: p.id, name: p.name, spell: p.spell, emb: p.emb, tal: p.tal, skin: p.skin }));
    while (slots.filter(s => s.team === t).length < 3) {
      const free = KEYS.filter(k => !used.has(k) && !(R.ban && (R.ban[0] === k || R.ban[1] === k))), k = free[rnd(free.length)]; used.add(k); slots.push({ team: t, key: k });
    }
  }
  if (R.mode === 'chaos') { const pool = KEYS.slice().sort(() => rnd(2) - 0.5); slots.forEach(s => { s.key = pool.pop(); }); }
  R.keys = {}; R.players.forEach(p => { if (p.key) R.keys[p.id] = p.key; });
  R.hn = R.players.length; /* живых игроков на старте: рейтинг и штрафы только если их хотя бы двое (иначе рейтинг копится боями с ботами) */
  const S = R.sim = mkSim(rnd, noStore); S.initRoom(slots, R.mode || 'classic');
  R.players.forEach(p => { const u = S.G().hero.find(x => x.pid === p.id); if (u) send(p.ws, { t: 'start', me: u.i, team: p.team, mode: R.mode || 'classic' }); });
  R.players.forEach(p => { p.act = Date.now(); });
  let last = Date.now(), acc = 0, n = 0; const DT = 1000 / 60;
  R.timer = setInterval(() => { try {
    const now = Date.now(); acc = Math.min(acc + now - last, 250); last = now;
    while (acc >= DT) {
      acc -= DT; S.step(); n++;
      if (n % 600 === 0) R.players.forEach(p => { if (p.key && Date.now() - p.act > 90000) { const u = S.G().hero.find(x => x.pid === p.id); if (u && u.human) { u.human = false; if (!p.afk) { p.afk = 1; if (R.mode === 'rank' && R.hn >= 2) ACC.penalty(p.key).catch(() => {}); send(p.ws, { t: 'afk' }); } } } });
      if (n % 3 === 0 || S.G().over) { const m = JSON.stringify(S.snap()); R.players.concat(R.specs.map(w => ({ ws: w }))).forEach(p => { try { if (p.ws.readyState === 1) p.ws.send(m); } catch (e) {} }); if (n % 9 === 0 || S.G().over) { R.rec.push(m); if (R.rec.length > 600) R.rec.shift(); } }
      if (S.G().over) { clearInterval(R.timer); setTimeout(() => { if (rooms.get(R.code) === R) rooms.delete(R.code); }, 600000); award(R); break; }
    }
  } catch (e) {
    console.log('sim', e && e.stack || e); R.errs = (R.errs | 0) + 1;
    if (R.errs > 20) { clearInterval(R.timer); R.players.forEach(p => send(p.ws, { t: 'err', m: 'Ошибка в бою, комната закрыта' })); if (rooms.get(R.code) === R) rooms.delete(R.code); }
  } }, 10);
}
function award(R) {
  const G = R.sim.G();
  R.players.forEach(p => {
    const u = G.hero.find(x => x.pid === p.id); if (!u || !p.key) return;
    const win = G.over === (u.team ? 2 : 1), gain = (win ? 300 : 100) + (u.kills || 0) * 20 + (G.twk[u.team] || 0) * 30 + (u.bossK || 0) * 100;
    ACC.grant(p.key, gain, win, { hero: u.key, k: u.kills || 0, d: u.deaths || 0, on: 1, rk: R.mode === 'rank' && R.hn >= 2 ? 1 : 0, md: R.mode || 'classic' }).then(sv => { if (sv) send(p.ws, { t: 'reward', gain, save: sv }); }).catch(() => {});
  });
}
function closeIfEmpty(R) {
  if (R.players.length || !rooms.has(R.code)) return;
  if (R.started && R.sim && !R.sim.G().over && R.gone && Object.keys(R.gone).length) return;
  clearInterval(R.timer); clearInterval(R.tick); clearInterval(R.dtick); rooms.delete(R.code);
}
function drop(ws) {
  if (ws.S) { if (ws.R && ws.R.specs) ws.R.specs = ws.R.specs.filter(x => x !== ws); ws.R = null; return; }
  const R = ws.R, p = ws.P; if (!R || !p) return;
  R.players = R.players.filter(q => q !== p); ws.R = ws.P = null;
  if (R.started) {
    const u = R.sim.G().hero.find(x => x.pid === p.id); if (u) u.human = false;
    if (p.key && !R.sim.G().over && !p.afk) {
      R.gone = R.gone || {}; R.gone[p.key] = p; clearTimeout(p.penT);
      p.penT = setTimeout(() => { if (R.gone && R.gone[p.key] === p) { delete R.gone[p.key]; if (R.mode === 'rank' && R.hn >= 2) ACC.penalty(p.key).catch(() => {}); closeIfEmpty(R); } }, 120000);
    }
  }
  /* бой идёт, а все вышли: комната живёт, пока кто-то может вернуться (иначе у одиночного игрока обрыв связи = потерянный матч) */
  if (!R.players.length) { closeIfEmpty(R); return; }
  if (R.host === p) R.host = R.players[0];
  if (!R.started) roomInfo(R);
}

const app = express();
app.set('trust proxy', 1);
/* og:image и og:url должны быть абсолютными, иначе Discord и Telegram не покажут картинку в превью ссылки */
const page = (req, res) => { const o = req.protocol + '://' + req.get('host'); res.type('html').send(HTML.replace('<head>', '<head><meta name="arena-server" content="1"><meta property="og:url" content="' + o.replace(/[^\w:\/.\-]/g, '') + '/">').replace('content="/og-image.png"', 'content="' + o.replace(/[^\w:\/.\-]/g, '') + '/og-image.png"')); };
app.get('/health', (req, res) => res.json({ ok: true, game: 'arena', rooms: rooms.size }));
app.get('/', page); app.get('/index.html', page);
if (PUB !== __dirname) app.use(express.static(PUB, { index: false }));
app.use(express.json({ limit: '4kb' }));
const hits = new Map();
/* За прокси Render req.ip у всех одинаковый, поэтому берём настоящий адрес из заголовков: Cloudflare, иначе последний в X-Forwarded-For */
const ipOf = req => String(req.get('cf-connecting-ip') || String(req.get('x-forwarded-for') || '').split(',').pop().trim() || req.ip || '').slice(0, 64);
const limited = (req, n) => { const k = ipOf(req) + req.path, t = Date.now(), a = (hits.get(k) || []).filter(x => t - x < 60000); a.push(t); hits.set(k, a); return a.length > n; };
setInterval(() => hits.clear(), 600000);
const bearer = req => String(req.headers.authorization || '').replace(/^Bearer /, '');
const wrap = f => (req, res) => Promise.resolve(f(req, res)).catch(e => { console.log('api', e.message); res.status(500).json({ err: 'Ошибка сервера, попробуйте ещё раз' }); });
app.post('/api/auth', wrap(async (req, res) => {
  if (limited(req, 20)) return res.status(429).json({ err: 'Слишком много попыток, подождите минуту' });
  const b = req.body || {}; res.json(await ACC.auth(b.mode === 'reg' ? 'reg' : 'login', b.name, b.pass, ipOf(req)));
}));
app.get('/api/me', wrap(async (req, res) => { const m = await ACC.me(bearer(req)); res.json(m ? { save: ACC.pub(m.acc), name: m.acc.disp } : { err: 'auth' }); }));
app.get('/api/founders', wrap(async (req, res) => res.json({ left: await ACC.foundersLeft(), total: ACC.FOUNDERS, bonus: ACC.FOUNDER_BONUS })));
app.get('/api/top', wrap(async (req, res) => res.json({ top: await ACC.top() })));
app.get('/api/social', wrap(async (req, res) => limited(req, 40) ? res.status(429).json({ err: 'Слишком часто' }) : res.json(await SOC.get(bearer(req)))));
app.post('/api/friend', wrap(async (req, res) => { if (limited(req, 40)) return res.status(429).json({ err: 'Слишком часто' }); const b = req.body || {}; res.json(await SOC.act(bearer(req), String(b.op), b.name)); }));
app.post('/api/report', wrap(async (req, res) => { if (limited(req, 20)) return res.status(429).json({ err: 'Слишком часто' }); const b = req.body || {}; res.json(await SOC.report(bearer(req), b.name, String(b.reason), b.text)); }));
app.post('/api/claim', wrap(async (req, res) => { if (limited(req, 60)) return res.status(429).json({ err: 'Слишком часто' }); res.json(await ACC.claim(bearer(req), String((req.body || {}).id || ''))); }));
app.post('/api/chest', wrap(async (req, res) => { if (limited(req, 30)) return res.status(429).json({ err: 'Слишком часто' }); res.json(await ACC.chest(bearer(req))); }));
app.post('/api/emblem', wrap(async (req, res) => { if (limited(req, 60)) return res.status(429).json({ err: 'Слишком часто' }); res.json(await ACC.emblem(bearer(req), String((req.body || {}).k || ''))); }));
app.post('/api/talent', wrap(async (req, res) => { if (limited(req, 60)) return res.status(429).json({ err: 'Слишком часто' }); const b = req.body || {}; res.json(await ACC.talent(bearer(req), +b.t, +b.i)); }));
/* ---- кланы ---- */
const CMAX = 30, ckey = n => 'clan:' + ACC.keyOf(n);
async function clanView(m) {
  const s = m.acc.save, out = { cry: s.cry };
  if (s.clan) {
    const c = await ACC.get(s.clan);
    if (c && c.members && c.members.includes(m.key)) {
      const mem = []; for (const k of c.members) { const a = await ACC.get(k); if (a && a.save) mem.push({ n: a.disp, rp: a.save.rp | 0, o: k === c.owner }); }
      mem.sort((a, b) => (b.o - a.o) || (b.rp - a.rp)); out.mine = { name: c.disp, owner: c.owner === m.key, members: mem, rp: mem.reduce((x, y) => x + y.rp, 0) }; return out;
    }
    delete s.clan; await ACC.put(m.key, m.acc);
  }
  out.list = (await ACC.list('clan:', 100)).filter(x => x.data && x.data.members).map(x => ({ n: x.data.disp, c: x.data.members.length, max: CMAX })).sort((a, b) => b.c - a.c).slice(0, 30);
  return out;
}
app.get('/api/clan', wrap(async (req, res) => { if (limited(req, 40)) return res.status(429).json({ err: 'Слишком часто' }); const m = await ACC.me(bearer(req)); if (!m) return res.json({ err: 'auth' }); res.json(await clanView(m)); }));
app.post('/api/clan', wrap(async (req, res) => {
  if (limited(req, 30)) return res.status(429).json({ err: 'Слишком часто' });
  const m = await ACC.me(bearer(req)); if (!m) return res.json({ err: 'auth' });
  const b = req.body || {}, s = m.acc.save, op = b.op;
  const name = String(b.name || '').trim().replace(/\s+/g, ' ').replace(/[<>&"'\\\/:]/g, '').slice(0, 14);
  if (op === 'create') {
    if (s.clan) return res.json({ err: 'Вы уже в клане' }); if (name.length < 3) return res.json({ err: 'Название: от 3 до 14 символов' });
    if (s.cry < 300) return res.json({ err: 'Создание клана стоит 300 кристаллов' }); const k = ckey(name); if (await ACC.get(k)) return res.json({ err: 'Такое название занято' });
    s.cry -= 300; s.clan = k; await ACC.put(k, { disp: name, owner: m.key, members: [m.key], created: Date.now() }); await ACC.put(m.key, m.acc);
  } else if (op === 'join') {
    if (s.clan) return res.json({ err: 'Вы уже в клане' }); const k = ckey(name), c = await ACC.get(k);
    if (!c || !c.members) return res.json({ err: 'Клан не найден' }); if (c.members.length >= CMAX) return res.json({ err: 'Клан заполнен' });
    c.members.push(m.key); s.clan = k; await ACC.put(k, c); await ACC.put(m.key, m.acc);
  } else if (op === 'leave') {
    const c = s.clan && await ACC.get(s.clan);
    if (c && c.members) { c.members = c.members.filter(x => x !== m.key); if (c.owner === m.key && c.members.length) c.owner = c.members[0]; if (c.members.length) await ACC.put(s.clan, c); else await ACC.put(s.clan, { disp: c.disp, dead: 1, members: [] }); }
    delete s.clan; await ACC.put(m.key, m.acc);
  } else return res.json({ err: 'Неизвестное действие' });
  res.json(await clanView(m));
}));
/* ---- приглашения друзей в комнату ---- */
const INV = new Map();
app.post('/api/invite', wrap(async (req, res) => {
  if (limited(req, 30)) return res.status(429).json({ err: 'Слишком часто' });
  const m = await ACC.me(bearer(req)); if (!m) return res.json({ err: 'auth' });
  const b = req.body || {}, tk = ACC.keyOf(b.to), R = rooms.get(String(b.code || '').toUpperCase());
  if (!R || R.started || !R.players.some(p => p.key === m.key)) return res.json({ err: 'Вы не в комнате' });
  if (!((m.acc.soc && m.acc.soc.fr) || []).includes(tk)) return res.json({ err: 'Приглашать можно только друзей' });
  const L = (INV.get(tk) || []).filter(x => Date.now() - x.at < 300000 && x.from !== m.acc.disp); L.push({ from: m.acc.disp, code: R.code, at: Date.now() }); INV.set(tk, L.slice(-5)); res.json({ ok: 1 });
}));
app.get('/api/invites', wrap(async (req, res) => {
  if (limited(req, 60)) return res.status(429).json({ err: 'Слишком часто' });
  const m = await ACC.me(bearer(req)); if (!m) return res.json({ list: [] });
  const L = (INV.get(m.key) || []).filter(x => { const R = rooms.get(x.code); return Date.now() - x.at < 300000 && R && !R.started; }); INV.set(m.key, L); res.json({ list: L.map(x => ({ from: x.from, code: x.code })) });
}));
app.post('/api/skin', wrap(async (req, res) => { if (limited(req, 60)) return res.status(429).json({ err: 'Слишком часто' }); const b = req.body || {}; res.json(await ACC.skin(bearer(req), String(b.op), +b.i, SKIN_PRICES)); }));
app.post('/api/pass', wrap(async (req, res) => { if (limited(req, 60)) return res.status(429).json({ err: 'Слишком часто' }); res.json(await ACC.pass(bearer(req), +((req.body || {}).lv))); }));
app.get('/api/tourney', wrap(async (req, res) => limited(req, 30) ? res.status(429).json({ err: 'Слишком часто' }) : res.json(await ACC.tourney(bearer(req)))));
app.post('/api/tourney', wrap(async (req, res) => limited(req, 20) ? res.status(429).json({ err: 'Слишком часто' }) : res.json(await ACC.tourneyClaim(bearer(req)))));
app.get('/api/live', wrap(async (req, res) => {
  const m = await ACC.me(bearer(req)); if (!m) return res.status(401).json({ err: 'auth' });
  const list = []; rooms.forEach(R => { if (R.pub && R.started && R.sim && !R.sim.G().over) list.push({ code: R.code, mode: R.mode || 'classic', min: Math.floor(R.sim.G().t / 3600), names: R.players.map(p => p.name), watch: R.specs.length }); });
  res.json({ list: list.slice(0, 20) });
}));
app.get('/api/active', wrap(async (req, res) => { const m = await ACC.me(bearer(req)); if (!m) return res.json({}); for (const Q of rooms.values()) if (Q.started && Q.gone && Q.gone[m.key] && Q.sim && !Q.sim.G().over) return res.json({ code: Q.code }); res.json({}); }));
app.post('/api/season', wrap(async (req, res) => limited(req, 20) ? res.status(429).json({ err: 'Слишком часто' }) : res.json(await ACC.seasonClaim(bearer(req)))));
app.post('/api/ach', wrap(async (req, res) => limited(req, 40) ? res.status(429).json({ err: 'Слишком часто' }) : res.json(await ACC.ach(bearer(req), String((req.body || {}).id || '')))));
app.post('/api/wheel', wrap(async (req, res) => limited(req, 20) ? res.status(429).json({ err: 'Слишком часто' }) : res.json(await ACC.wheel(bearer(req)))));
app.get('/api/raid', wrap(async (req, res) => limited(req, 40) ? res.status(429).json({ err: 'Слишком часто' }) : res.json(await ACC.raidView(bearer(req)))));
app.post('/api/raid', wrap(async (req, res) => limited(req, 30) ? res.status(429).json({ err: 'Слишком часто' }) : res.json(await ACC.raidClaim(bearer(req), String((req.body || {}).id || '')))));
app.post('/api/passwd', wrap(async (req, res) => { if (limited(req, 10)) return res.status(429).json({ err: 'Слишком часто' }); const b = req.body || {}; res.json(await ACC.changePass(bearer(req), b.old, b.pass)); }));
app.post('/api/delete', wrap(async (req, res) => {
  if (limited(req, 5)) return res.status(429).json({ err: 'Слишком часто' });
  const m = await ACC.me(bearer(req)); if (!m) return res.json({ err: 'auth' });
  /* пароль проверяем до выхода из клана, чтобы чужой токен не мог вытолкнуть игрока из клана */
  const pw = String((req.body || {}).pass || ''); const chk = await ACC.deleteAcc(bearer(req), pw); if (!chk.ok) return res.json(chk);
  const k = m.acc.save && m.acc.save.clan, c = k && await ACC.get(k);
  if (c && c.members) { c.members = c.members.filter(x => x !== m.key); if (c.owner === m.key && c.members.length) c.owner = c.members[0]; await ACC.put(k, c.members.length ? c : { disp: c.disp, dead: 1, members: [] }); }
  res.json({ ok: 1 });
}));
app.post('/api/buy', wrap(async (req, res) => { if (limited(req, 60)) return res.status(429).json({ err: 'Слишком часто' }); res.json(await ACC.buy(bearer(req), String((req.body || {}).hero))); }));
/* ---- панель жалоб: работает только если на сервере задан ADMIN_KEY ---- */
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const adminOk = req => { const k = String(req.get('x-admin-key') || (req.body && req.body.key) || ''); return ADMIN_KEY.length >= 8 && k.length === ADMIN_KEY.length && require('crypto').timingSafeEqual(Buffer.from(k), Buffer.from(ADMIN_KEY)); };
app.get('/api/admin/reports', wrap(async (req, res) => {
  if (limited(req, 30)) return res.status(429).json({ err: 'Слишком часто' });
  if (!adminOk(req)) return res.status(403).json({ err: 'Неверный ключ' });
  const rows = (await ACC.list('rep/', 100)).map(x => Object.assign({ id: x.key }, x.data));
  const out = [];
  for (const r of rows) { const t = await ACC.get(ACC.keyOf(r.target)); out.push(Object.assign(r, { muted: !!(t && t.muteUntil > Date.now()) })); }
  res.json({ reports: out.sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || b.at - a.at) });
}));
app.post('/api/admin/act', wrap(async (req, res) => {
  if (limited(req, 60)) return res.status(429).json({ err: 'Слишком часто' });
  if (!adminOk(req)) return res.status(403).json({ err: 'Неверный ключ' });
  const b = req.body || {}, id = String(b.id || ''); if (!id.startsWith('rep/')) return res.json({ err: 'Нет такой жалобы' });
  const r = await ACC.get(id); if (!r) return res.json({ err: 'Нет такой жалобы' });
  if (b.op === 'resolve') { r.status = 'done'; await ACC.put(id, r); return res.json({ ok: 1 }); }
  if (b.op === 'mute' || b.op === 'unmute') {
    const k = ACC.keyOf(r.target), t = await ACC.get(k); if (!t) return res.json({ err: 'Игрок не найден' });
    const mins = Math.max(1, Math.min(43200, Math.floor(+b.minutes || 60)));
    t.muteUntil = b.op === 'mute' ? Date.now() + mins * 60000 : 0; await ACC.put(k, t);
    rooms.forEach(R => R.players.forEach(p => { if (p.key === k) p.mute = t.muteUntil; }));
    if (b.op === 'mute') { r.status = 'done'; await ACC.put(id, r); }
    return res.json({ ok: 1 });
  }
  res.json({ err: 'Неизвестное действие' });
}));
app.get('/api/admin/stats', wrap(async (req, res) => {
  if (limited(req, 30)) return res.status(429).json({ err: 'Слишком часто' });
  if (!adminOk(req)) return res.status(403).json({ err: 'Неверный ключ' });
  let pl = 0, ro = 0, live = 0; rooms.forEach(R => { ro++; if (R.started) live++; pl += R.players.length; });
  const all = (await ACC.list('', 1000)).filter(x => x.data && x.data.save && x.data.disp);
  res.json({ accounts: all.length, rooms: ro, live, online: pl, games: all.reduce((a, x) => a + (x.data.save.games | 0), 0) });
}));
app.post('/api/admin/player', wrap(async (req, res) => {
  if (limited(req, 60)) return res.status(429).json({ err: 'Слишком часто' });
  if (!adminOk(req)) return res.status(403).json({ err: 'Неверный ключ' });
  const b = req.body || {}, k = ACC.keyOf(b.name), a = k.length >= 3 ? await ACC.get(k) : null; if (a && a.deleted) return res.json({ err: 'Аккаунт удалён игроком' });
  if (!a || !a.save) return res.json({ err: 'Игрок не найден' });
  const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(+v || 0)));
  if (b.op === 'cry') a.save.cry = Math.max(0, (a.save.cry | 0) + num(b.v, -100000, 100000));
  else if (b.op === 'rp') a.save.rp = num(b.v, 0, 5000);
  else if (b.op === 'cryset') a.save.cry = num(b.v, 0, 10000000);
  else if (b.op === 'hero') { if (!KEYS.includes(String(b.v))) return res.json({ err: 'Нет такого героя' }); a.save.own = Array.from(new Set((a.save.own || []).concat([String(b.v)]))); }
  else if (b.op === 'reset') a.save = { cry: 0, own: ['tarn'], games: 0, wins: 0, rp: 0, hist: [] };
  else if (b.op === 'ban') { a.banned = true; rooms.forEach(R => R.players.forEach(p => { if (p.key === k) try { p.ws.close(); } catch (e) {} })); }
  else if (b.op === 'unban') a.banned = false;
  else if (b.op === 'mute') a.muteUntil = Date.now() + num(b.v, 1, 43200) * 60000;
  else if (b.op === 'unmute') a.muteUntil = 0;
  else if (b.op) return res.json({ err: 'Неизвестное действие' });
  if (b.op) { await ACC.put(k, a); rooms.forEach(R => R.players.forEach(p => { if (p.key === k) p.mute = a.muteUntil || 0; })); }
  res.json({ p: { name: a.disp, cry: a.save.cry | 0, rp: a.save.rp | 0, games: a.save.games | 0, wins: a.save.wins | 0, own: (a.save.own || []).length, muted: !!(a.muteUntil > Date.now()), banned: !!a.banned } });
}));
app.get('/admin', (req, res) => res.type('html').send(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Жалобы Арены</title>
<style>body{font:15px system-ui;background:#111820;color:#eee;margin:0;padding:12px}input,button{font:inherit;padding:10px;border-radius:10px;border:1px solid #456;background:#1c2733;color:#fff}button{cursor:pointer}.c{background:#1c2733;border-radius:12px;padding:12px;margin:10px 0}.d{opacity:.5}small{color:#9ab}</style>
<h2>Админ Арены</h2><input id=k type=password placeholder="Ключ" style="width:60%"> <button id=go>Показать</button>
<div class=c id=st></div><div class=c><b>Игрок</b><br><input id=pn placeholder="Имя" style="width:50%"> <button id=pf>Найти</button><div id=pi></div></div><h3>Жалобы</h3><div id=o></div>
<script>
var K=document.getElementById('k'),O=document.getElementById('o');try{K.value=sessionStorage.getItem('ak')||''}catch(e){}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
var RS={abuse:'Оскорбления',cheat:'Читы',afk:'Бездействие',spam:'Спам',other:'Другое'};
function act(id,op,m){fetch('/api/admin/act',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:K.value,id:id,op:op,minutes:m})}).then(function(r){return r.json()}).then(function(d){if(d.err)alert(d.err);load()})}
function load(){try{sessionStorage.setItem('ak',K.value)}catch(e){}fetch('/api/admin/reports',{headers:{'x-admin-key':K.value}}).then(function(r){return r.json()}).then(function(d){
 if(d.err){O.textContent=d.err;return}
 O.innerHTML=d.reports.length?'':'<p>Жалоб нет.</p>';
 d.reports.forEach(function(r){var e=document.createElement('div');e.className='c'+(r.status==='open'?'':' d');
  e.innerHTML='<b>'+esc(r.target)+'</b> '+(r.muted?'🔇':'')+' <small>от '+esc(r.from)+' · '+esc(RS[r.reason]||r.reason)+' · '+new Date(r.at).toLocaleString('ru')+'</small><p>'+esc(r.text||'без текста')+'</p>';
  if(r.status==='open'){[['Мут 1 ч',60],['Мут 24 ч',1440],['Мут 7 дн',10080]].forEach(function(x){var b=document.createElement('button');b.textContent=x[0];b.onclick=function(){act(r.id,'mute',x[1])};e.appendChild(b);e.appendChild(document.createTextNode(' '))});
   var b2=document.createElement('button');b2.textContent='Закрыть';b2.onclick=function(){act(r.id,'resolve')};e.appendChild(b2)}
  if(r.muted){var b3=document.createElement('button');b3.textContent='Снять мут';b3.onclick=function(){act(r.id,'unmute')};e.appendChild(b3)}
  O.appendChild(e)})})}
function pcall(op,v){fetch('/api/admin/player',{method:'POST',headers:{'Content-Type':'application/json','x-admin-key':K.value},body:JSON.stringify({name:document.getElementById('pn').value,op:op,v:v})}).then(function(r){return r.json()}).then(function(d){var I=document.getElementById('pi');if(d.err){I.textContent=d.err;return}var p=d.p;I.innerHTML='<p><b>'+esc(p.name)+'</b> '+(p.muted?'🔇':'')+(p.banned?' ⛔ ЗАБАНЕН':'')+'<br>💎 '+p.cry+' · очки '+p.rp+' · боёв '+p.games+' · побед '+p.wins+' · героев '+(p.own+1)+'</p>';
 [['Выдать 💎…',function(){var v=prompt('Сколько кристаллов выдать (можно минус)');if(v)pcall('cry',v)}],['Задать 💎…',function(){var v=prompt('Сколько кристаллов будет');if(v!==null)pcall('cryset',v)}],['Выдать героя…',function(){var v=prompt('Ключ героя: tarn vaira niki elmira drake liora kassi borok sayra mordan');if(v)pcall('hero',v)}],['БАН',function(){if(confirm('Забанить?'))pcall('ban')}],['Разбан',function(){pcall('unban')}],['Обнулить',function(){if(confirm('Обнулить весь прогресс?'))pcall('reset')}],['Очки…',function(){var v=prompt('Новые очки (0-5000)');if(v!==null)pcall('rp',v)}],['Мут 24 ч',function(){pcall('mute',1440)}],['Снять мут',function(){pcall('unmute')}]].forEach(function(x){var b=document.createElement('button');b.textContent=x[0];b.onclick=x[1];I.appendChild(b);I.appendChild(document.createTextNode(' '))})})}
function stats(){fetch('/api/admin/stats',{headers:{'x-admin-key':K.value}}).then(function(r){return r.json()}).then(function(d){document.getElementById('st').innerHTML=d.err?'':'Аккаунтов: <b>'+d.accounts+'</b> · онлайн: <b>'+d.online+'</b> · комнат: <b>'+d.rooms+'</b> (в бою '+d.live+') · боёв всего: <b>'+d.games+'</b>'})}
document.getElementById('pf').onclick=function(){pcall()};
document.getElementById('go').onclick=function(){load();stats()};if(K.value){load();stats()}
</script>`));
app.post('/api/reward', wrap(async (req, res) => { if (limited(req, 30)) return res.status(429).json({ err: 'Слишком часто' }); const b = req.body || {}; res.json(await ACC.reward(bearer(req), b.gain, !!b.win, { hero: b.hero, k: b.k, d: b.d })); }));
const server = http.createServer(app), wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', ws => {
  ws.alive = true; ws.on('pong', () => { ws.alive = true; });
  let rc = 0, rt = Date.now();
  ws.on('message', raw => {
    if (Date.now() - rt > 1000) { rt = Date.now(); rc = 0; } if (++rc > 150) return; if (raw.length > 2000) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'rtt') return send(ws, { t: 'rtt', c: +m.c || 0 });
    if ((m.t === 'create' || m.t === 'join' || m.t === 'quick' || m.t === 'rejoin' || m.t === 'spec') && !ws.R) {
      ACC.me(m.token).then(a => { if (!a) return send(ws, { t: 'err', m: 'Войдите в аккаунт', auth: 1 }); if (ws.R) return; m._acc = a; safeHandle(ws, m); }).catch(() => send(ws, { t: 'err', m: 'Ошибка сервера' }));
      return;
    }
    safeHandle(ws, m);
  });
  ws.on('close', () => drop(ws)); ws.on('error', () => {});
});
/* один аккаунт — одно место: лобби на другом устройстве заменяем, идущий бой — только вернуться в него */
function claim(ws, A) {
  const busy = () => send(ws, { t: 'err', m: 'У вас идёт бой. Вернитесь в него кнопкой на главном экране' });
  for (const Q of rooms.values()) {
    const live = Q.started && Q.sim && !Q.sim.G().over;
    if (live && Q.gone && Q.gone[A.key]) { busy(); return false; }
    const p = Q.players.find(x => x.key === A.key); if (!p) continue;
    if (live) { busy(); return false; }
    if (!Q.started && p.ws !== ws) { const o = p.ws; drop(o); try { o.close(); } catch (e) {} }
  }
  return true;
}
function safeHandle(ws, m) { try { handle(ws, m); } catch (e) { console.log('handle', m && m.t, e && e.stack || e); } }
function handle(ws, m) {
  {
    let R = ws.R;
    if (ws.S) return;
    if (!R && m._acc && (m.t === 'create' || m.t === 'join' || m.t === 'quick') && !claim(ws, m._acc)) return;
    if (m.t === 'create' && !R) { R = { code: newCode(), players: [], host: null, started: false, mode: modeOf(m.mode) }; rooms.set(R.code, R); addPlayer(R, ws, m); roomInfo(R); }
    else if (m.t === 'quick' && !R) {
      const qm = modeOf(m.mode); let Q = [...rooms.values()].find(r => r.pub && !r.started && !r.draft && r.players.length < 6 && (r.mode || 'classic') === qm && (qm !== 'rank' || Math.abs(r.players.reduce((a, q) => a + q.rp, 0) / r.players.length - ((m._acc.acc.save.rp) | 0)) <= 300));
      if (!Q) {
        Q = { code: newCode(), players: [], host: null, started: false, pub: true, mode: qm, startAt: Date.now() + 60000 }; rooms.set(Q.code, Q);
        Q.tick = setInterval(() => {
          if (Q.started) return clearInterval(Q.tick);
          if (Date.now() >= Q.startAt || Q.players.length >= 6) { clearInterval(Q.tick); if (Q.players.length) startRoom(Q); } else roomInfo(Q);
        }, 1000);
      }
      addPlayer(Q, ws, m); roomInfo(Q);
    }
    else if (m.t === 'spec' && !R) {
      const J = rooms.get(String(m.code || '').toUpperCase());
      if (!J || !J.pub || !J.started || !J.sim || J.sim.G().over) return send(ws, { t: 'err', m: 'Бой не найден или уже закончился' });
      if (J.specs.length >= 20) return send(ws, { t: 'err', m: 'Слишком много зрителей' });
      const h0 = J.sim.G().hero.find(x => x.human) || J.sim.G().hero[0];
      ws.R = J; ws.S = 1; J.specs.push(ws); send(ws, { t: 'start', me: h0.i, team: 0, spec: 1 });
    }
    else if (m.t === 'rejoin' && !R) {
      const A = m._acc; let found = null, live = null;
      for (const Q of rooms.values()) {
        if (!Q.started || !Q.sim || Q.sim.G().over) continue;
        if (Q.gone && Q.gone[A.key]) { found = Q; break; }
        if (Q.players.some(p => p.key === A.key)) live = Q;
      }
      if (!found && live) { /* старое соединение ещё не отвалилось (смена сети): забираем героя на новое */
        const p = live.players.find(x => x.key === A.key), old = p.ws; old.R = old.P = null; try { old.close(); } catch (e) {}
        p.ws = ws; p.act = Date.now(); p.afk = 0; ws.P = p; ws.R = live;
        const u = live.sim.G().hero.find(x => x.pid === p.id); if (u) { u.human = true; send(ws, { t: 'start', me: u.i, team: p.team, mode: live.mode || 'classic' }); }
        return;
      }
      if (!found) return send(ws, { t: 'err', m: 'Матч уже закончился' });
      const p = found.gone[A.key]; delete found.gone[A.key]; clearTimeout(p.penT); p.ws = ws; p.act = Date.now(); p.afk = 0; ws.P = p; ws.R = found; found.players.push(p);
      const u = found.sim.G().hero.find(x => x.pid === p.id); if (u) { u.human = true; send(ws, { t: 'start', me: u.i, team: p.team, mode: found.mode || 'classic' }); }
    }
    else if (m.t === 'join' && !R) {
      const J = rooms.get(String(m.code || '').toUpperCase());
      if (!J) return send(ws, { t: 'err', m: 'Комната не найдена' });
      if (J.started || J.draft) return send(ws, { t: 'err', m: 'Бой уже идёт' });
      if (J.players.length >= 6) return send(ws, { t: 'err', m: 'Комната полна' });
      addPlayer(J, ws, m); roomInfo(J);
    } else if (!R) return;
    else if (m.t === 'chat') {
      const p = ws.P, now = Date.now(), text = cleanChat(m.m);
      if (!text || now - p.lastChat < 1200) return;
      if (p.mute > now) return send(ws, { t: 'chat', n: '', m: 'Вам запрещено писать в чат.', sys: 1 });
      p.lastChat = now;
      R.players.forEach(q => { if (q === p || !q.bl.includes(p.key)) send(q.ws, { t: 'chat', n: p.name, m: text, team: p.team, me: q === p ? 1 : 0 }); });
    } else if (m.t === 'replay' && R.started && R.sim && R.sim.G().over && R.rec) {
      const p = ws.P, now = Date.now(); if (now - (p.lastRp || 0) < 15000) return; p.lastRp = now;
      try { if (ws.readyState === 1) ws.send('{"t":"replay","f":[' + R.rec.join(',') + ']}'); } catch (e) {}
    } else if (m.t === 'commend' && R.started && R.sim && R.sim.G().over) {
      const p = ws.P, G = R.sim.G(), me = G.hero.find(x => x.pid === p.id), tg = G.hero.find(x => x.i === (m.i | 0));
      R.cm = R.cm || {}; const done = R.cm[p.id] = R.cm[p.id] || new Set();
      if (!me || !tg || !tg.pid || tg.pid === p.id || tg.team !== me.team || done.has(tg.pid)) return;
      const key = (R.keys || {})[tg.pid]; if (!key) return;
      done.add(tg.pid); ACC.like(key).catch(() => {});
    } else if (m.t === 'ping' && R.started) {
      const p = ws.P, now = Date.now(); if (now - (p.lastPing || 0) < 1500) return;
      const u = R.sim.G().hero.find(x => x.pid === p.id); if (!u || u.dead || !['atk', 'ret', 'help', 'omw', 'care', 'wait', 'nice', 'ty', 'sorry', 'gg'].includes(m.k)) return;
      p.lastPing = now; R.players.forEach(q => { if (q.team === p.team) send(q.ws, { t: 'ping', n: p.name, k: m.k, x: u.x, y: u.y }); });
    } else if (!R.started) {
      if (R.draft) { const p = ws.P; if (m.t === 'pick' && R.draft.order[R.draft.i] === p.id && draftLock(R, p, String(m.hero))) draftNext(R); return; }
      if (m.t === 'ban' && (m.hero === null || KEYS.includes(m.hero))) {
        R.ban = R.ban || [null, null]; const t = ws.P.team; R.ban[t] = m.hero || null;
        R.players.forEach(q => { if (q.team !== t && q.hero === R.ban[t]) q.hero = q.own.find(k => k !== R.ban[t] && !R.players.some(z => z !== q && z.team === q.team && z.hero === k)) || 'tarn'; });
        roomInfo(R);
      }
      else if (m.t === 'hero' && ws.P.own.includes(m.hero)) { if (R.ban && R.ban[1 - ws.P.team] === m.hero) return; if (!R.players.some(q => q !== ws.P && q.team === ws.P.team && q.hero === m.hero)) { ws.P.hero = m.hero; roomInfo(R); } }
      else if (m.t === 'team' && (m.team === 0 || m.team === 1) && humans(R, m.team) < 3) { ws.P.team = m.team; roomInfo(R); }
      else if (m.t === 'start' && R.host === ws.P) startRoom(R);
    } else {
      const S = R.sim, u = S.G().hero.find(x => x.pid === ws.P.id); if (!u || S.G().over) return;
      if (m.t === 'in') { if (Math.abs(+m.x) > 0.2 || Math.abs(+m.y) > 0.2 || m.a) ws.P.act = Date.now(); const c = v => Math.max(-1.5, Math.min(1.5, +v || 0)); u.inp = { x: c(m.x), y: c(m.y), a: m.a ? 1 : 0 }; }
      else if (!u.dead && m.t === 'skill' && m.i >= 0 && m.i < 3) { var ax = +m.ax, ay = +m.ay, am = Math.hypot(ax, ay); S.castSkill(u, m.i | 0, am > 0.1 && isFinite(am) ? { x: ax / am, y: ay / am } : undefined); }
      else if (m.t === 'surrender') {
        const Gs = S.G(); if (Gs.t < SUR_MIN) return; R.sur = R.sur || [new Set(), new Set()]; const t = u.team, fresh = !R.sur[t].has(ws.P.id); R.sur[t].add(ws.P.id);
        /* считаем только тех, кто сейчас в бою: голоса ушедших не в счёт */
        const mates = R.players.filter(q => q.team === t), votes = mates.filter(q => R.sur[t].has(q.id)).length, need = Math.floor(mates.length / 2) + 1;
        if (votes >= need) Gs.over = t === 0 ? 2 : 1;
        else if (fresh) mates.forEach(q => send(q.ws, { t: 'chat', n: '', m: ws.P.name + ' предлагает сдаться: ' + votes + ' из ' + need, sys: 1 }));
      }
      else if (m.t === 'heal') S.castSpell(u);
      else if (m.t === 'item') S.useItem(u);
      else if (!u.dead && m.t === 'recall') S.recall(u);
      else if (m.t === 'buy') { const it = S.ITEMS.find(x => x.id === m.id); if (it) S.buy(u, it); }
      else if (!u.dead && m.t === 'sell') S.sell(u, String(m.id));
    }
  }
}
setInterval(() => wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; try { ws.ping(); } catch (e) {} }), 25000);
server.listen(PORT, () => console.log('Арена: порт ' + PORT));
