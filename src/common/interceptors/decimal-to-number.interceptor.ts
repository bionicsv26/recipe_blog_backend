import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { Prisma } from '@prisma/client';

/**
 * Prisma Decimal сериализуется в JSON строкой ("5", "200.00").
 * Приводим к number на выходе API, чтобы контракт был единым:
 * вход принимает number (CreateRecipeDto.amount) — выход отдаёт number.
 */
@Injectable()
export class DecimalToNumberInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map((data) => this.normalize(data)));
  }

  private normalize(value: unknown): unknown {
    if (value instanceof Prisma.Decimal) return value.toNumber();
    if (Array.isArray(value)) return value.map((v) => this.normalize(v));
    if (value instanceof Date) return value;
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, this.normalize(v)]),
      );
    }
    return value;
  }
}
