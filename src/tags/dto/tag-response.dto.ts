import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const TagSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  createdAt: z.string().meta({ format: 'date-time' }),
});

export const TagWithCountSchema = TagSchema.extend({
  _count: z.object({ recipes: z.number().int() }),
});

export class TagResponseDto extends createZodDto(TagSchema) {}
export class TagWithCountResponseDto extends createZodDto(TagWithCountSchema) {}
