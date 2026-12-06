import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MailService } from './mail.service';

type WithTemplate = { getTemplate(name: string): unknown };

describe('MailService', () => {
  let service: MailService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    const config = {
      get: jest.fn((_key: string, defaultValue?: unknown) => defaultValue),
    } as unknown as ConfigService;

    service = new MailService(config);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('отсутствие шаблона не пробрасывается наружу', async () => {
    jest
      .spyOn(service as unknown as WithTemplate, 'getTemplate')
      .mockImplementation(() => {
        throw new Error('template missing');
      });

    await expect(
      service.sendWelcomeEmail('a@example.com', 'user'),
    ).resolves.toBeUndefined();

    await expect(
      service.sendPasswordResetEmail('a@example.com', 'token'),
    ).resolves.toBeUndefined();
  });

  it('шаблоны компилируются и кешируются', () => {
    const view = service as unknown as WithTemplate;
    const first = view.getTemplate('welcome');
    const second = view.getTemplate('welcome');

    expect(first).toBe(second);
  });
});
