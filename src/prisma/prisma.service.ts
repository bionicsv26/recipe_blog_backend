import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

type PrismaLogConfig = [
  { emit: 'event'; level: 'query' },
  { emit: 'event'; level: 'warn' },
];

type PrismaOptions = {
  log: PrismaLogConfig;
  transactionOptions: {
    maxWait: number;
    timeout: number;
  };
};

@Injectable()
export class PrismaService
  extends PrismaClient<PrismaOptions>
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);
  private readonly SLOW_QUERY_MS = 200;

  constructor() {
    super({
      // error намеренно не подписан: severity определяет PrismaExceptionFilter
      // для HTTP и catch-блоки в cron. Иначе ожидаемые 409 попадают в error-логи.
      log: [
        { emit: 'event', level: 'query' },
        { emit: 'event', level: 'warn' },
      ],
      transactionOptions: {
        maxWait: 5000,
        timeout: 15000,
      },
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();

    this.$on('warn', (event) => {
      this.logger.warn(event.message);
    });

    if (process.env.NODE_ENV !== 'production') {
      this.$on('query', (event) => {
        if (event.duration >= this.SLOW_QUERY_MS) {
          this.logger.warn(`Slow query ${event.duration}ms: ${event.query}`);
        }
      });
    }

    this.logger.log('✅ Успешное подключение к базе данных (PostgreSQL)');
  }

  async onModuleDestroy(): Promise<void> {
    this.logger.log(
      '🛑 Получен сигнал завершения. Закрываем соединения с БД...',
    );
    await this.$disconnect();
  }
}
