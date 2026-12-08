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

  /**
   * PRISMA-02: порог медленного запроса. В проде выше, чтобы не шуметь,
   * но детекция работает — раньше она была выключена именно там, где нужна.
   */
  private readonly slowQueryMs = Number(
    process.env.SLOW_QUERY_MS ??
      (process.env.NODE_ENV === 'production' ? 500 : 200),
  );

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

  /**
   * Подключается и подписывается на события движка.
   *
   * query-события эмитятся всегда (уровень задан в конструкторе), поэтому
   * слушатель нужен в любом окружении: без него остаётся только overhead.
   * Логируется текст SQL с плейсхолдерами — значения параметров не попадают.
   */
  async onModuleInit(): Promise<void> {
    await this.$connect();

    this.$on('warn', (event) => {
      this.logger.warn(event.message);
    });

    this.$on('query', (event) => {
      if (event.duration >= this.slowQueryMs) {
        this.logger.warn(`Slow query ${event.duration}ms: ${event.query}`);
      }
    });

    this.logger.log('✅ Успешное подключение к базе данных (PostgreSQL)');
  }

  /**
   * Закрывает пул соединений при остановке приложения.
   */
  async onModuleDestroy(): Promise<void> {
    this.logger.log(
      '🛑 Получен сигнал завершения. Закрываем соединения с БД...',
    );
    await this.$disconnect();
  }
}
