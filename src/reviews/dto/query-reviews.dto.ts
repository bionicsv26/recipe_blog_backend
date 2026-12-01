import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageField, limitField } from '../../common/dto/query.schema';

export const QueryReviewsSchema = z.object({
  page: pageField,
  limit: limitField(50, 10),
});

export class QueryReviewsDto extends createZodDto(QueryReviewsSchema) {}
