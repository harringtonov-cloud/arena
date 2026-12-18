'use strict';
/* Онлайн-бой на настоящем сервере: возвращение в бой после обрыва связи (даже одному игроку), голосование за сдачу, смена пароля. Запуск: node tests/online.test.js */
const { spawn } = require('child_process'), assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const WebSocket = require('ws');
const PORT = 3800 + Math.floor(Math.random() * 300), BASE = 'http://127.0.0.1:' + PORT;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-on-'));
for (const f of ['server.js', 'accounts.js', 'social.js']) fs.copyFileSync(path.join(__dirname, '..', f), path.join(tmp, f));
fs.cpSync(path.join(__dirname, '..', 'public'), path.join(tmp, 'public'), { recursive: true });
fs.symlinkSync(path.join(__dirname, '..', 'node_modules'), path.join(tmp, 'node_modules'));
const srv = spawn('node', ['server.js'], { cwd: tmp, env: { ...process.env, FOUNDERS_LIMIT: '0', PORT: String(PORT), ARENA_TEST: '1', SUPABASE_URL: '', SUPABASE_KEY: '' }, stdio: 'inherit' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const post = async (p, b, tok) => (await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(b) })).json();
const get = async (p, tok) => (await fetch(BASE + p, { headers: { authorization: 'Bearer ' + tok } })).json();
const sock = () => new Promise((res, rej) => { const ws = new WebSocket('ws://127.0.0.1:' + PORT + '/ws'); ws.msgs = []; ws.on('message', d => ws.msgs.push(JSON.parse(d))); ws.on('open', () => res(ws)); ws.on('error', rej); });
const until = async (f, ms = 8000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('таймаут: ' + f); await sleep(30); } };
const tx = (ws, o) => ws.send(JSON.stringify(o));

(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/health')).ok) break; } catch (e) {} await sleep(100); }
  const A = await post('/api/auth', { mode: 'reg', name: 'Анна', pass: 'secret1' }), B = await post('/api/auth', { mode: 'reg', name: 'Борис', pass: 'secret2' }), C = await post('/api/auth', { mode: 'reg', name: 'Вера', pass: 'secret3' }), D = await post('/api/auth', { mode: 'reg', name: 'Дима', pass: 'secret4' });
  assert(A.token && B.token && C.token && D.token, 'регистрация');

  // замер задержки: сервер возвращает метку, а в снимке героя есть скорость (для предсказания на клиенте)
  { const w = await sock(); tx(w, { t: 'rtt', c: 12345 }); await until(() => w.msgs.some(m => m.t === 'rtt' && m.c === 12345)); w.close(); }
  // смена пароля по сети
  assert.equal((await post('/api/passwd', { old: 'wrongpass', pass: 'newsecret' }, A.token)).err, 'Старый пароль неверный');
  const pw = await post('/api/passwd', { old: 'secret1', pass: 'newsecret' }, A.token); assert.equal(pw.ok, 1, 'пароль сменён');
  assert.equal((await get('/api/me', A.token)).err, 'auth', 'старый токен после смены пароля мёртв'); A.token = pw.token; assert((await get('/api/me', A.token)).save, 'новый токен работает');
  assert((await post('/api/auth', { mode: 'login', name: 'Анна', pass: 'newsecret' })).token, 'вход с новым паролем');
  assert.equal((await post('/api/passwd', { old: 'secret1', pass: 'newsecret' }, 'bad')).err, 'auth');

  // один игрок: обрыв связи не должен убивать комнату, вернуться можно
  const s1 = await sock(); tx(s1, { t: 'create', token: D.token }); await until(() => s1.msgs.some(m => m.t === 'room'));
  tx(s1, { t: 'start' }); await until(() => s1.msgs.some(m => m.t === 's'));
  assert.equal(Object.keys(await get('/api/active', D.token)).length, 0, 'пока в бою — возвращаться некуда');
  s1.close(); await sleep(400);
  const act = await get('/api/active', D.token); assert(act.code, 'после обрыва бой ждёт игрока (комната жива)');
  const s2 = await sock(); tx(s2, { t: 'rejoin', token: D.token }); await until(() => s2.msgs.some(m => m.t === 'start'));
  const st = s2.msgs.find(m => m.t === 'start'); assert(st.me > 0, 'вернулся в бой своим героем');
  const n0 = s2.msgs.filter(m => m.t === 's').length; await until(() => s2.msgs.filter(m => m.t === 's').length > n0 + 2); // снимки идут
  assert.equal(Object.keys(await get('/api/active', D.token)).length, 0, 'вернулся — бой больше не «потерян»');
  // смена сети: старое соединение ещё «живо», а игрок уже заходит с нового — героя забирает новое соединение
  const s3 = await sock(); tx(s3, { t: 'rejoin', token: D.token }); await until(() => s3.msgs.some(m => m.t === 'start'));
  await until(() => s2.readyState === 3, 3000); const n3 = s3.msgs.filter(m => m.t === 's').length; await until(() => s3.msgs.filter(m => m.t === 's').length > n3 + 2);
  tx(s3, { t: 'in', x: 1, y: 0, a: 0 }); await sleep(200); assert.equal(Object.keys(await get('/api/active', D.token)).length, 0, 'старый сокет закрыт, героя не потеряли');
  s3.close();

  // один аккаунт — один бой: пока матч идёт, новую комнату создать нельзя (только вернуться)
  const s4 = await sock(); tx(s4, { t: 'create', token: D.token }); await until(() => s4.msgs.some(m => m.t === 'err'));
  assert.match(s4.msgs.find(m => m.t === 'err').m, /идёт бой/, 'второй бой тому же игроку запрещён'); s4.close();
  const s5 = await sock(); tx(s5, { t: 'rejoin', token: D.token }); await until(() => s5.msgs.some(m => m.t === 'start')); s5.close();

  // голосование за сдачу: втроём (Анна и Вера в одной команде, Борис против)
  const a = await sock(), b = await sock(), c = await sock();
  tx(a, { t: 'create', token: A.token, mode: 'turbo' }); await until(() => a.msgs.some(m => m.t === 'room'));
  const code = a.msgs.filter(m => m.t === 'room').pop().code;
  tx(b, { t: 'join', code, token: B.token }); tx(c, { t: 'join', code, token: C.token });
  await until(() => c.msgs.some(m => m.t === 'room') && b.msgs.some(m => m.t === 'room'));
  const room = c.msgs.filter(m => m.t === 'room').pop(), team = id => room.players.find(p => p.id === id).team;
  assert.equal(team(room.you), team(room.players.find(p => p.name === 'Анна').id), 'Вера в одной команде с Анной');
  tx(a, { t: 'start' }); await until(() => [a, b, c].every(w => w.msgs.some(m => m.t === 'start')));
  await sleep(1500);
  tx(a, { t: 'surrender' });
  await until(() => c.msgs.some(m => m.t === 'chat' && m.sys && /предлагает сдаться: 1 из 2/.test(m.m)));
  assert(!b.msgs.some(m => m.t === 'chat' && m.sys), 'соперник про голосование не знает');
  assert(!a.msgs.some(m => m.t === 's' && m.o), 'одного голоса из двух мало');
  c.close(); await sleep(300); // Вера ушла — голосов теперь хватает одному оставшемуся
  tx(a, { t: 'surrender' });
  await until(() => a.msgs.some(m => m.t === 's' && m.o), 8000);
  assert.equal(a.msgs.filter(m => m.t === 's').pop().o, 2, 'победила команда соперника');
  [a, b].forEach(w => w.close());
  console.log('онлайн-бой: возвращение после обрыва, сдача и смена пароля работают');
})().then(() => { srv.kill(); process.exit(0); }).catch(e => { console.error('ОШИБКА:', e); srv.kill(); process.exit(1); });
