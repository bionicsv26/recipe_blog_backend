import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { limitField } from '../../common/dto/query.schema';

export const SimilarRecipesQuerySchema = z.object({
  limit: limitField(10, 4),
});

export class SimilarRecipesQueryDto extends createZodDto(
  SimilarRecipesQuerySchema,
) {}
