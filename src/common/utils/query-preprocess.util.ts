/**
 * Препроцессоры query-параметров.
 * Express отдаёт строку при одном значении и массив при нескольких,
 * а сброшенный фильтр приходит пустой строкой — Zod должен видеть undefined.
 */
export const emptyToUndefined = (val: unknown): unknown => {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  return val;
};

export const toArray = (val: unknown): unknown => {
  if (val === undefined || val === null || val === '') return undefined;
  return Array.isArray(val) ? val : [val];
};
