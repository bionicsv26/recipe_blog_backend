import { Logger } from '@nestjs/common';
import { RecipesViewService } from './recipes-view.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

const HASH_KEY = 'recipe:views:pending';

const flatten = (data: Record<string, string>): string[] =>
  Object.entries(data).flat();

const setup = (data: Record<string, string>) => {
  const pipeline = {
    hincrby: jest.fn(),
    exec: jest.fn().mockResolvedValue([]),
  };

  const redis = {
    client: {
      eval: jest.fn().mockResolvedValue(flatten(data)),
      pipeline: jest.fn(() => pipeline),
      hincrby: jest.fn(),
    },
  };

  const prisma = {
    recipe: {
      findMany: jest
        .fn()
        .mockResolvedValue(Object.keys(data).map((id) => ({ id }))),
      update: jest.fn().mockReturnValue({}),
    },
    $transaction: jest.fn().mockResolvedValue([]),
  };

  const service = new RecipesViewService(
    redis as unknown as RedisService,
    prisma as unknown as PrismaService,
  );

  return { service, redis, prisma, pipeline };
};

describe('RecipesViewService', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  describe('VIEW-02 · атомарный забор дельт', () => {
    it('забирает хэш через eval, а не через pipeline', async () => {
      const { service, redis } = setup({ a: '1' });

      await service.syncViewsToDatabase();

      expect(redis.client.eval).toHaveBeenCalledWith(
        expect.stringContaining('HGETALL'),
        1,
        HASH_KEY,
      );
      expect(redis.client.pipeline).not.toHaveBeenCalled();
    });

    it('разбирает плоский массив в пары и инкрементирует', async () => {
      const { service, prisma } = setup({ a: '2', b: '3' });

      await service.syncViewsToDatabase();

      expect(
        prisma.recipe.update.mock.calls.map(
          (c) => c[0].data.viewsCount.increment,
        ),
      ).toEqual([2, 3]);
    });

    it('пустой хэш не трогает БД', async () => {
      const { service, prisma } = setup({});

      await service.syncViewsToDatabase();

      expect(prisma.recipe.findMany).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('VIEW-06 · чанкование синхронизации', () => {
    it('делит пачку на транзакции по 500', async () => {
      const data: Record<string, string> = {};
      for (let i = 0; i < 1200; i++) data[`id-${i}`] = '1';

      const { service, prisma } = setup(data);

      await service.syncViewsToDatabase();

      expect(prisma.$transaction).toHaveBeenCalledTimes(3);
      expect(prisma.$transaction.mock.calls.map((c) => c[0].length)).toEqual([
        500, 500, 200,
      ]);
    });
  });

  describe('Возврат дельт при сбое', () => {
    it('возвращает дельты одним pipeline, а не N вызовами', async () => {
      const { service, redis, prisma, pipeline } = setup({ a: '2', b: '3' });
      prisma.$transaction.mockRejectedValue(new Error('db down'));

      await service.syncViewsToDatabase();

      expect(pipeline.hincrby).toHaveBeenCalledTimes(2);
      expect(pipeline.hincrby).toHaveBeenCalledWith(HASH_KEY, 'a', 2);
      expect(pipeline.hincrby).toHaveBeenCalledWith(HASH_KEY, 'b', 3);
      expect(pipeline.exec).toHaveBeenCalledTimes(1);
      expect(redis.client.hincrby).not.toHaveBeenCalled();
    });

    it('отбрасывает дельты удалённых рецептов', async () => {
      const { service, prisma } = setup({ alive: '1', gone: '5' });
      prisma.recipe.findMany.mockResolvedValue([{ id: 'alive' }]);

      await service.syncViewsToDatabase();

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.$transaction.mock.calls[0][0]).toHaveLength(1);
    });
  });

  describe('VIEW-08 · атомарная дедупликация', () => {
    it('дедупликация и инкремент — один eval с двумя ключами', async () => {
      const { service, redis } = setup({});

      await service.incrementView('r1', 'ip-1');

      expect(redis.client.eval).toHaveBeenCalledWith(
        expect.stringContaining('HINCRBY'),
        2,
        'recipe:viewed:r1:ip-1',
        HASH_KEY,
        '3600',
        'r1',
      );
      expect(redis.client.eval).toHaveBeenCalledTimes(1);
    });
  });

  describe('VIEW-07 · защита от наложения', () => {
    it('повторный запуск во время синхронизации пропускается', async () => {
      const { service, redis, prisma } = setup({ a: '1' });

      let release: (() => void) | undefined;
      prisma.$transaction.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      );

      const first = service.syncViewsToDatabase();
      // Даём первому запуску дойти до заблокированной транзакции.
      await new Promise((resolve) => setImmediate(resolve));

      await service.syncViewsToDatabase();

      expect(redis.client.eval).toHaveBeenCalledTimes(1);

      release?.();
      await first;
    });

    it('после завершения следующий запуск проходит', async () => {
      const { service, redis } = setup({ a: '1' });

      await service.syncViewsToDatabase();
      await service.syncViewsToDatabase();

      expect(redis.client.eval).toHaveBeenCalledTimes(2);
    });
  });
});
