'use strict';
/* Друзья, блокировки и жалобы Арены. Данные лежат в самом аккаунте (поле soc), жалобы — отдельными записями «rep/…».
   Ключ «rep/…» не совпадает ни с одним именем игрока (символ «/» из имён вырезается), поэтому аккаунт перезаписать нельзя. */
const crypto = require('crypto');
const REASONS = { abuse: 'Оскорбления', cheat: 'Читы', afk: 'Не играет', spam: 'Спам', other: 'Другое' };
const MAX_FR = 50, MAX_BL = 100, MAX_INC = 50, MAX_REP_HOUR = 10;

module.exports = function (ACC, onlineOf) {
  const soc = a => { if (!a.soc) a.soc = { fr: [], inc: [], out: [], bl: [] }; return a.soc; };
  const del = (arr, k) => { const i = arr.indexOf(k); if (i >= 0) arr.splice(i, 1); };
  const reps = new Map(); // кто сколько жалоб отправил за час

  async function view(m) {
    const s = soc(m.acc);
    const row = async k => {
      const a = await ACC.get(k); if (!a || a.deleted) return null;
      const o = onlineOf(k);
      return { name: a.disp, online: !!o, room: o && o.room ? o.room : null, games: a.save.games, wins: a.save.wins };
    };
    const all = async list => (await Promise.all(list.map(row))).filter(Boolean);
    return { friends: await all(s.fr), incoming: await all(s.inc), outgoing: await all(s.out), blocks: await all(s.bl) };
  }
  async function get(tok) { const m = await ACC.me(tok); return m ? view(m) : { err: 'auth' }; }

  async function act(tok, op, name) {
    const m = await ACC.me(tok); if (!m) return { err: 'auth' };
    const t = ACC.keyOf(name), other = t.length >= 3 ? await ACC.get(t) : null;
    if (!other || other.deleted) return { err: 'Игрок не найден' };
    if (t === m.key) return { err: 'Это вы сами' };
    const s = soc(m.acc), o = soc(other);
    const save = async () => { await ACC.put(m.key, m.acc); await ACC.put(t, other); };
    if (op === 'add') {
      if (s.bl.includes(t) || o.bl.includes(m.key)) return { err: 'Невозможно отправить запрос этому игроку' };
      if (s.fr.includes(t)) return { err: 'Вы уже друзья' };
      if (s.out.includes(t)) return { err: 'Запрос уже отправлен' };
      if (s.fr.length >= MAX_FR) return { err: 'Список друзей заполнен' };
      if (s.inc.includes(t)) op = 'accept';
      else { s.out.push(t); o.inc.push(m.key); let drop = null; if (o.inc.length > MAX_INC) drop = o.inc.shift(); await save(); if (drop) { const d = await ACC.get(drop); if (d) { del(soc(d).out, t); await ACC.put(drop, d); } } return view(m); }
    }
    if (op === 'accept') {
      if (!s.inc.includes(t)) return { err: 'Такого запроса нет' };
      if (s.bl.includes(t) || o.bl.includes(m.key)) return { err: 'Невозможно принять запрос' };
      if ((s.fr.length >= MAX_FR && !s.fr.includes(t)) || (o.fr.length >= MAX_FR && !o.fr.includes(m.key))) return { err: 'Список друзей заполнен' };
      del(s.inc, t); del(o.out, m.key); if (!s.fr.includes(t)) s.fr.push(t); if (!o.fr.includes(m.key)) o.fr.push(m.key);
      await save(); return view(m);
    }
    if (op === 'remove') { // отклонить, отменить запрос или удалить из друзей
      [s, o].forEach((x, i) => { const k = i ? m.key : t; del(x.fr, k); del(x.inc, k); del(x.out, k); });
      await save(); return view(m);
    }
    if (op === 'block') {
      if (!s.bl.includes(t)) { if (s.bl.length >= MAX_BL) return { err: 'Чёрный список заполнен' }; s.bl.push(t); }
      [s, o].forEach((x, i) => { const k = i ? m.key : t; del(x.fr, k); del(x.inc, k); del(x.out, k); });
      await save(); return view(m);
    }
    if (op === 'unblock') { del(s.bl, t); await save(); return view(m); }
    return { err: 'Неизвестное действие' };
  }

  async function report(tok, name, reason, text) {
    const m = await ACC.me(tok); if (!m) return { err: 'auth' };
    const t = ACC.keyOf(name), other = t.length >= 3 ? await ACC.get(t) : null;
    if (!other || other.deleted) return { err: 'Игрок не найден' };
    if (t === m.key) return { err: 'Нельзя пожаловаться на себя' };
    if (!REASONS[reason]) return { err: 'Выберите причину' };
    const now = Date.now(), mine = (reps.get(m.key) || []).filter(x => now - x < 3600000);
    if (mine.length >= MAX_REP_HOUR) return { err: 'Слишком много жалоб, попробуйте позже' };
    const rk = m.key + '>' + t; if (now - (reps.get(rk) || 0) < 600000) return { err: 'Вы уже жаловались на этого игрока' }; reps.set(rk, now);
    mine.push(now); reps.set(m.key, mine);
    const body = String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 300);
    await ACC.put('rep/' + now + '-' + crypto.randomBytes(3).toString('hex'), { from: m.acc.disp, target: other.disp, reason, text: body, at: now, status: 'open' });
    return { ok: 1 };
  }
  return { get, act, report, REASONS };
};
