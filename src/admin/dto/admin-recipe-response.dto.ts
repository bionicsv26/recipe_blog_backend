import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { RecipeSummarySchema } from '../../recipes/dto/recipe-response.dto';
import { UserRefSchema } from '../../common/dto/user-ref.dto';
import { PaginationMetaSchema } from '../../common/dto/pagination-response.dto';

// Админ видит роль автора — расширяем автора, не трогая публичный контракт
const AdminAuthorSchema = UserRefSchema.extend({
  role: z.enum(['USER', 'CHEF', 'MODERATOR', 'ADMIN']),
});

export const AdminRecipeSchema = RecipeSummarySchema.extend({
  author: AdminAuthorSchema,
});

export const AdminRecipeListResponseSchema = z.object({
  items: z.array(AdminRecipeSchema),
  meta: PaginationMetaSchema,
});

export class AdminRecipeListResponseDto extends createZodDto(
  AdminRecipeListResponseSchema,
) {}
