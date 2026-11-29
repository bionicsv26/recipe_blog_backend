import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';
import { setupSwagger } from './config/swagger.config';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  configureApp(app);

  app.enableShutdownHooks();

  // Swagger документация
  setupSwagger(app);

  await app.listen(process.env.PORT ?? 3000);
}

void bootstrap();
