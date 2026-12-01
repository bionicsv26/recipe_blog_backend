import { createZodDto } from 'nestjs-zod';
import {
  PasswordSchema,
  ExistingPasswordSchema,
  EmailSchema,
} from './password.schema';
import { z } from 'zod';

// Схема регистрации
export const RegisterSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,
  username: z
    .string()
    .min(3, { message: 'Username must be at least 3 characters' })
    .max(30, { message: 'Username cannot exceed 30 characters' })
    .regex(/^[a-zA-Zа-яА-ЯёЁ0-9_-]+$/, {
      message:
        'Username can only contain Latin or Cyrillic letters, numbers, underscores and hyphens',
    }),
  firstName: z.string().trim().max(50).optional(),
  lastName: z.string().trim().max(50).optional(),
  bio: z
    .string()
    .max(300, { message: 'Bio cannot exceed 300 characters' })
    .optional(),
});

// Схема логина
export const LoginSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1, { message: 'Password is required' }),
});

// Схема смены пароля
export const ChangePasswordSchema = z
  .object({
    currentPassword: ExistingPasswordSchema,
    newPassword: PasswordSchema,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password must be different from current password',
    path: ['newPassword'],
  });

// Генерация DTO-классов для внедрения типов в контроллеры
export class RegisterDto extends createZodDto(RegisterSchema) {}
export class LoginDto extends createZodDto(LoginSchema) {}
export class ChangePasswordDto extends createZodDto(ChangePasswordSchema) {}
