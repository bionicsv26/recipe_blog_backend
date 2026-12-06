import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { Transporter } from 'nodemailer';
import * as handlebars from 'handlebars';
import * as fs from 'fs';
import * as path from 'path';

@Injectable()
export class MailService implements OnModuleInit {
  private readonly transporter: Transporter;
  private readonly logger = new Logger(MailService.name);
  private readonly templateCache = new Map<
    string,
    handlebars.TemplateDelegate
  >();

  constructor(private readonly configService: ConfigService) {
    const host = this.configService.get<string>('SMTP_HOST', 'localhost');
    const port = Number(this.configService.get<number>('SMTP_PORT', 465));
    const user = this.configService.get<string>('SMTP_USER');
    const pass = this.configService.get<string>('SMTP_PASSWORD');

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: user && pass ? { user, pass } : undefined,

      // Без таймаутов nodemailer ждёт до 2 минут на соединение и до 10 минут
      // на сокет. Недоступный SMTP держал бы фоновую отправку минутами.
      connectionTimeout: 10_000,
      greetingTimeout: 5_000,
      socketTimeout: 30_000,
    });
  }

  /**
   * Проверяет SMTP в фоне, не блокируя старт приложения.
   * Раньше await verify() задерживал boot на весь таймаут соединения.
   * Недоступность почты — degraded-режим, а не причина не подняться.
   */
  onModuleInit(): void {
    void this.transporter
      .verify()
      .then(() => {
        this.logger.log('SMTP connection verified successfully');
      })
      .catch((error: unknown) => {
        this.logger.warn(
          `SMTP недоступен: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
  }

  /**
   * Компилирует и кеширует шаблон.
   * Ищет сначала рядом со скомпилированным файлом (dist/mail/templates),
   * затем в исходниках — это покрывает запуск через ts-node.
   *
   * @throws Error если шаблон не найден ни по одному пути
   */
  private getTemplate(templateName: string): handlebars.TemplateDelegate {
    const cached = this.templateCache.get(templateName);
    if (cached) {
      return cached;
    }

    let templatePath = path.join(__dirname, 'templates', `${templateName}.hbs`);

    if (!fs.existsSync(templatePath)) {
      templatePath = path.join(
        process.cwd(),
        'src',
        'mail',
        'templates',
        `${templateName}.hbs`,
      );
    }

    if (!fs.existsSync(templatePath)) {
      throw new Error(`Email template not found: ${templateName}`);
    }

    const compiled = handlebars.compile(fs.readFileSync(templatePath, 'utf8'));
    this.templateCache.set(templateName, compiled);

    return compiled;
  }

  /**
   * Адрес отправителя: SMTP_FROM, иначе SMTP_USER.
   */
  private resolveFrom(): string | undefined {
    return (
      this.configService.get<string>('SMTP_FROM') ||
      this.configService.get<string>('SMTP_USER')
    );
  }

  /**
   * Отправляет письмо со ссылкой сброса пароля.
   *
   * Ошибки не пробрасываются: сбой почты не должен ломать auth-операции
   * и тем более раскрывать существование аккаунта через код ответа.
   * Подготовка шаблона внутри try — раньше getTemplate стоял снаружи
   * и его ошибка уходила наружу.
   */
  async sendPasswordResetEmail(
    to: string,
    token: string,
    username?: string,
  ): Promise<void> {
    try {
      const frontendUrl = this.configService.get<string>(
        'FRONTEND_URL',
        'http://localhost:5173',
      );
      const resetUrl = `${frontendUrl}/auth/reset-password?token=${token}`;

      const html = this.getTemplate('reset-password')({
        username,
        resetUrl,
        expiresInMinutes: 15,
      });

      await this.transporter.sendMail({
        from: this.resolveFrom(),
        to,
        subject: 'Сброс пароля — Recipe Blog',
        html,
      });

      this.logger.log(`Password reset email sent to ${to}`);
    } catch (error) {
      this.logger.error(
        `Failed to send password reset email to ${to}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Отправляет приветственное письмо после регистрации.
   * Ошибки не пробрасываются — см. sendPasswordResetEmail.
   */
  async sendWelcomeEmail(to: string, username?: string): Promise<void> {
    try {
      const frontendUrl = this.configService.get<string>(
        'FRONTEND_URL',
        'http://localhost:5173',
      );

      const html = this.getTemplate('welcome')({
        username,
        appUrl: frontendUrl,
      });

      await this.transporter.sendMail({
        from: this.resolveFrom(),
        to,
        subject: 'Добро пожаловать в Recipe Blog! 🍳',
        html,
      });

      this.logger.log(`Welcome email sent to ${to}`);
    } catch (error) {
      this.logger.error(
        `Failed to send welcome email to ${to}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
