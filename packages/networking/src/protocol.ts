/** Имена сообщений между клиентом и игровым сервером. */
export const MSG = {
  command: 'cmd', // клиент -> сервер: ClientCommand
  snapshot: 'snap', // сервер -> клиент: Snapshot (15 Гц)
  start: 'start', // сервер -> клиент: StartInfo при входе
  roster: 'roster', // сервер -> клиенты: кто занимает какого героя
  chat: 'chat', // клиент -> сервер: {text, scope}; сервер -> клиенты: ChatMessage
  bye: 'bye', // клиент -> сервер: осознанный выход (без ожидания переподключения)
} as const;
export const PROTOCOL_VERSION = 1;
export const SNAPSHOT_HZ = 15;
export const RECONNECT_SECONDS = 30;
