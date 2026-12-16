import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const AdminQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(15),
});

export class AdminQueryDto extends createZodDto(AdminQuerySchema) {}
