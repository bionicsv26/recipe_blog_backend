import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { ZodValidationPipe } from 'nestjs-zod';

export function configureApp(app: NestExpressApplication): void {
  const config = app.get(ConfigService);

  // B2: доверяем ровно N прокси. `true` доверял бы любому пиру, и подделка
  // X-Forwarded-For обходила бы throttler и дедупликацию просмотров.
  app.set('trust proxy', config.get<number>('TRUST_PROXY_HOPS', 0));

  // B5: CSP выключен — ответы JSON, а CSP ломает Swagger UI.
  // Включение CSP — шаг 3.4, вместе с гейтингом Swagger по NODE_ENV.
  app.use(helmet({ contentSecurityPolicy: false }));

  app.use(cookieParser());
  app.useGlobalPipes(new ZodValidationPipe());

  // B1 / AUTH-05: whitelist вместо origin: true с credentials.
  const origins = config
    .get<string>('CORS_ORIGINS', 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({ origin: origins, credentials: true });
}
