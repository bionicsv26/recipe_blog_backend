import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { pageField, limitField } from '../../common/dto/query.schema';

export const QueryFavoritesSchema = z.object({
  page: pageField,
  limit: limitField(50, 10),
});

export class QueryFavoritesDto extends createZodDto(QueryFavoritesSchema) {}
