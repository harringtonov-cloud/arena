import 'reflect-metadata';
import {
  Body, CanActivate, Catch, Controller, ExecutionContext, Get, HttpCode, Inject, Injectable, Module, Param, Patch, Post, Query, Req, UseGuards,
  type ArgumentsHost, type DynamicModule, type ExceptionFilter,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { timingSafeEqual } from 'node:crypto';
import { verifyAccessToken, type AccessClaims } from '@legends/auth';
import { AccountsService, type MatchResult } from '../core/accounts';
import type { Pool } from '../core/db';
import { AttemptLimiter } from '../core/ratelimit';
import { AppError } from '../core/validation';

export interface ApiConfig { jwtSecret: string; internalKey: string; corsOrigin: string; registerPerMinute?: number }
const CONFIG = 'CONFIG';
type Req = { headers: Record<string, string | undefined>; ip?: string; account?: AccessClaims };

const loginLimiter = (): AttemptLimiter => new AttemptLimiter(10, 60_000);

@Injectable()
class AuthGuard implements CanActivate {
  constructor(@Inject(CONFIG) private readonly cfg: ApiConfig) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Req>();
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    const claims = m ? await verifyAccessToken(this.cfg.jwtSecret, m[1]!) : null;
    if (!claims) throw new AppError(401, 'unauthorized', 'Нужно войти');
    req.account = claims;
    return true;
  }
}

@Controller('auth')
class AuthController {
  private readonly loginRl = loginLimiter();
  private readonly regRl: AttemptLimiter;
  constructor(@Inject(AccountsService) private readonly accounts: AccountsService, @Inject(CONFIG) cfg: ApiConfig) { this.regRl = new AttemptLimiter(cfg.registerPerMinute ?? 5, 60_000); }
  @Post('register') @HttpCode(201)
  async register(@Body() b: { nickname?: unknown; password?: unknown }, @Req() req: Req) {
    if (!this.regRl.take(req.ip ?? '?')) throw new AppError(429, 'too_many', 'Слишком много попыток, подождите минуту');
    return this.accounts.register(b?.nickname, b?.password);
  }
  @Post('login') @HttpCode(200)
  async login(@Body() b: { nickname?: unknown; password?: unknown }, @Req() req: Req) {
    const key = `${req.ip ?? '?'}|${String(b?.nickname ?? '').toLowerCase()}`;
    if (!this.loginRl.take(key)) throw new AppError(429, 'too_many', 'Слишком много попыток, подождите минуту');
    return this.accounts.login(b?.nickname, b?.password);
  }
  @Post('refresh') @HttpCode(200)
  async refresh(@Body() b: { refreshToken?: unknown }) { return { tokens: await this.accounts.refresh(b?.refreshToken) }; }
  @Post('logout') @HttpCode(204)
  async logout(@Body() b: { refreshToken?: unknown }) { await this.accounts.logout(b?.refreshToken); }
}

@Controller('me')
@UseGuards(AuthGuard)
class MeController {
  constructor(@Inject(AccountsService) private readonly accounts: AccountsService) {}
  @Get() get(@Req() req: Req) { return this.accounts.profile(req.account!.sub); }
  @Patch() patch(@Req() req: Req, @Body() b: { nickname?: unknown; avatar?: unknown }) { return this.accounts.updateProfile(req.account!.sub, { nickname: b?.nickname, avatar: b?.avatar }); }
  @Get('matches') matches(@Req() req: Req, @Query('limit') limit?: string) { return this.accounts.history(req.account!.sub, Number(limit) || 20); }
}

@Controller('players')
class PlayersController {
  constructor(@Inject(AccountsService) private readonly accounts: AccountsService) {}
  @Get(':nickname') get(@Param('nickname') nickname: string) { return this.accounts.publicProfile(nickname); }
}

@Controller()
class SystemController {
  constructor(@Inject(AccountsService) private readonly accounts: AccountsService, @Inject(CONFIG) private readonly cfg: ApiConfig) {}
  @Get('health') health() { return { ok: true, service: 'api' }; }
  /** Только для игрового сервера: общий секрет в заголовке. */
  @Post('internal/matches') @HttpCode(200)
  async match(@Body() b: MatchResult, @Req() req: Req) {
    const got = Buffer.from(req.headers['x-internal-key'] ?? ''), want = Buffer.from(this.cfg.internalKey);
    if (got.length !== want.length || !timingSafeEqual(got, want)) throw new AppError(403, 'forbidden', 'Нет доступа');
    return this.accounts.recordMatch(b);
  }
}

@Catch()
class ErrorFilter implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<{ status(c: number): { json(b: unknown): void } }>();
    if (e instanceof AppError) { res.status(e.status).json({ error: { code: e.code, message: e.message } }); return; }
    const status = (e as { getStatus?: () => number }).getStatus?.();
    if (typeof status === 'number') { res.status(status).json({ error: { code: status === 404 ? 'not_found' : 'http_error', message: String((e as Error).message) } }); return; }
    console.error('api error:', e);
    res.status(500).json({ error: { code: 'internal', message: 'Внутренняя ошибка' } });
  }
}

@Module({})
class AppModule {}

function buildModule(cfg: ApiConfig, pool: Pool): DynamicModule {
  return {
    module: AppModule,
    controllers: [AuthController, MeController, PlayersController, SystemController],
    providers: [
      { provide: CONFIG, useValue: cfg },
      { provide: AccountsService, useValue: new AccountsService(pool, cfg.jwtSecret) },
      AuthGuard,
    ],
  };
}

export async function createApi(cfg: ApiConfig, pool: Pool) {
  if (cfg.internalKey.length < 16) throw new Error('INTERNAL_KEY должен быть не короче 16 символов');
  const app = await NestFactory.create(buildModule(cfg, pool), { logger: ['error', 'warn'] });
  (app.getHttpAdapter().getInstance() as { set(k: string, v: unknown): void }).set('trust proxy', 1);
  app.enableCors({ origin: cfg.corsOrigin === '*' ? true : cfg.corsOrigin.split(','), methods: ['GET', 'POST', 'PATCH', 'OPTIONS'] });
  app.useGlobalFilters(new ErrorFilter());
  return app;
}
