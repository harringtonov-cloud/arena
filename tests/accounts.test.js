'use strict';
/* Аккаунты без сервера: смена пароля, защита от перебора, лимит наград за ботов, сезонная награда. Запуск: node tests/accounts.test.js */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arena-acc-'));
delete process.env.SUPABASE_URL; delete process.env.SUPABASE_KEY;
const ACC = require('../accounts')({ dir: tmp, priceOf: () => 0, keys: () => ['tarn', 'a', 'b', 'c', 'd', 'e'] });

(async () => {
  // бонус первым 150 игрокам: 1000 кристаллов, места считаются без пропусков, с одного адреса не больше двух
  {
    const f1 = await ACC.auth('reg', 'Первый', 'secret1', '1.1.1.1'); assert.equal(f1.founder, 1, 'первый игрок — №1'); assert.equal(f1.bonus, 1000);
    assert.equal((await ACC.get(ACC.keyOf('Первый'))).save.cry, 1000, 'кристаллы начислены в аккаунт');
    assert.equal((await ACC.auth('login', 'Первый', 'secret1', '1.1.1.1')).founder, undefined, 'при входе бонус не повторяется');
    const f2 = await ACC.auth('reg', 'Второй', 'secret1', '1.1.1.1'); assert.equal(f2.founder, 2, 'второй с того же адреса ещё получает');
    const f3 = await ACC.auth('reg', 'Третий', 'secret1', '1.1.1.1'); assert.equal(f3.founder, 0, 'третий с одного адреса бонуса не получает'); assert.equal(f3.save.cry | 0, 0);
    assert.equal((await ACC.auth('reg', 'Первый', 'secret9', '2.2.2.2')).err, 'Такое имя уже занято'); assert.equal(await ACC.foundersLeft(), 148, 'занятое имя место не тратит');
    const par = await Promise.all([1, 2, 3, 4, 5].map(i => ACC.auth('reg', 'Гонка' + i, 'secret1', '9.9.' + i + '.1')));
    assert.deepEqual(par.map(x => x.founder).sort(), [3, 4, 5, 6, 7], 'одновременные регистрации получают разные номера');
    for (let i = 0; i < 143; i++) await ACC.auth('reg', 'Игрок' + i, 'secret1', '10.0.' + Math.floor(i / 2) + '.' + i);
    assert.equal(await ACC.foundersLeft(), 0, 'места закончились');
    const late = await ACC.auth('reg', 'Опоздал', 'secret1', '3.3.3.3'); assert.equal(late.founder, 0, 'после 150 бонуса нет'); assert.equal((await ACC.get(ACC.keyOf('Опоздал'))).save.cry | 0, 0);
    assert((await ACC.auth('reg', 'meta/founders', 'secret1', '4.4.4.4')).token, 'имя со слэшем становится обычным именем'); assert.equal((await ACC.get('meta/founders')).n, 150, 'запись счётчика занять нельзя: слэш вырезается');
  }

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
  // герой дня: бой за него даёт +50%
  const hd = ACC.hotd(), other = ['tarn', 'a', 'b', 'c', 'd', 'e'].find(k => k !== hd); assert(hd && hd === ACC.hotd(), 'герой дня стабилен в течение дня');
  const g = await ACC.auth('reg', 'Герой', 'secret7'), gs = (await ACC.get(ACC.keyOf('Герой'))).save, ga = await ACC.get(ACC.keyOf('Герой')); assert.equal(g.save.ev.hd, hd, 'клиент знает героя дня');
  const wkm = (new Date(Date.now() + 5 * 3600e3).getUTCDay() % 6 === 0) ? 2 : 1; ga.last = 0; const r1 = await ACC.reward(g.token, 100, true, { hero: other }); ga.last = 0; const r2 = await ACC.reward(g.token, 100, true, { hero: hd });
  assert.equal(r1.gain, 100 * wkm, 'обычный герой без бонуса'); assert.equal(r2.gain, 150 * wkm, 'герой дня +50%');
  // босс недели: урон от боёв, награды по ступеням и за победу над боссом
  const rz = await ACC.auth('reg', 'Рейд', 'secret8'), rzz = await ACC.get(ACC.keyOf('Рейд')); rzz.save.cry = 0; assert.equal((await ACC.raidView(rz.token)).me.d, 0);
  rzz.last = 0; await ACC.reward(rz.token, 400, true, { hero: 'tarn' }); await new Promise(r => setTimeout(r, 60));
  const rv = await ACC.raidView(rz.token); assert(rv.me.d >= 400 && rv.dmg >= 400 && rv.n >= 1, 'урон засчитан и виден всем'); assert(rv.boss && rv.max === 60000);
  assert((await ACC.raidClaim(rz.token, 't1')).err, 'вторая ступень закрыта'); const rc = await ACC.raidClaim(rz.token, 't0'); assert(rc.save && rzz.save.cry >= 100, 'ступень выдана'); assert((await ACC.raidClaim(rz.token, 't0')).err, 'ступень один раз');
  assert.equal((await ACC.raidClaim(rz.token, 'win')).err, 'Босс ещё жив');
  const gk = 'raid:' + rv.w, gd = await ACC.get(gk); const cry0 = rzz.save.cry; gd.dmg = 60000; await ACC.put(gk, gd);
  assert((await ACC.raidClaim(rz.token, 'win')).save, 'награда за победу'); assert.equal(rzz.save.cry, cry0 + 500); assert((await ACC.raidClaim(rz.token, 'win')).err, 'победа один раз'); assert((await ACC.raidView(rz.token)).dead);
  assert((await ACC.raidView('bad')).err, 'без входа нельзя');
  // удаление аккаунта: нужен пароль; имя остаётся занятым, войти нельзя
  const d = await ACC.auth('reg', 'Удалить', 'secret4'); assert(d.token);
  assert.equal((await ACC.deleteAcc(d.token, 'wrongpass')).err, 'Пароль неверный'); assert((await ACC.me(d.token)), 'после неверного пароля аккаунт цел');
  assert.equal((await ACC.deleteAcc(d.token, 'secret4')).ok, 1, 'удалён');
  assert(!(await ACC.me(d.token)), 'токен удалённого аккаунта мёртв');
  assert.equal((await ACC.auth('login', 'Удалить', 'secret4')).err, 'Неверное имя или пароль', 'войти нельзя');
  assert((await ACC.auth('reg', 'Удалить', 'secret5')).err, 'имя нельзя занять заново');
  console.log('аккаунты: пароль, перебор, лимит наград и сезон работают');
})().then(() => process.exit(0)).catch(e => { console.error('ОШИБКА:', e); process.exit(1); });
