import { z } from 'zod';

/** Ссылка на пользователя: author рецепта и user отзыва — одна форма. */
export const UserRefSchema = z.object({
  id: z.uuid(),
  profile: z
    .object({
      username: z.string(),
      avatarUrl: z.string().nullable(),
    })
    .nullable(),
});
