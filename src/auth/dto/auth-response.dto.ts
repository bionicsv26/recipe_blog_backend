import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * Тело ответа login/register/refresh.
 *
 * Refresh-токен в тело НЕ входит: он выдаётся в httpOnly cookie
 * с path=/auth и недоступен из JS.
 */
export const AuthTokensSchema = z.object({
  accessToken: z.string().meta({
    description: 'JWT access-токен, короткоживущий',
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
  }),
});

export class AuthTokensResponseDto extends createZodDto(AuthTokensSchema) {}
