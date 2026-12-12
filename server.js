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
  function initRoom(slots) {
    init(slots[0].key);
    G.u = G.u.filter(function (o) { return o.k !== 'h'; });
    var cnt = [0, 0], LN = [LANES[1], LANES[0], LANES[2]];
    G.hero = slots.map(function (s) {
      var u = mkHero(s.team, s.key, LN[cnt[s.team]++]);
      u.human = !!s.pid; u.pid = s.pid; u.pn = s.name || ''; u.inp = { x: 0, y: 0, a: 0 }; u.hcd = 0; return u;
    });
    G.u = G.u.concat(G.hero); G.P = null; G.live = true; assign();
  }
  function assign() { G.u.forEach(function (o) { if (!o.i) o.i = ++NID; }); }
  function healU(u) { if (!u.dead && !(u.hcd > 0)) { u.hp = Math.min(u.mhp, u.hp + u.mhp * 0.25); u.hcd = 1800; fx({ k: 'ring', x: u.x, y: u.y, r: 30, life: 18, c: '#2e9e6b' }); } }
  function step() {
    if (G.over) return;
    G.t++;
    G.open = [towersAlive(0) <= 3, towersAlive(1) <= 3];
    if (G.t % 60 === 0) G.hero.forEach(function (h) { h.gold += 2; });
    if (G.t % 600 === 30) spawnWave();
    if (G.t === BOSSP.turtle.at) spawnBoss('turtle'); if (G.t === BOSSP.lord.at) spawnBoss('lord');
    G.resp = G.resp.filter(function (r) { if (G.t >= r.t) { if (r.boss) spawnBoss(r.boss); else spawnCamp(r.c); return false; } return true; });
    G.hero.forEach(function (h) { if (h.hcd > 0) h.hcd--; });
    G.u.forEach(function (o) { if (o.atkt > 0) o.atkt--; if (o.hit > 0) o.hit--; });
    G.u.slice().forEach(act);
    G.u = G.u.filter(function (o) { return !o.gone; });
    assign();
  }
  function snap() {
    var u = G.u.map(function (o) {
      var d = { i: o.i, k: o.k, team: o.team, x: +o.x.toFixed(1), y: +o.y.toFixed(1), hp: Math.round(o.hp), mhp: o.mhp, r: o.r };
      if (o.atkt > 0) d.a = 1; if (o.hit > 0) d.ht = 1; if (o.slow > 0) d.slow = 1;
      if (o.k === 'h') Object.assign(d, { key: o.key, n: o.n, pn: o.pn, lvl: o.lvl, xp: Math.round(o.xp), buff: o.buff, dead: o.dead, rs: o.rs, kills: o.kills, deaths: o.deaths, gold: Math.floor(o.gold), cds: o.cds, hcd: o.hcd || 0, it: o.items, bossK: o.bossK || 0 });
      else if (o.k === 'm') { if (o.lord) d.lord = 1; }
      else if (o.k === 'tw') { d.cdt = o.cdt; d.cd = o.cd; }
      else if (o.k === 'n') d.c = { x: o.c.x, y: o.c.y, b: o.c.b, boss: o.c.boss };
      return d;
    });
    var ev = EV; EV = [];
    return { t: 's', T: G.t, tk: G.tk, twk: G.twk, open: G.open, o: G.over, u: u, ev: ev };
  }
  return { initRoom: initRoom, step: step, snap: snap, healU: healU, G: function () { return G; }, castSkill: castSkill, buy: buy, ITEMS: ITEMS, HEROES: HEROES };
`);
const noStore = { get: (k, d) => d, set() {} }, rnd = n => Math.floor(Math.random() * n);
const HERO_DEF = mkSim(rnd, noStore).HEROES, KEYS = Object.keys(HERO_DEF);
const ACC = require('./accounts')({ dir: __dirname, priceOf: k => (HERO_DEF[k] ? HERO_DEF[k].price || 0 : null) });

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

function roomInfo(R) {
  R.players.forEach(p => send(p.ws, { t: 'room', code: R.code, you: p.id, players: R.players.map(q => ({ id: q.id, name: q.name, hero: q.hero, team: q.team, host: q === R.host })), startIn: R.pub ? Math.max(0, Math.ceil((R.startAt - Date.now()) / 1000)) : undefined }));
}
function addPlayer(R, ws, m) {
  const A = m._acc, own = ['tarn'].concat(A.acc.save.own.filter(k => k !== 'tarn' && KEYS.includes(k)));
  const p = { id: ++PID, ws, key: A.key, bl: (A.acc.soc && A.acc.soc.bl) || [], mute: A.acc.muteUntil || 0, lastChat: 0, own, name: A.acc.disp, hero: own.includes(m.hero) ? m.hero : own[0] || KEYS[0], team: humans(R, 0) <= humans(R, 1) ? 0 : 1 };
  R.players.push(p); ws.P = p; ws.R = R; if (!R.host) R.host = p; return p;
}
function startRoom(R) {
  R.started = true; clearInterval(R.tick);
  const used = new Set(R.players.map(p => p.hero)), slots = [];
  for (let t = 0; t < 2; t++) {
    R.players.filter(p => p.team === t).slice(0, 3).forEach(p => slots.push({ team: t, key: p.hero, pid: p.id, name: p.name }));
    while (slots.filter(s => s.team === t).length < 3) {
      const free = KEYS.filter(k => !used.has(k)), k = free[rnd(free.length)]; used.add(k); slots.push({ team: t, key: k });
    }
  }
  const S = R.sim = mkSim(rnd, noStore); S.initRoom(slots);
  R.players.forEach(p => { const u = S.G().hero.find(x => x.pid === p.id); if (u) send(p.ws, { t: 'start', me: u.i, team: p.team }); });
  let last = Date.now(), acc = 0, n = 0; const DT = 1000 / 60;
  R.timer = setInterval(() => {
    const now = Date.now(); acc = Math.min(acc + now - last, 250); last = now;
    while (acc >= DT) {
      acc -= DT; S.step(); n++;
      if (n % 3 === 0 || S.G().over) { const m = JSON.stringify(S.snap()); R.players.forEach(p => { try { if (p.ws.readyState === 1) p.ws.send(m); } catch (e) {} }); }
      if (S.G().over) { clearInterval(R.timer); setTimeout(() => rooms.delete(R.code), 60000); award(R); break; }
    }
  }, 10);
}
function award(R) {
  const G = R.sim.G();
  R.players.forEach(p => {
    const u = G.hero.find(x => x.pid === p.id); if (!u || !p.key) return;
    const win = G.over === (u.team ? 2 : 1), gain = (win ? 300 : 100) + (u.kills || 0) * 20 + (G.twk[u.team] || 0) * 30 + (u.bossK || 0) * 100;
    ACC.grant(p.key, gain, win, { hero: u.key, k: u.kills || 0, d: u.deaths || 0, on: 1 }).then(sv => { if (sv) send(p.ws, { t: 'reward', gain, save: sv }); }).catch(() => {});
  });
}
function drop(ws) {
  const R = ws.R, p = ws.P; if (!R || !p) return;
  R.players = R.players.filter(q => q !== p); ws.R = ws.P = null;
  if (R.started) { const u = R.sim.G().hero.find(x => x.pid === p.id); if (u) u.human = false; }
  if (!R.players.length) { clearInterval(R.timer); clearInterval(R.tick); rooms.delete(R.code); return; }
  if (R.host === p) R.host = R.players[0];
  if (!R.started) roomInfo(R);
}

const app = express();
const page = (req, res) => res.type('html').send(HTML.replace('<head>', '<head><meta name="arena-server" content="1">'));
app.get('/health', (req, res) => res.json({ ok: true, game: 'arena', rooms: rooms.size }));
app.get('/', page); app.get('/index.html', page);
if (PUB !== __dirname) app.use(express.static(PUB, { index: false }));
app.use(express.json({ limit: '4kb' }));
const hits = new Map();
const limited = (req, n) => { const k = req.ip + req.path, t = Date.now(), a = (hits.get(k) || []).filter(x => t - x < 60000); a.push(t); hits.set(k, a); return a.length > n; };
setInterval(() => hits.clear(), 600000);
const bearer = req => String(req.headers.authorization || '').replace(/^Bearer /, '');
const wrap = f => (req, res) => Promise.resolve(f(req, res)).catch(e => { console.log('api', e.message); res.status(500).json({ err: 'Ошибка сервера, попробуйте ещё раз' }); });
app.post('/api/auth', wrap(async (req, res) => {
  if (limited(req, 20)) return res.status(429).json({ err: 'Слишком много попыток, подождите минуту' });
  const b = req.body || {}; res.json(await ACC.auth(b.mode === 'reg' ? 'reg' : 'login', b.name, b.pass));
}));
app.get('/api/me', wrap(async (req, res) => { const m = await ACC.me(bearer(req)); res.json(m ? { save: ACC.pub(m.acc), name: m.acc.disp } : { err: 'auth' }); }));
app.get('/api/social', wrap(async (req, res) => res.json(await SOC.get(bearer(req)))));
app.post('/api/friend', wrap(async (req, res) => { if (limited(req, 40)) return res.status(429).json({ err: 'Слишком часто' }); const b = req.body || {}; res.json(await SOC.act(bearer(req), String(b.op), b.name)); }));
app.post('/api/report', wrap(async (req, res) => { if (limited(req, 20)) return res.status(429).json({ err: 'Слишком часто' }); const b = req.body || {}; res.json(await SOC.report(bearer(req), b.name, String(b.reason), b.text)); }));
app.post('/api/buy', wrap(async (req, res) => { if (limited(req, 60)) return res.status(429).json({ err: 'Слишком часто' }); res.json(await ACC.buy(bearer(req), String((req.body || {}).hero))); }));
app.post('/api/reward', wrap(async (req, res) => { if (limited(req, 30)) return res.status(429).json({ err: 'Слишком часто' }); const b = req.body || {}; res.json(await ACC.reward(bearer(req), b.gain, !!b.win, { hero: b.hero, k: b.k, d: b.d })); }));
const server = http.createServer(app), wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', ws => {
  ws.alive = true; ws.on('pong', () => { ws.alive = true; });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;
    if ((m.t === 'create' || m.t === 'join' || m.t === 'quick') && !ws.R) {
      ACC.me(m.token).then(a => { if (!a) return send(ws, { t: 'err', m: 'Войдите в аккаунт', auth: 1 }); if (ws.R) return; m._acc = a; handle(ws, m); }).catch(() => send(ws, { t: 'err', m: 'Ошибка сервера' }));
      return;
    }
    handle(ws, m);
  });
  ws.on('close', () => drop(ws)); ws.on('error', () => {});
});
function handle(ws, m) {
  {
    let R = ws.R;
    if (m.t === 'create' && !R) { R = { code: newCode(), players: [], host: null, started: false }; rooms.set(R.code, R); addPlayer(R, ws, m); roomInfo(R); }
    else if (m.t === 'quick' && !R) {
      let Q = [...rooms.values()].find(r => r.pub && !r.started && r.players.length < 6);
      if (!Q) {
        Q = { code: newCode(), players: [], host: null, started: false, pub: true, startAt: Date.now() + 20000 }; rooms.set(Q.code, Q);
        Q.tick = setInterval(() => {
          if (Q.started) return clearInterval(Q.tick);
          if (Date.now() >= Q.startAt || Q.players.length >= 6) { clearInterval(Q.tick); if (Q.players.length) startRoom(Q); } else roomInfo(Q);
        }, 1000);
      }
      addPlayer(Q, ws, m); roomInfo(Q);
    }
    else if (m.t === 'join' && !R) {
      const J = rooms.get(String(m.code || '').toUpperCase());
      if (!J) return send(ws, { t: 'err', m: 'Комната не найдена' });
      if (J.started) return send(ws, { t: 'err', m: 'Бой уже идёт' });
      if (J.players.length >= 6) return send(ws, { t: 'err', m: 'Комната полна' });
      addPlayer(J, ws, m); roomInfo(J);
    } else if (!R) return;
    else if (m.t === 'chat') {
      const p = ws.P, now = Date.now(), text = cleanChat(m.m);
      if (!text || now - p.lastChat < 1200) return;
      if (p.mute > now) return send(ws, { t: 'chat', n: '', m: 'Вам запрещено писать в чат.', sys: 1 });
      p.lastChat = now;
      R.players.forEach(q => { if (q === p || !q.bl.includes(p.key)) send(q.ws, { t: 'chat', n: p.name, m: text, team: p.team, me: q === p ? 1 : 0 }); });
    } else if (!R.started) {
      if (m.t === 'hero' && ws.P.own.includes(m.hero)) { ws.P.hero = m.hero; roomInfo(R); }
      else if (m.t === 'team' && (m.team === 0 || m.team === 1) && humans(R, m.team) < 3) { ws.P.team = m.team; roomInfo(R); }
      else if (m.t === 'start' && R.host === ws.P) startRoom(R);
    } else {
      const S = R.sim, u = S.G().hero.find(x => x.pid === ws.P.id); if (!u || S.G().over) return;
      if (m.t === 'in') { const c = v => Math.max(-1.5, Math.min(1.5, +v || 0)); u.inp = { x: c(m.x), y: c(m.y), a: m.a ? 1 : 0 }; }
      else if (!u.dead && m.t === 'skill' && m.i >= 0 && m.i < 3) { var ax = +m.ax, ay = +m.ay, am = Math.hypot(ax, ay); S.castSkill(u, m.i | 0, am > 0.1 && isFinite(am) ? { x: ax / am, y: ay / am } : undefined); }
      else if (m.t === 'heal') S.healU(u);
      else if (m.t === 'buy') { const it = S.ITEMS.find(x => x.id === m.id); if (it) S.buy(u, it); }
    }
  }
}
setInterval(() => wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; try { ws.ping(); } catch (e) {} }), 25000);
server.listen(PORT, () => console.log('Арена: порт ' + PORT));
