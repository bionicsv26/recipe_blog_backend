import { BadRequestException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { UsersService } from './users.service';
import { PrismaService } from '../prisma/prisma.service';
import { MediaService } from '../media/media.service';
import { CaslAbilityFactory } from '../casl/casl-ability.factory';
import type { CurrentUserData } from '../common/decorators/current-user.decorator';
import { UpdateProfileDto } from './dto/update-profile.dto';

const OLD_URL = 'http://localhost:9000/media/avatars/u1/old.webp';
const NEW_URL = 'http://localhost:9000/media/avatars/u1/new.webp';

const setup = (profileExists = true) => {
  const calls: string[] = [];

  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'u1',
        email: 'u1@example.com',
        role: Role.USER,
        profile: profileExists
          ? { username: 'user_one', avatarUrl: OLD_URL }
          : null,
      }),
    },
    profile: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn().mockImplementation(() => {
        calls.push('upsert');
        return Promise.resolve({ username: 'user_one', avatarUrl: NEW_URL });
      }),
    },
  };

  const media = {
    deleteFile: jest.fn().mockImplementation(() => {
      calls.push('delete');
      return Promise.resolve(true);
    }),
    moveToPermanent: jest.fn(),
  };

  const casl = {
    createForUser: jest.fn().mockReturnValue({ cannot: () => false }),
  };

  const service = new UsersService(
    prisma as unknown as PrismaService,
    media as unknown as MediaService,
    casl as unknown as CaslAbilityFactory,
  );

  const user = { id: 'u1', role: Role.USER } as CurrentUserData;

  return { service, prisma, media, calls, user };
};

describe('UsersService.updateProfile', () => {
  describe('AUTH-39 · порядок удаления аватара', () => {
    it('старый аватар удаляется только после записи в БД', async () => {
      const { service, calls, user } = setup();

      await service.updateProfile(
        'u1',
        { avatarUrl: NEW_URL } as UpdateProfileDto,
        user,
      );

      expect(calls).toEqual(['upsert', 'delete']);
    });

    it('при сбое записи старый файл остаётся целым', async () => {
      const { service, prisma, media, user } = setup();
      prisma.profile.upsert.mockRejectedValue(new Error('db down'));

      await expect(
        service.updateProfile(
          'u1',
          { avatarUrl: NEW_URL } as UpdateProfileDto,
          user,
        ),
      ).rejects.toThrow('db down');

      expect(media.deleteFile).not.toHaveBeenCalled();
    });

    it('сбой удаления файла не ломает успешное обновление', async () => {
      const { service, media, user } = setup();
      media.deleteFile.mockRejectedValue(new Error('s3 down'));

      await expect(
        service.updateProfile(
          'u1',
          { avatarUrl: NEW_URL } as UpdateProfileDto,
          user,
        ),
      ).resolves.toBeDefined();
    });

    it('без avatarUrl в запросе старый файл не трогается', async () => {
      const { service, media, user } = setup();

      await service.updateProfile(
        'u1',
        { bio: 'новая биография' } as UpdateProfileDto,
        user,
      );

      expect(media.deleteFile).not.toHaveBeenCalled();
    });
  });

  describe('AUTH-12 · username не генерируется', () => {
    it('без профиля и без username возвращает 400', async () => {
      const { service, prisma, user } = setup(false);

      await expect(
        service.updateProfile(
          'u1',
          { bio: 'привет' } as UpdateProfileDto,
          user,
        ),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.profile.upsert).not.toHaveBeenCalled();
    });

    it('существующий username используется без генерации', async () => {
      const { service, prisma, user } = setup();

      await service.updateProfile(
        'u1',
        { bio: 'привет' } as UpdateProfileDto,
        user,
      );

      expect(prisma.profile.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ username: 'user_one' }),
        }),
      );
    });
  });
});
