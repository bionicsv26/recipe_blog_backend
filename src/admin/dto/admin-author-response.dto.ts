import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const AdminAuthorSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  avatarUrl: z.string().nullable(),
  role: z.enum(['USER', 'CHEF', 'MODERATOR', 'ADMIN']),
  recipesCount: z.number().int(),
});

export const AdminAuthorListResponseSchema = z.object({
  items: z.array(AdminAuthorSchema),
});

export class AdminAuthorListResponseDto extends createZodDto(
  AdminAuthorListResponseSchema,
) {}
