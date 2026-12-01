import { z } from 'zod';

// Query-параметры всегда строки. Пустая строка (?page=) означает
// «параметр не передан», а не ноль — иначе z.coerce.number() даст 0 и 400.
const emptyToUndefined = (val: unknown) => {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  return val;
};

export const pageField = z.preprocess(
  emptyToUndefined,
  z.coerce
    .number({ message: 'page должен быть числом' })
    .int({ message: 'page должен быть целым' })
    .min(1, { message: 'page начинается с 1' })
    .max(1000, { message: 'Слишком глубокая страница' })
    .default(1),
);

export const limitField = (max = 100, def = 20) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce
      .number({ message: 'limit должен быть числом' })
      .int({ message: 'limit должен быть целым' })
      .min(1, { message: 'limit минимум 1' })
      .max(max, { message: `limit максимум ${max}` })
      .default(def),
  );

// Для search, ingredient, categorySlug, tagSlug — preprocess уже тримит.
export const textField = (max = 100) =>
  z.preprocess(
    emptyToUndefined,
    z
      .string()
      .max(max, { message: `Максимум ${max} символов` })
      .optional(),
  );

/**
 * REC-26: экранирует метасимволы LIKE. Prisma передаёт строку параметром,
 * но % и _ внутри параметра всё равно интерпретируются как wildcard.
 * Escape-символ в PostgreSQL по умолчанию — обратный слэш.
 */
export const escapeLike = (term: string): string =>
  term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
