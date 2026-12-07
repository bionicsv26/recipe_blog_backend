import { Prisma } from '@prisma/client';

/**
 * Возвращает имена полей, нарушивших уникальность, либо null, если ошибка
 * не P2002. Позволяет отдавать осмысленное 409 вместо generic-сообщения
 * глобального фильтра.
 *
 * Пустой массив означает P2002 без указанного target — конфликт есть,
 * поле неизвестно.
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
