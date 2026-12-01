import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { limitField } from '../../common/dto/query.schema';

export const PopularTagsQuerySchema = z.object({
  limit: limitField(50, 10),
});

export class PopularTagsQueryDto extends createZodDto(PopularTagsQuerySchema) {}
