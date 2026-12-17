'use strict';
const assert = require('assert');
const { createGuard } = require('./antinuke');
const ctx = { ownerId: 'owner', botId: 'bot' };

/* 10 действий можно, 11-е наказывается */
let g = createGuard({ limit: 10, windowMs: 600000 }), t = 1000, last;
for (let i = 1; i <= 10; i++) { last = g.check('g1', 'evil', { ...ctx, now: t += 1000 }); assert.equal(last.punish, false, 'действие ' + i + ' ещё можно'); assert.equal(last.count, i); }
last = g.check('g1', 'evil', { ...ctx, now: t += 1000 });
assert.equal(last.punish, true, '11-е действие: бан'); assert.equal(last.count, 11);
/* после наказания счёт начинается заново */
assert.equal(g.check('g1', 'evil', { ...ctx, now: t += 1000 }).count, 1);

/* медленные правки не считаются: старше окна забываются */
g = createGuard({ limit: 10, windowMs: 600000 }); t = 0;
for (let i = 0; i < 40; i++) assert.equal(g.check('g1', 'admin', { ...ctx, now: (t += 120000) }).punish, false, 'раз в 2 минуты безопасно');

/* люди считаются отдельно, серверы тоже */
g = createGuard({ limit: 2, windowMs: 600000 });
g.check('g1', 'a', { ...ctx, now: 1 }); g.check('g1', 'a', { ...ctx, now: 2 }); g.check('g1', 'b', { ...ctx, now: 3 }); g.check('g2', 'a', { ...ctx, now: 4 });
assert.equal(g.check('g1', 'a', { ...ctx, now: 5 }).punish, true);
assert.equal(g.check('g1', 'b', { ...ctx, now: 6 }).punish, false);
assert.equal(g.check('g2', 'a', { ...ctx, now: 7 }).punish, false);

/* владельца, самого бота и белый список не трогаем */
g = createGuard({ limit: 1, windowMs: 600000, whitelist: ['friend', ' friend2 '] });
for (const who of ['owner', 'bot', 'friend', 'friend2']) for (let i = 0; i < 5; i++) assert.equal(g.check('g1', who, { ...ctx, now: i }).punish, false, who);
assert.equal(g.check('g1', null, { ...ctx }).punish, false, 'нет исполнителя в журнале');

console.log('antinuke: ok');
