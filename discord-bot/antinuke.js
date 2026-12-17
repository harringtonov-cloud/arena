'use strict';
/* Антикраш: считает, сколько раз один человек менял или удалял каналы и роли за короткое время.
   Только подсчёт, без обращений к Discord, чтобы правило можно было проверять тестами (antinuke.test.js).
   Что делать с нарушителем (бан), решает index.js. */
function createGuard({ limit = 10, windowMs = 600000, whitelist = [] } = {}) {
  const hits = new Map();
  const white = new Set(whitelist.map(s => String(s).trim()).filter(Boolean));
  return {
    limit, windowMs,
    /* Одно действие игрока. punish = true, когда действий стало БОЛЬШЕ limit (на 11-м при limit 10). */
    check(guildId, userId, { ownerId, botId, now = Date.now() } = {}) {
      if (!userId || userId === botId || userId === ownerId || white.has(String(userId))) return { count: 0, punish: false, skipped: true };
      const key = guildId + ':' + userId;
      const list = (hits.get(key) || []).filter(t => now - t < windowMs);
      list.push(now);
      if (list.length > limit) { hits.delete(key); return { count: list.length, punish: true }; }
      hits.set(key, list);
      return { count: list.length, punish: false };
    },
  };
}
module.exports = { createGuard };
