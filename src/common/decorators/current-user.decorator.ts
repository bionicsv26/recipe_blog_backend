import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Role } from '@prisma/client';

export interface CurrentUserData {
  id: string;
  email: string;
  role: Role;
  jti?: string;
  family?: string;
}

/**
 * Пользователь из refresh-стратегии: `jti` гарантирован —
 * JwtRefreshStrategy отклоняет токен без него.
 */
export interface RefreshUserData extends CurrentUserData {
  jti: string;
}

export const CurrentUser = createParamDecorator(
  (data: keyof CurrentUserData | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest<{ user?: CurrentUserData }>();
    const user = request.user;

    return data ? user?.[data] : user;
  },
);
