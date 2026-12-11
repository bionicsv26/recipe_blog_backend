import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  JwtPayload,
  JwtRefreshPayload,
} from './interfaces/jwt-payload.interface';
import { AuthTokens } from './interfaces/tokens.interface';
import { Prisma, Role } from '@prisma/client';
import { ChangePasswordDto, LoginDto, RegisterDto } from './dto/auth.dto';
import { ForgotPasswordDto, ResetPasswordDto } from './dto/password-reset.dto';
import { MailService } from '../mail/mail.service';
import { conflict } from '../common/utils/prisma-conflict.util';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
    private readonly mailService: MailService,
  ) {}

  /**
   * Регистрирует пользователя, создаёт профиль и открывает первую сессию.
   *
   * AUTH-13: предварительные проверки не атомарны — два параллельных запроса
   * проходят их оба. Авторитетен уникальный индекс в БД, поэтому P2002
   * переводится в осмысленный 409 вместо generic-сообщения фильтра.
   * Pre-check оставлен как быстрый путь: argon2 дорогой, не считаем его
   * для заведомых дублей.
   *
   * @throws ConflictException если email или username уже заняты
   */
  async register(dto: RegisterDto): Promise<AuthTokens> {
    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true },
    });

    if (existingUser) {
      throw conflict('User with this email already exists');
    }

    const existingProfile = await this.prisma.profile.findUnique({
      where: { username: dto.username },
      select: { id: true },
    });

    if (existingProfile) {
      throw conflict('Username is already taken');
    }

    const passwordHash = await argon2.hash(dto.password);

    const user = await this.prisma.user
      .create({
        data: {
          email: dto.email,
          passwordHash,
          profile: {
            create: {
              username: dto.username,
              bio: dto.bio,
              // AUTH-10: поля принимались в DTO, но не сохранялись.
              firstName: dto.firstName,
              lastName: dto.lastName,
            },
          },
        },
      })
      .catch((error: unknown) => {
        throw this.mapRegistrationConflict(error);
      });

    // AUTH-37: приветственное письмо — фоновая задача. Сбой SMTP не должен
    // превращать успешную регистрацию в 500: пользователь уже создан в БД.
    void this.mailService
      .sendWelcomeEmail(user.email, dto.username)
      .catch((error: unknown) => {
        this.logger.warn(
          `Приветственное письмо не отправлено для ${user.id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });

    return this.generateAndSaveTokens(user.id, user.email, user.role);
  }

  /**
   * Переводит P2002 в 409 с указанием конкретного занятого поля.
   * Остальные ошибки пропускает без изменений — их обработает глобальный фильтр.
   */
  private mapRegistrationConflict(error: unknown): Error {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      const target = error.meta?.target;
      const fields = Array.isArray(target) ? target : [];

      return fields.some((field) => field === 'username')
        ? conflict('Username is already taken')
        : conflict('User with this email already exists');
    }

    return error instanceof Error ? error : new Error(String(error));
  }

  /**
   * Проверяет учётные данные и открывает сессию.
   *
   * Ответ намеренно одинаков для «нет пользователя», «неактивен» и
   * «неверный пароль» — чтобы не раскрывать существование аккаунта.
   *
   * @throws UnauthorizedException при любых неверных данных
   */
  async login(dto: LoginDto): Promise<AuthTokens> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const isPasswordValid = await argon2.verify(
      user.passwordHash,
      dto.password,
    );
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.generateAndSaveTokens(user.id, user.email, user.role);
  }

  /**
   * Обновляет пару токенов с ротацией refresh-токена.
   *
   * Порядок операций важен:
   * 1. Пользователь проверяется первым — при отказе старый токен остаётся
   *    нетронутым, и транзиентная ошибка БД не разлогинивает человека.
   * 2. Новые токены подписываются до ротации: если ротация не пройдёт,
   *    они отбрасываются, а состояние в Redis не меняется.
   * 3. Ротация выполняется одним атомарным скриптом (AUTH-03), поэтому
   *    повторное использование токена обнаруживается, а не создаёт вторую сессию.
   *
   * @throws UnauthorizedException если пользователь неактивен либо токен
   *         невалиден, истёк или уже был использован
   */
  async refreshTokens(
    userId: string,
    jti: string,
    family?: string,
  ): Promise<AuthTokens> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('User no longer exists or is inactive');
    }

    const newTokenId = crypto.randomUUID();

    // AUTH-16: легаси-токен без family получает семейство при первой ротации.
    const nextFamily = family ?? crypto.randomUUID();

    const rotated = await this.redisService.rotateRefreshToken(
      userId,
      jti,
      newTokenId,
      this.refreshTtlSeconds(),
      nextFamily,
    );

    // AUTH-36: 401, не 403 — аутентификации нет, а не «нет прав».
    if (!rotated) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    // AUTH-40: подпись только после успешной ротации.
    return this.signTokens(
      user.id,
      user.email,
      user.role,
      newTokenId,
      nextFamily,
    );
  }

  /**
   * Завершает одну сессию. userId и jti берутся из JWT, поэтому
   * завершить чужую сессию невозможно.
   */
  async logout(userId: string, jti: string): Promise<void> {
    await this.redisService.invalidateRefreshToken(userId, jti);
  }

  /**
   * Завершает все сессии пользователя на всех устройствах.
   */
  async logoutAll(userId: string): Promise<void> {
    await this.redisService.invalidateAllUserSessions(userId);
  }

  /**
   * Отправляет письмо со ссылкой сброса пароля.
   *
   * Ответ одинаков независимо от того, существует ли email — чтобы
   * эндпоинт нельзя было использовать для перебора адресов.
   *
   * AUTH-38: письмо отправляется в фоне. При await сбой SMTP давал 500
   * для существующего адреса и 200 для несуществующего — разница кодов
   * раскрывала существование аккаунта, обходя защиту сообщением.
   */
  async forgotPassword(dto: ForgotPasswordDto): Promise<{ message: string }> {
    const message =
      'If this email exists, a password reset link has been sent.';

    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      include: { profile: true },
    });

    if (!user || !user.isActive) {
      return { message };
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    await this.redisService.savePasswordResetToken(user.id, resetToken, 900);

    void this.mailService
      .sendPasswordResetEmail(user.email, resetToken, user.profile?.username)
      .catch((error: unknown) => {
        this.logger.warn(
          `Письмо сброса не отправлено для ${user.id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });

    return { message };
  }

  /**
   * Устанавливает новый пароль по токену сброса.
   *
   * Токен одноразовый: удаляется после применения. Все активные сессии
   * завершаются — украденная сессия не переживает сброс пароля.
   *
   * @throws BadRequestException если токен невалиден или истёк
   */
  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    const userId = await this.redisService.getUserIdByPasswordResetToken(
      dto.token,
    );

    if (!userId) {
      throw new BadRequestException('Invalid or expired password reset token');
    }

    const newPasswordHash = await argon2.hash(dto.newPassword);

    // 1. Обновляем пароль в базе
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: newPasswordHash },
    });

    // 2. Удаляем использованный токен сброса
    await this.redisService.invalidatePasswordResetToken(dto.token);

    // 3. Завершаем все активные сессии на всех устройствах
    await this.redisService.invalidateAllUserSessions(userId);

    return {
      message:
        'Password has been reset successfully. Please log in with your new password.',
    };
  }

  /**
   * Меняет пароль по текущему паролю.
   *
   * AUTH-02: после смены пароля все сессии пользователя отзываются —
   * атакующий с украденным refresh-токеном теряет доступ.
   * Без этого владелец мог бы сменить пароль, а сессия вора жила
   * ещё неделю (до истечения TTL).
   *
   * @throws UnauthorizedException если пользователь не найден
   * @throws BadRequestException если текущий пароль неверен
   */
  async changePassword(userId: string, dto: ChangePasswordDto): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Пользователь не найден');
    }

    const isPasswordValid = await argon2.verify(
      user.passwordHash,
      dto.currentPassword,
    );
    if (!isPasswordValid) {
      throw new BadRequestException('Неверный текущий пароль');
    }

    const newPasswordHash = await argon2.hash(dto.newPassword);

    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: newPasswordHash },
    });

    // AUTH-02: отзыв всех сессий
    await this.redisService.invalidateAllUserSessions(userId);
  }

  /**
   * Время жизни refresh-токена в секундах (по умолчанию 7 дней).
   * Единый источник для подписи JWT и TTL в Redis — раньше они
   * читались независимо и могли разойтись.
   */
  private refreshTtlSeconds(): number {
    return Number(
      this.configService.get<number>('JWT_REFRESH_EXPIRATION', 604800),
    );
  }

  /**
   * Только подписывает пару токенов, без записи в Redis.
   *
   * Вызывается после успешной ротации: подпись не выполняется для
   * отклонённого запроса (AUTH-40).
   *
   * @param tokenId jti для refresh-токена
   * @param family идентификатор цепочки ротаций
   */
  private async signTokens(
    userId: string,
    email: string,
    role: Role,
    tokenId: string,
    family: string,
  ): Promise<AuthTokens> {
    const payload: JwtPayload = { sub: userId, email, role };
    const refreshPayload: JwtRefreshPayload = {
      ...payload,
      jti: tokenId,
      family,
    };

    const accessExpiration = Number(
      this.configService.get<number>('JWT_ACCESS_EXPIRATION', 900),
    );

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
        expiresIn: accessExpiration,
      }),
      this.jwtService.signAsync(refreshPayload, {
        secret: this.configService.get<string>('JWT_REFRESH_SECRET'),
        expiresIn: this.refreshTtlSeconds(),
      }),
    ]);

    return { accessToken, refreshToken };
  }

  /**
   * Подписывает токены и открывает новую сессию.
   * Используется при регистрации и входе; refresh идёт через rotateRefreshToken.
   */
  private async generateAndSaveTokens(
    userId: string,
    email: string,
    role: Role,
  ): Promise<AuthTokens> {
    const tokenId = crypto.randomUUID();
    const family = crypto.randomUUID();
    const tokens = await this.signTokens(userId, email, role, tokenId, family);

    const evicted = await this.redisService.saveRefreshToken(
      userId,
      tokenId,
      this.refreshTtlSeconds(),
      family,
    );

    if (evicted.length > 0) {
      this.logger.log(
        `AUTH-15: вытеснено ${evicted.length} старых сессий пользователя ${userId}`,
      );
    }

    return tokens;
  }
}
