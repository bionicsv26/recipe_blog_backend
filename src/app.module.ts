import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { envValidationSchema } from './config/env.validation';
import { RedisModule } from './redis/redis.module';
import { AuthModule } from './auth/auth.module';
import { CaslModule } from './casl/casl.module';
import { APP_GUARD, APP_FILTER } from '@nestjs/core';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { MailModule } from './mail/mail.module';
import { RecipesModule } from './recipes/recipes.module';
import { UploadsModule } from './uploads/uploads.module';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'path';
import { CategoriesModule } from './categories/categories.module';
import { TagsModule } from './tags/tags.module';
import { FavoritesModule } from './favorites/favorites.module';
import { ReviewsModule } from './reviews/reviews.module';
import { ScheduleModule } from '@nestjs/schedule';
import { HealthModule } from './health/health.module';
import { UsersModule } from './users/users.module';
import { MediaModule } from './media/media.module';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';
import { RedisService } from './redis/redis.service';
import { RedisThrottlerStorage } from './throttler/redis-throttler.storage';
import { AdminModule } from './admin/admin.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envValidationSchema,
      validationOptions: {
        allowUnknown: true, // разрешает системные переменные ОС
        abortEarly: false, // выводит сразу весь список ошибок валидации при старте
      },
      expandVariables: true, // включает интерполяцию переменных вида ${POSTGRES_USER}
    }),
    ServeStaticModule.forRoot({
      rootPath: join(process.cwd(), 'uploads'),
      serveRoot: '/static', // Файлы будут доступны по адресу: http://localhost:3000/static/filename.jpg
      serveStaticOptions: {
        index: false,
      },
    }),
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisService],
      useFactory: (redis: RedisService) => ({
        throttlers: [
          {
            name: 'default',
            ttl: 60000,
            limit: 60,
          },
        ],
        // THROTTLE-02: счётчики в Redis — общие для всех реплик.
        storage: new RedisThrottlerStorage(redis),
      }),
    }),
    PrismaModule,
    RedisModule,
    AuthModule,
    CaslModule,
    MailModule,
    RecipesModule,
    UploadsModule,
    CategoriesModule,
    TagsModule,
    FavoritesModule,
    ReviewsModule,
    HealthModule,
    UsersModule,
    MediaModule,
    AdminModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // 1. Сначала отрабатывает ThrottlerGuard (отсекает спам до парсинга токенов)
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    // 2. Затем JwtAuthGuard проверяет авторизацию
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    { provide: APP_FILTER, useClass: PrismaExceptionFilter },
  ],
})
export class AppModule {}
