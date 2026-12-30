import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { emptyToUndefined } from '../../common/utils/query-preprocess.util';
import { textField } from '../../common/dto/query.schema';

const AdminQuerySchema = z.object({
  search: textField(100),
  authorId: z.preprocess(
    emptyToUndefined,
    z.uuid({ message: 'Invalid author UUID' }).optional(),
  ),
  createdFrom: z.preprocess(emptyToUndefined, z.iso.date().optional()),
  createdTo: z.preprocess(emptyToUndefined, z.iso.date().optional()),
  // getTimezoneOffset() клиента: UTC минус локальное, для Москвы -180.
  // Без него календарный день трактуется в UTC и сдвигается на границе суток.
  tzOffset: z.coerce.number().int().min(-840).max(840).default(0),
  status: z.preprocess(
    emptyToUndefined,
    z.enum(['all', 'published', 'drafts']).default('all'),
  ),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(15),
});

export class AdminQueryDto extends createZodDto(AdminQuerySchema) {}
