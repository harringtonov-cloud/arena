'use strict';
const assert = require('assert');
const { Collection, ChannelType, PermissionsBitField } = require('discord.js');
const B = require('./backup');

/* поддельный сервер: 2 роли (+ @everyone и роль бота), категория, текстовый и голосовой канал */
const roles = new Collection([
  ['g', { id: 'g', name: '@everyone', managed: false, position: 0, permissions: new PermissionsBitField(0n) }],
  ['r1', { id: 'r1', name: '🛡 Модератор', color: 255, hoist: true, mentionable: false, managed: false, position: 5, permissions: new PermissionsBitField(PermissionsBitField.Flags.BanMembers) }],
  ['r2', { id: 'r2', name: '🥇 Мастер', color: 1, hoist: true, mentionable: false, managed: false, position: 3, permissions: new PermissionsBitField(0n) }],
  ['rb', { id: 'rb', name: 'Бот', color: 0, hoist: false, mentionable: false, managed: true, position: 9, permissions: new PermissionsBitField(8n) }],
]);
const ow = (id, type, allow, deny) => ({ id, type, allow: { bitfield: allow }, deny: { bitfield: deny } });
const mk = (id, name, type, extra = {}) => ({ id, name, type, rawPosition: 0, parentId: null, topic: null, nsfw: false, rateLimitPerUser: 0, userLimit: 0, bitrate: null, isThread: () => false, permissionOverwrites: { cache: new Collection() }, ...extra });
const cat = mk('c1', '🛡 МОДЕРАЦИЯ', ChannelType.GuildCategory, { rawPosition: 1 });
const txt = mk('c2', '📋｜модлог', ChannelType.GuildText, { rawPosition: 0, parentId: 'c1', topic: 'Журнал', permissionOverwrites: { cache: new Collection([['g', ow('g', 0, 0n, 1024n)], ['r1', ow('r1', 0, 1024n, 0n)], ['u9', ow('u9', 1, 1024n, 0n)]]) } });
const voice = mk('c3', '🔵｜Команда 1', ChannelType.GuildVoice, { rawPosition: 2, userLimit: 3, bitrate: 64000 });
const guild = { id: 'g', name: 'Арена', roles: { cache: roles }, channels: { cache: new Collection([['c2', txt], ['c3', voice], ['c1', cat]]) } };

const snap = B.snapshotGuild(guild);
assert.equal(snap.v, 1); assert.ok(B.validSnapshot(snap));
assert.deepEqual(snap.roles.map(r => r.name), ['🛡 Модератор', '🥇 Мастер'], 'роль бота и @everyone не сохраняются, порядок сверху вниз');
assert.equal(snap.channels[0].name, '🛡 МОДЕРАЦИЯ', 'категории идут первыми');
const t = snap.channels.find(c => c.name === '📋｜модлог');
assert.equal(t.parent, '🛡 МОДЕРАЦИЯ'); assert.equal(t.topic, 'Журнал');
assert.deepEqual(t.overwrites.map(o => o.ref), ['@everyone', '🛡 Модератор', 'u9'], 'права ролей по имени, участников по ID');
assert.equal(snap.channels.find(c => c.name === '🔵｜Команда 1').userLimit, 3);
JSON.parse(JSON.stringify(snap)); /* снимок должен переживать JSON */

/* что восстанавливать: ничего не потеряно, нет ничего лишнего */
const keys = snap.channels.map(c => B.chKey(c)), names = snap.roles.map(r => r.name);
let plan = B.planRestore(snap, { roleNames: names, channelKeys: keys });
assert.equal(plan.roles.length, 0); assert.equal(plan.channels.length, 0, 'ничего не пропало — ничего не создаём');
/* краш: удалили роль «Мастер», категорию и канал внутри неё */
plan = B.planRestore(snap, { roleNames: ['🛡 Модератор'], channelKeys: keys.filter(k => !k.includes('МОДЕРАЦИЯ') && !k.includes('модлог')) });
assert.deepEqual(plan.roles.map(r => r.name), ['🥇 Мастер']);
assert.deepEqual(plan.channels.map(c => c.name), ['🛡 МОДЕРАЦИЯ', '📋｜модлог'], 'категория создаётся раньше канала');
/* одноимённый канал в другой категории — другой канал */
assert.notEqual(B.chKey({ type: 0, name: 'чат', parent: 'A' }), B.chKey({ type: 0, name: 'чат', parent: 'B' }));
assert.ok(!B.validSnapshot({ v: 2, roles: [], channels: [] }) && !B.validSnapshot(null) && !B.validSnapshot({ v: 1, roles: 'x', channels: [] }));
console.log('backup: ok');
