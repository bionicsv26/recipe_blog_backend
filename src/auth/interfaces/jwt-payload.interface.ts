import { Role } from '@prisma/client';

export interface JwtPayload {
  sub: string;
  email: string;
  role: Role;
}

export interface JwtRefreshPayload extends JwtPayload {
  jti: string; // Token ID для хранения и проверки в Redis
  /**
   * AUTH-16: идентификатор цепочки ротаций. Создаётся при логине,
   * сохраняется через refresh. Опционален: токены до внедрения его не имеют.
   */
  family?: string;
}
