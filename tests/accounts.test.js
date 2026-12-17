'use strict';
/* Аккаунты без сервера: смена пароля, защита от перебора, лимит наград за ботов, сезонная награда. Запуск: node tests/accounts.test.js */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-acc-'));
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_KEY;
const ACC = require('../accounts')({ dir: tmp, priceOf: () => 0, keys: () => ['tarn', 'a', 'b', 'c', 'd', 'e'] });

(async () => {
  // смена пароля
  const a = await ACC.auth('reg', 'Тест', 'secret1'); assert(a.token, 'регистрация');
  assert.equal((await ACC.changePass(a.token, 'wrong', 'newpass1')).err, 'Старый пароль неверный');
  assert.equal((await ACC.changePass(a.token, 'secret1', '123')).err, 'Новый пароль: минимум 6 символов');
  assert.equal((await ACC.changePass('bad', 'secret1', 'newpass1')).err, 'auth');
  assert.equal((await ACC.changePass(a.token, 'secret1', 'newpass1')).ok, 1, 'пароль сменён');
  assert.equal((await ACC.auth('login', 'Тест', 'secret1')).err, 'Неверное имя или пароль', 'старый пароль больше не работает');
  assert((await ACC.auth('login', 'Тест', 'newpass1')).token, 'новый пароль работает');

  // после смены пароля старый токен не работает, новый (из ответа) работает
  const n1 = await ACC.auth('login', 'Тест', 'newpass1'), ch = await ACC.changePass(n1.token, 'newpass1', 'newpass3');
  assert(ch.token && ch.token !== n1.token, 'смена пароля выдаёт новый токен');
  assert(!(await ACC.me(n1.token)), 'старый токен отозван'); assert((await ACC.me(ch.token)), 'новый токен работает');
  assert((await ACC.auth('login', 'Тест', 'newpass3')).token, 'вход с третьим паролем');

  // перебор пароля: после 8 неверных попыток вход закрыт, даже с верным паролем
  const b = await ACC.auth('reg', 'Взлом', 'secret2'); assert(b.token);
  for (let i = 0; i < 8; i++) assert.equal((await ACC.auth('login', 'Взлом', 'wrongpass' + i)).err, 'Неверное имя или пароль');
  assert.match((await ACC.auth('login', 'Взлом', 'secret2')).err, /Слишком много/, 'вход закрыт после перебора');
  assert.match((await ACC.changePass(b.token, 'wrongpass', 'newpass2')).err, /Слишком много/, 'смена пароля тоже закрыта');
  assert((await ACC.auth('login', 'Тест', 'newpass3')).token, 'другой аккаунт не пострадал');

  // запись клана не должна падать при входе под её ключом
  await ACC.put('clan:волки', { disp: 'Волки', owner: 'x', members: ['x'] });
  assert.equal((await ACC.auth('login', 'clan:волки', 'secret1')).err, 'Неверное имя или пароль');

  // награды за бои с ботами: потолок за сутки
  const tok = (await ACC.auth('login', 'Тест', 'newpass3')).token; a.token = tok; const acc = await ACC.get(ACC.keyOf('Тест')); let capped = false;
  for (let i = 0; i < 11; i++) { acc.last = 0; const r = await ACC.reward(a.token, 500, true, { hero: 'tarn', k: 1, d: 0 }); assert(r.save, 'награда ' + i); if (r.capped) capped = true; }
  assert.equal(acc.save.bd.g, 5000, 'за сутки не больше 5000 (без учёта выходных)'); assert(capped, 'клиент узнаёт о потолке');
  acc.last = 0; const over = await ACC.reward(a.token, 300, true, {}); assert.equal(over.gain, 0, 'после потолка кристаллов нет'); assert.equal(acc.save.games, 12, 'бой всё равно засчитан');

  // сезон: не забранная награда начисляется при следующей смене сезона
  const c = await ACC.auth('reg', 'Сезон', 'secret3'), s = (await ACC.get(ACC.keyOf('Сезон'))).save;
  s.sea = '2020-01'; s.rp = 500; s.cry = 0; await ACC.me(c.token);
  assert(s.sl && s.sl.t === 3 && !s.sl.c, 'сезонная награда ждёт'); assert.equal(s.rp, 250, 'очки сгорели наполовину'); assert.equal(s.cry, 0);
  s.sea = '2020-02'; await ACC.me(c.token);
  assert.equal(s.cry, 900, 'старая награда начислена сама (3 ранга × 300)'); assert(s.sl.s === '2020-02' && !s.sl.c, 'новая награда ждёт');
  // колесо удачи: раз в сутки, приз начисляет сервер
  const w = await ACC.auth('reg', 'Колесо', 'secret6'), ws = (await ACC.get(ACC.keyOf('Колесо'))).save; ws.cry = 0;
  assert.equal((await ACC.me(w.token)).acc.save.cry, 0); assert.equal((await ACC.get(ACC.keyOf('Колесо'))).save.wh, undefined);
  const w1 = await ACC.wheel(w.token); assert(w1.save && w1.i >= 0 && w1.i < 8, 'крутится');
  assert(w1.hero ? ws.own.includes(w1.hero) : ws.cry === w1.gain && w1.gain > 0, 'приз начислен');
  assert((await ACC.wheel(w.token)).err, 'второй раз за день нельзя'); assert.equal(w1.save.ev.wh.can, false, 'клиент видит, что попытка использована');
  ws.wh = { d: '2020-01-01' }; assert((await ACC.wheel(w.token)).save, 'на следующий день снова можно');
  assert((await ACC.wheel('bad')).err, 'без входа нельзя');
  // удаление аккаунта: нужен пароль; имя остаётся занятым, войти нельзя
  const d = await ACC.auth('reg', 'Удалить', 'secret4'); assert(d.token);
  assert.equal((await ACC.deleteAcc(d.token, 'wrongpass')).err, 'Пароль неверный'); assert((await ACC.me(d.token)), 'после неверного пароля аккаунт цел');
  assert.equal((await ACC.deleteAcc(d.token, 'secret4')).ok, 1, 'удалён');
  assert(!(await ACC.me(d.token)), 'токен удалённого аккаунта мёртв');
  assert.equal((await ACC.auth('login', 'Удалить', 'secret4')).err, 'Неверное имя или пароль', 'войти нельзя');
  assert((await ACC.auth('reg', 'Удалить', 'secret5')).err, 'имя нельзя занять заново');
  console.log('аккаунты: пароль, перебор, лимит наград и сезон работают');
})().then(() => process.exit(0)).catch(e => { console.error('ОШИБКА:', e); process.exit(1); });
