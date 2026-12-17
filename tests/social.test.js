'use strict';
/* Проверка друзей, жалоб и чата на настоящем сервере (файловое хранилище, без Supabase). Запуск: node tests/social.test.js */
const { spawn } = require('child_process'), assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const WebSocket = require('ws');
const PORT = 3400 + Math.floor(Math.random() * 400), BASE = 'http://127.0.0.1:' + PORT;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-'));
for (const f of ['server.js', 'accounts.js', 'social.js']) fs.copyFileSync(path.join(__dirname, '..', f), path.join(tmp, f));
fs.cpSync(path.join(__dirname, '..', 'public'), path.join(tmp, 'public'), { recursive: true });
fs.symlinkSync(path.join(__dirname, '..', 'node_modules'), path.join(tmp, 'node_modules'));
const srv = spawn('node', ['server.js'], { cwd: tmp, env: { ...process.env, FOUNDERS_LIMIT: '0', PORT: String(PORT), CHAT_BLOCKLIST: 'плохоеслово', ADMIN_KEY: 'test-admin-key-123', SUPABASE_URL: '', SUPABASE_KEY: '' }, stdio: 'inherit' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const post = async (p, b, tok) => (await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(b) })).json();
const get = async (p, tok) => (await fetch(BASE + p, { headers: { authorization: 'Bearer ' + tok } })).json();
const sock = () => new Promise((res, rej) => { const ws = new WebSocket('ws://127.0.0.1:' + PORT + '/ws'); ws.msgs = []; ws.on('message', d => ws.msgs.push(JSON.parse(d))); ws.on('open', () => res(ws)); ws.on('error', rej); });
const until = async (f, ms = 5000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('таймаут'); await sleep(30); } };

(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/health')).ok) break; } catch (e) {} await sleep(100); }
  const A = await post('/api/auth', { mode: 'reg', name: 'Анна', pass: 'secret1' }), B = await post('/api/auth', { mode: 'reg', name: 'Борис', pass: 'secret2' }), C = await post('/api/auth', { mode: 'reg', name: 'Вера', pass: 'secret3' });
  assert(A.token && B.token && C.token, 'регистрация');
  // ивенты: награда за вход раз в день, задания без выполнения не выдаются
  const cl = await post('/api/claim', { id: 'login' }, A.token); assert(cl.save && cl.save.cry === 100, 'награда за вход');
  assert((await post('/api/claim', { id: 'login' }, A.token)).err, 'награда за вход только раз в день');
  assert((await post('/api/claim', { id: 'q1' }, A.token)).err, 'задание не выполнено');
  assert(A.save.deals && A.save.deals.length === 4, 'предложения дня');
  assert((await post('/api/chest', {}, A.token)).err, 'сундук без кристаллов');
  assert((await post('/api/emblem', { k: 'a' }, A.token)).err, 'эмблема без кристаллов');
  const tl = await post('/api/talent', { t: 0, i: 1 }, A.token); assert(tl.save && tl.save.tal[0] === 1, 'талант 1 яруса');
  assert((await post('/api/talent', { t: 2, i: 0 }, A.token)).err, 'ярус закрыт');
  assert((await post('/api/invite', { to: 'Борис', code: 'ZZZZ' }, A.token)).err, 'приглашение без комнаты');
  assert(Array.isArray((await (await fetch(BASE + '/api/invites', { headers: { authorization: 'Bearer ' + B.token } })).json()).list), 'список приглашений');
  const sk = await post('/api/skin', { op: 'equip', i: 3 }, A.token); assert(sk.err, 'нельзя надеть не купленный скин');
  assert((await post('/api/pass', { lv: 1 }, A.token)).err, 'пропуск: уровень не достигнут');
  const tr = await (await fetch(BASE + '/api/tourney', { headers: { authorization: 'Bearer ' + A.token } })).json(); assert(Array.isArray(tr.top) && tr.prev && tr.prev.can === false, 'турнир');
  assert(Object.keys(await (await fetch(BASE + '/api/active', { headers: { authorization: 'Bearer ' + A.token } })).json()).length === 0, 'нет активного боя');
  assert(A.save.sl === null, 'сезонной награды ещё нет');
  assert(Array.isArray(A.save.ac) && A.save.av && A.save.av.games === 0, 'достижения');
  assert((await post('/api/ach', { id: 'w1' }, A.token)).err, 'достижение не выполнено');
  // кланы
  assert((await post('/api/clan', { op: 'create', name: 'Волки' }, A.token)).err, 'клан без кристаллов');
  await fetch(BASE + '/api/admin/player', { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-key': 'test-admin-key-123' }, body: JSON.stringify({ name: 'Анна', op: 'cry', v: 500 }) });
  const cr = await post('/api/clan', { op: 'create', name: 'Волки' }, A.token); assert(cr.mine && cr.mine.name === 'Волки' && cr.mine.owner, 'создание клана');
  const cj = await post('/api/clan', { op: 'join', name: 'волки' }, B.token); assert(cj.mine && cj.mine.members.length === 2, 'вступление в клан');
  assert((await post('/api/clan', { op: 'join', name: 'Волки' }, C.token)).mine, 'третий участник');
  const cl2 = await post('/api/clan', { op: 'leave' }, B.token); assert(cl2.list && cl2.list.some(x => x.n === 'Волки' && x.c === 2), 'выход из клана');

  // друзья
  assert.equal((await post('/api/friend', { op: 'add', name: 'Борис' }, A.token)).outgoing.length, 1);
  assert.equal((await post('/api/friend', { op: 'add', name: 'Борис' }, A.token)).err, 'Запрос уже отправлен');
  assert.equal((await post('/api/friend', { op: 'add', name: 'Анна' }, A.token)).err, 'Это вы сами');
  assert.equal((await get('/api/social', B.token)).incoming[0].name, 'Анна');
  assert.equal((await post('/api/friend', { op: 'accept', name: 'Анна' }, B.token)).friends[0].name, 'Анна');
  assert.equal((await get('/api/social', A.token)).friends[0].name, 'Борис');
  assert.equal((await get('/api/social', 'bad-token')).err, 'auth');

  // чат и друзья в комнате
  const a = await sock(), b = await sock(), c = await sock();
  a.send(JSON.stringify({ t: 'create', token: A.token })); await until(() => a.msgs.some(m => m.t === 'room'));
  const code = a.msgs.filter(m => m.t === 'room').pop().code;
  assert.equal((await get('/api/social', B.token)).friends[0].room, code, 'друг видит код комнаты');
  b.send(JSON.stringify({ t: 'join', code, token: B.token })); c.send(JSON.stringify({ t: 'join', code, token: C.token }));
  await until(() => b.msgs.some(m => m.t === 'room') && c.msgs.some(m => m.t === 'room'));
  // Вера блокирует Анну: сообщений Анны не увидит
  await post('/api/friend', { op: 'block', name: 'Анна' }, C.token);
  // блок учитывается при входе в комнату, поэтому Вера перезаходит
  c.close(); await sleep(200); const c2 = await sock(); c2.send(JSON.stringify({ t: 'join', code, token: C.token })); await until(() => c2.msgs.some(m => m.t === 'room'));
  a.send(JSON.stringify({ t: 'chat', m: 'привет https://evil.example ты плохоеслово' }));
  await until(() => b.msgs.some(m => m.t === 'chat'));
  const got = b.msgs.find(m => m.t === 'chat'); assert.equal(got.n, 'Анна'); assert(!/evil/.test(got.m) && !/плохоеслово/.test(got.m), 'ссылка и слово убраны: ' + got.m);
  assert(a.msgs.some(m => m.t === 'chat' && m.me === 1), 'автор видит своё сообщение');
  await sleep(300); assert(!c2.msgs.some(m => m.t === 'chat'), 'заблокировавший не получил сообщение');
  a.send(JSON.stringify({ t: 'chat', m: 'второе сразу' })); await sleep(300);
  assert.equal(b.msgs.filter(m => m.t === 'chat').length, 1, 'частые сообщения отбрасываются');

  // жалобы
  assert.equal((await post('/api/report', { name: 'Анна', reason: 'нет' }, B.token)).err, 'Выберите причину');
  assert.equal((await post('/api/report', { name: 'Анна', reason: 'abuse', text: 'оскорбляла' }, B.token)).ok, 1);
  assert.equal((await post('/api/report', { name: 'Борис', reason: 'abuse' }, B.token)).err, 'Нельзя пожаловаться на себя');
  assert.equal((await post('/api/report', { name: 'Анна', reason: 'abuse' }, 'bad-token')).err, 'auth');
  [a, b, c2].forEach(w => w.close());
  // быстрый бой: двое попадают в одну публичную комнату с обратным отсчётом
  const q1 = await sock(), q2 = await sock();
  q1.send(JSON.stringify({ t: 'quick', token: A.token })); await until(() => q1.msgs.some(m => m.t === 'room'));
  q2.send(JSON.stringify({ t: 'quick', token: B.token })); await until(() => q2.msgs.some(m => m.t === 'room'));
  const r1 = q1.msgs.filter(m => m.t === 'room').pop(), r2 = q2.msgs.filter(m => m.t === 'room').pop();
  assert.equal(r1.code, r2.code, 'быстрый бой: одна комната');
  assert.ok(r2.startIn > 0 && r2.startIn <= 60, 'есть обратный отсчёт');
  await until(() => q1.msgs.filter(m => m.t === 'room').pop().players.length === 2);
  assert.equal((await get('/api/me', A.token)).save.hist.length, 0, 'история боёв пока пуста');
  [q1, q2].forEach(w => w.close());
  // бой в комнате: заклинание боя и сигнал команде
  const bt = await sock(); bt.send(JSON.stringify({ t: 'create', token: A.token, spell: 'flash' })); await until(() => bt.msgs.some(m => m.t === 'room'));
  bt.send(JSON.stringify({ t: 'start' })); await until(() => bt.msgs.some(m => m.t === 's'));
  assert.ok(bt.msgs.filter(m => m.t === 's').pop().u.some(u => u.k === 'h' && u.spell === 'flash'), 'выбранное заклинание в бою');
  bt.send(JSON.stringify({ t: 'heal' })); bt.send(JSON.stringify({ t: 'ping', k: 'atk' })); await until(() => bt.msgs.some(m => m.t === 'ping' && m.k === 'atk'));
  bt.close();
  // панель жалоб
  assert.equal((await (await fetch(BASE + '/api/admin/reports', { headers: { 'x-admin-key': 'wrong-key-xx' } })).json()).err, 'Неверный ключ');
  const rep = (await (await fetch(BASE + '/api/admin/reports', { headers: { 'x-admin-key': 'test-admin-key-123' } })).json()).reports;
  assert.ok(rep.length >= 1 && rep[0].status === 'open', 'жалобы видны в панели');
  assert.equal((await post('/api/admin/act', { key: 'test-admin-key-123', id: rep[0].id, op: 'mute', minutes: 60 })).ok, 1);
  const rep2 = (await (await fetch(BASE + '/api/admin/reports', { headers: { 'x-admin-key': 'test-admin-key-123' } })).json()).reports;
  assert.ok(rep2.some(x => x.id === rep[0].id && x.status === 'done' && x.muted), 'мут выдан, жалоба закрыта');
  assert.equal((await post('/api/admin/act', { key: 'bad', id: rep[0].id, op: 'resolve' })).err, 'Неверный ключ');
  assert.equal((await fetch(BASE + '/admin')).status, 200);
  console.log('социальные функции Арены: всё работает');
})().then(() => { srv.kill(); process.exit(0); }).catch(e => { console.error('ОШИБКА:', e); srv.kill(); process.exit(1); });
