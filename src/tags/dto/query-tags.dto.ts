import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { limitField, textField } from '../../common/dto/query.schema';

export const QueryTagsSchema = z.object({
  search: textField(50),
  limit: limitField(100, 20),
});

export class QueryTagsDto extends createZodDto(QueryTagsSchema) {}
