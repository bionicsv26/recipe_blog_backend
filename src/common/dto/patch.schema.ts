/**
 * TAG-09: PATCH {} проходит валидацию и приводит к холостой записи —
 * Prisma выполняет UPDATE без изменений, но трогает updatedAt.
 * Требуем хотя бы одно явно переданное поле.
 */
export const hasAtLeastOneField = (data: Record<string, unknown>): boolean =>
  Object.values(data).some((value) => value !== undefined);

export const AT_LEAST_ONE_FIELD_MESSAGE =
  'Нужно передать хотя бы одно поле для обновления';
