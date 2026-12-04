/** Имена сообщений между клиентом и игровым сервером. Колизеус-комната появится в фазе 5. */
export const MSG = {
  command: 'cmd',
  snapshot: 'snap',
  matchStart: 'start',
  matchEnd: 'end',
} as const;
export const PROTOCOL_VERSION = 1;
