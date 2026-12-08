import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/**
 * Возвращает имена полей, нарушивших уникальность, либо null, если ошибка
 * не P2002. Пустой массив означает P2002 без указанного target.
 */
export function uniqueViolationFields(error: unknown): string[] | null {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  ) {
    const target = error.meta?.target;
    return Array.isArray(target) ? target.map(String) : [];
  }

  return null;
}

/**
 * CMN-05: единый конверт конфликта.
 *
 * statusCode указываем явно — при передаче объекта Nest использует его
 * как тело ответа целиком и не добавляет поле сам.
 * code = 'P2002' и для pre-check'ов тоже: для клиента это тот же класс
 * ошибки — нарушение уникальности, независимо от того, кто его обнаружил.
 */
export function conflict(message: string): ConflictException {
  return new ConflictException({ statusCode: 409, code: 'P2002', message });
}
