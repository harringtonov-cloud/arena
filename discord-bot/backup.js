'use strict';
/* Бэкап структуры Discord-сервера: роли, категории, каналы и права каналов.
   Снимок хранится JSON-файлом (его бот кладёт в закрытый канал и может прислать владельцу в личку).
   Восстановление только добавляет недостающее: существующие каналы и роли не меняются и не удаляются.
   Не сохраняются: сообщения, участники и кому какая роль выдана (для этого нужен привилегированный intent). */
const { ChannelType } = require('discord.js');

const VERSION = 1;
const CATEGORY = ChannelType.GuildCategory;
const RESTORABLE = new Set([ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildAnnouncement, ChannelType.GuildStageVoice, ChannelType.GuildForum]);

const chKey = c => c.type + '|' + (c.parent || '') + '|' + c.name;

/* Снимок сервера в простой объект */
function snapshotGuild(guild) {
  const roleName = id => (id === guild.id ? '@everyone' : (guild.roles.cache.get(id) || {}).name || null);
  const roles = guild.roles.cache
    .filter(r => r.id !== guild.id && !r.managed)
    .sort((a, b) => b.position - a.position)
    .map(r => ({ name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: r.permissions.bitfield.toString(), position: r.position }));
  const chans = [...guild.channels.cache.values()].filter(c => RESTORABLE.has(c.type) && !c.isThread());
  const parentName = c => (c.parentId && guild.channels.cache.get(c.parentId) ? guild.channels.cache.get(c.parentId).name : null);
  const out = chans
    .sort((a, b) => (a.type === CATEGORY ? 0 : 1) - (b.type === CATEGORY ? 0 : 1) || (a.rawPosition - b.rawPosition))
    .map(c => ({
      name: c.name, type: c.type, parent: parentName(c), position: c.rawPosition,
      topic: c.topic || null, nsfw: !!c.nsfw, rateLimitPerUser: c.rateLimitPerUser | 0,
      userLimit: c.userLimit | 0, bitrate: c.bitrate || null,
      overwrites: [...c.permissionOverwrites.cache.values()].map(o => ({
        type: o.type, ref: o.type === 0 ? roleName(o.id) : o.id, allow: o.allow.bitfield.toString(), deny: o.deny.bitfield.toString(),
      })).filter(o => o.ref),
    }));
  return { v: VERSION, at: new Date().toISOString(), guild: { id: guild.id, name: guild.name }, roles, channels: out };
}

/* Чего не хватает на сервере по сравнению со снимком. Чистая функция, проверяется тестом. */
function planRestore(snap, current) {
  const roleNames = new Set(current.roleNames), keys = new Set(current.channelKeys);
  const roles = snap.roles.filter(r => !roleNames.has(r.name));
  const channels = snap.channels.filter(c => !keys.has(chKey(c)));
  return { roles, channels };
}

function validSnapshot(s) {
  return !!s && s.v === VERSION && Array.isArray(s.roles) && Array.isArray(s.channels) && s.channels.length <= 600 && s.roles.length <= 300;
}

/* Восстановление: создаёт недостающие роли, потом категории и каналы. Возвращает счётчики. */
async function restoreGuild(guild, snap, reason) {
  await guild.roles.fetch(); await guild.channels.fetch();
  const current = {
    roleNames: guild.roles.cache.map(r => r.name),
    channelKeys: [...guild.channels.cache.values()].map(c => chKey({ type: c.type, name: c.name, parent: c.parentId && guild.channels.cache.get(c.parentId) ? guild.channels.cache.get(c.parentId).name : null })),
  };
  const plan = planRestore(snap, current);
  const res = { roles: 0, channels: 0, failed: 0 };

  for (const r of plan.roles) {
    try {
      await guild.roles.create({ name: r.name, color: r.color, hoist: r.hoist, mentionable: r.mentionable, permissions: BigInt(r.permissions), reason });
      res.roles++;
    } catch (e) { res.failed++; console.error('restore role', r.name, e.message); }
  }
  await guild.roles.fetch();
  const roleId = name => (name === '@everyone' ? guild.id : (guild.roles.cache.find(r => r.name === name) || {}).id);
  const toOverwrites = (list, withMembers) => list
    .filter(o => o.type === 0 || withMembers)
    .map(o => ({ id: o.type === 0 ? roleId(o.ref) : o.ref, type: o.type, allow: BigInt(o.allow), deny: BigInt(o.deny) }))
    .filter(o => o.id);
  const parentId = name => (name ? (guild.channels.cache.find(c => c.type === CATEGORY && c.name === name) || {}).id : undefined);

  for (const c of plan.channels) {
    const base = { name: c.name, type: c.type, parent: c.type === CATEGORY ? undefined : parentId(c.parent) };
    if (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement || c.type === ChannelType.GuildForum) {
      if (c.topic) base.topic = c.topic; base.nsfw = c.nsfw; if (c.rateLimitPerUser) base.rateLimitPerUser = c.rateLimitPerUser;
    }
    if (c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice) { if (c.userLimit) base.userLimit = c.userLimit; }
    try {
      try { await guild.channels.create({ ...base, permissionOverwrites: toOverwrites(c.overwrites || [], true), reason }); }
      catch (e) { await guild.channels.create({ ...base, permissionOverwrites: toOverwrites(c.overwrites || [], false), reason }); } // участник из прав мог уйти с сервера
      res.channels++;
    } catch (e) { res.failed++; console.error('restore channel', c.name, e.message); }
  }
  return res;
}

module.exports = { VERSION, chKey, snapshotGuild, planRestore, validSnapshot, restoreGuild };
