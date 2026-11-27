import { RecipesViewService } from './recipes-view.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

describe('VIEW-06 · чанкование синхронизации', () => {
  it('делит пачку на транзакции по 500', async () => {
    const data: Record<string, string> = {};
    for (let i = 0; i < 1200; i++) data[`id-${i}`] = '1';

    const pipeline = {
      hgetall: jest.fn(),
      del: jest.fn(),
      exec: jest.fn().mockResolvedValue([[null, data]]),
    };
    const redisMock = {
      client: { pipeline: () => pipeline, hincrby: jest.fn() },
    };
    const prismaMock = {
      recipe: {
        findMany: jest
          .fn()
          .mockResolvedValue(Object.keys(data).map((id) => ({ id }))),
        update: jest.fn().mockReturnValue({}),
      },
      $transaction: jest.fn().mockResolvedValue([]),
    };

    const service = new RecipesViewService(
      redisMock as unknown as RedisService,
      prismaMock as unknown as PrismaService,
    );

    await service.syncViewsToDatabase();

    expect(prismaMock.$transaction).toHaveBeenCalledTimes(3);
    expect(prismaMock.$transaction.mock.calls.map((c) => c[0].length)).toEqual([
      500, 500, 200,
    ]);
  });
});
