import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    // Публичный маршрут не отключает аутентификацию, а делает её необязательной:
    // автор открывает свой черновик по тому же URL, что и аноним.
    // Раньше здесь был ранний return true, стратегия не запускалась вовсе
    // и @CurrentUser() оставался пустым даже с валидным токеном.
    return super.canActivate(context);
  }

  handleRequest<TUser = unknown>(
    err: unknown,
    user: TUser | null | false,
    _info: unknown,
    context: ExecutionContext,
  ): TUser {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // Нет токена или он невалиден — на публичном маршруте это аноним, не ошибка.
    // null здесь намеренный: параметр типа у passport формальный,实际控制
    // выполняется тем, что request.user остаётся пустым.
    if (isPublic) {
      return (user || null) as TUser;
    }

    if (err || !user) {
      throw err ?? new UnauthorizedException();
    }

    return user;
  }
}
