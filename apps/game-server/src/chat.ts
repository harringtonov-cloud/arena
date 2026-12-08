export const MAX_CHAT_LENGTH = 120;
const URL_RE = /(https?:\/\/|www\.)\S+/giu;

/** Список запрещённых слов задаётся при запуске (env CHAT_BLOCKLIST, через запятую); по умолчанию пуст. */
export const parseBlocklist = (s: string | undefined): string[] => (s ?? '').split(',').map((w) => w.trim().toLowerCase()).filter((w) => w.length >= 3);

/** Очищает сообщение: управляющие символы, ссылки, запрещённые слова, длина. null — слать нечего. */
export function cleanChat(raw: unknown, blocklist: readonly string[] = []): string | null {
  if (typeof raw !== 'string' || raw.length > 600) return null;
  let t = raw.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(URL_RE, '***');
  for (const w of blocklist) {
    const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(esc, 'giu'), '*'.repeat(w.length));
  }
  t = t.slice(0, MAX_CHAT_LENGTH).trim();
  return t.length > 0 ? t : null;
}
