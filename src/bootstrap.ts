import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { ZodValidationPipe } from 'nestjs-zod';
import { DecimalToNumberInterceptor } from './common/interceptors/decimal-to-number.interceptor';

export function configureApp(app: NestExpressApplication): void {
  const config = app.get(ConfigService);

  app.set('trust proxy', config.get<number>('TRUST_PROXY_HOPS', 0));

  // B5: CSP включён. frame-ancestors защищает от clickjacking.
  // Swagger выключен в проде (main.ts), поэтому CSP не ломает /docs.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'https:'],
          frameAncestors: ["'self'"],
        },
      },
    }),
  );

  app.use(cookieParser());
  app.useGlobalPipes(new ZodValidationPipe());
  app.useGlobalInterceptors(new DecimalToNumberInterceptor());

  const origins = config
    .get<string>('CORS_ORIGINS', 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({ origin: origins, credentials: true });
}
