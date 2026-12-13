import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** Ответ-подтверждение без полезной нагрузки. */
export const MessageSchema = z.object({
  message: z.string().meta({ example: 'Recipe deleted successfully' }),
});

export class MessageResponseDto extends createZodDto(MessageSchema) {}
