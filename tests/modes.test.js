'use strict';
/* Проверка выбора героев по очереди, зрителей, повтора и оценки союзников. Запуск: node tests/modes.test.js */
const { spawn } = require('child_process'), assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const WebSocket = require('ws');
const PORT = 3800 + Math.floor(Math.random() * 400), BASE = 'http://127.0.0.1:' + PORT;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-'));
for (const f of ['server.js', 'accounts.js', 'social.js']) fs.copyFileSync(path.join(__dirname, '..', f), path.join(tmp, f));
fs.cpSync(path.join(__dirname, '..', 'public'), path.join(tmp, 'public'), { recursive: true });
fs.symlinkSync(path.join(__dirname, '..', 'node_modules'), path.join(tmp, 'node_modules'));
const srv = spawn('node', ['server.js'], { cwd: tmp, env: { ...process.env, FOUNDERS_LIMIT: '0', PORT: String(PORT), DRAFT_MS: '1500', ARENA_TEST: '1', CHAT_BLOCKLIST: 'плохоеслово', ADMIN_KEY: 'test-admin-key-123', SUPABASE_URL: '', SUPABASE_KEY: '' }, stdio: 'inherit' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const post = async (p, b, tok) => (await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(b) })).json();
const get = async (p, tok) => (await fetch(BASE + p, { headers: { authorization: 'Bearer ' + tok } })).json();
const sock = () => new Promise((res, rej) => { const ws = new WebSocket('ws://127.0.0.1:' + PORT + '/ws'); ws.msgs = []; ws.on('message', d => ws.msgs.push(JSON.parse(d))); ws.on('open', () => res(ws)); ws.on('error', rej); });
const until = async (f, ms = 5000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('таймаут'); await sleep(30); } };

(async () => {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/health')).ok) break; } catch (e) {} await sleep(100); }
  const A = await post('/api/auth', { mode: 'reg', name: 'Анна', pass: 'secret1' }), B = await post('/api/auth', { mode: 'reg', name: 'Борис', pass: 'secret2' }), C = await post('/api/auth', { mode: 'reg', name: 'Вера', pass: 'secret3' });
  assert(A.token && B.token && C.token, 'регистрация');
  const sa = await sock(), sb = await sock(), sc = await sock();
  const last = (w, t) => w.msgs.filter(m => m.t === t).pop();
  sa.send(JSON.stringify({ t: 'quick', token: A.token })); await until(() => last(sa, 'room'));
  sb.send(JSON.stringify({ t: 'quick', token: B.token })); await until(() => last(sb, 'room') && last(sb, 'room').players.length === 2);
  const ra = last(sa, 'room'), idA = ra.you, idB = last(sb, 'room').you, teamA = last(sb, 'room').players.find(p => p.id === idA).team;
  sb.send(JSON.stringify({ t: 'team', team: teamA })); await until(() => last(sb, 'room').players.every(p => p.team === teamA));
  // пошаговый выбор: хозяин запускает бой, первым выбирает он
  sa.send(JSON.stringify({ t: 'start' })); await until(() => last(sa, 'room') && last(sa, 'room').draft);
  assert.equal(last(sa, 'room').draft.turn, idA, 'первый ход у хозяина');
  sb.send(JSON.stringify({ t: 'pick', hero: 'tarn' })); await sleep(200);
  assert.ok(!last(sa, 'room').players.find(p => p.id === idB).pk, 'чужой ход игнорируется');
  sa.send(JSON.stringify({ t: 'pick', hero: 'tarn' })); await until(() => last(sb, 'room').draft && last(sb, 'room').draft.turn === idB);
  assert.ok(last(sb, 'room').draft.taken.includes('tarn'), 'выбранный герой занят');
  sb.send(JSON.stringify({ t: 'pick', hero: 'tarn' })); await sleep(200);
  assert.equal(last(sb, 'room').draft.turn, idB, 'занятого героя взять нельзя');
  await until(() => last(sa, 'start') && last(sb, 'start'), 8000);
  // зрители
  const lv = await get('/api/live', C.token); assert.equal(lv.list.length, 1, 'бой виден в списке');
  sc.send(JSON.stringify({ t: 'spec', code: lv.list[0].code, token: C.token })); await until(() => last(sc, 'start'));
  assert.equal(last(sc, 'start').spec, 1); await until(() => last(sc, 's'));
  sc.send(JSON.stringify({ t: 'chat', m: 'привет' })); await sleep(200);
  // конец боя, повтор, оценка союзника
  await sleep(1500); sa.send(JSON.stringify({ t: 'surrender' })); sb.send(JSON.stringify({ t: 'surrender' }));
  await until(() => { const m = last(sa, 's'); return m && m.o; }, 8000);
  sa.send(JSON.stringify({ t: 'commend', i: last(sb, 'start').me })); sa.send(JSON.stringify({ t: 'commend', i: last(sb, 'start').me }));
  sa.send(JSON.stringify({ t: 'replay' })); await until(() => last(sa, 'replay'));
  const rp = last(sa, 'replay'); assert.ok(rp.f.length >= 1 && rp.f[rp.f.length - 1].o, 'повтор записан и заканчивается итогом');
  await until(async () => true); await sleep(500);
  assert.equal((await get('/api/me', B.token)).save.lk, 1, 'благодарность засчитана один раз');
  assert.equal((await get('/api/me', A.token)).save.lk, 0, 'себе поставить нельзя');
  console.log('выбор героев, зрители, повтор и оценка союзников: всё работает');
})().then(() => { srv.kill(); process.exit(0); }).catch(e => { console.error('ОШИБКА:', e); srv.kill(); process.exit(1); });
