import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { limitField } from './query.schema';

export const LimitQuerySchema = z.object({
  limit: limitField(50, 10),
});

export class LimitQueryDto extends createZodDto(LimitQuerySchema) {}
