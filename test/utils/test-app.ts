import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { SchedulerRegistry } from '@nestjs/schedule';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/bootstrap';

export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();

  // Cron не должен стрелять во время прогона: EVERY_MINUTE (views) и 03:00 (cleanup)
  // ломают детерминизм. Поведение cron проверяется прямым вызовом метода в PR10/PR11.
  for (const job of app.get(SchedulerRegistry).getCronJobs().values()) {
    await job.stop();
  }

  return app;
}
