import type { ReportConfig } from './report';

/** Настройки, общие для комнат (задаются при запуске сервера). */
export const gameServerConfig: { jwtSecret?: string; report?: ReportConfig; allowGuests: boolean } = { allowGuests: true };
