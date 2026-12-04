/** Общие константы симуляции. Клиент и сервер читают одни и те же значения. */
export const TICK_RATE = 30; // шагов симуляции в секунду на сервере
export const SNAPSHOT_RATE = 15; // снимков состояния клиентам в секунду
export const TEAM_SIZE = 5;
export const MAX_PLAYERS = TEAM_SIZE * 2;
export const MAX_COMMANDS_PER_SECOND = 30; // лимит команд от одного игрока
export const MAP_SIZE = { width: 200, height: 200 } as const; // игровые единицы
