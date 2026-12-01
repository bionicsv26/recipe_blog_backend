import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { PasswordSchema, EmailSchema } from './password.schema';

export const ForgotPasswordSchema = z.object({
  email: EmailSchema,
});

export const ResetPasswordSchema = z.object({
  // AUTH-35: токен — 64 hex-символа (randomBytes(32).toString('hex')).
  token: z.string().regex(/^[a-f0-9]{64}$/, {
    message: 'Некорректный формат токена сброса',
  }),
  newPassword: PasswordSchema,
});

export class ForgotPasswordDto extends createZodDto(ForgotPasswordSchema) {}
export class ResetPasswordDto extends createZodDto(ResetPasswordSchema) {}
