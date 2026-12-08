import { ArgumentsHost, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaExceptionFilter } from './prisma-exception.filter';

describe('PrismaExceptionFilter', () => {
  beforeAll(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });
  afterAll(() => jest.restoreAllMocks());

  const makeHost = () => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ method: 'POST', url: '/test' }),
      }),
    } as unknown as ArgumentsHost;
    return { host, status, json };
  };

  const known = (code: string, meta?: Record<string, unknown>) =>
    new Prisma.PrismaClientKnownRequestError('db error', {
      code,
      clientVersion: '6.0.0',
      ...(meta ? { meta } : {}),
    });

  it.each<[string, HttpStatus]>([
    ['P2002', HttpStatus.CONFLICT],
    ['P2003', HttpStatus.BAD_REQUEST],
    ['P2025', HttpStatus.NOT_FOUND],
    ['P2000', HttpStatus.BAD_REQUEST],
    ['P2024', HttpStatus.SERVICE_UNAVAILABLE],
    ['P2028', HttpStatus.SERVICE_UNAVAILABLE],
    // FILTER-01: конфликт транзакции — конкурентная запись, повтор разрешим.
    ['P2034', HttpStatus.CONFLICT],
    // FILTER-01: обрыв соединения транзиентен, это не внутренняя ошибка.
    ['P1017', HttpStatus.SERVICE_UNAVAILABLE],
  ])('%s -> %i', (code, expected) => {
    const { host, status, json } = makeHost();

    new PrismaExceptionFilter().catch(known(code), host);

    expect(status).toHaveBeenCalledWith(expected);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: expected, code }),
    );
  });

  it('неизвестный код -> 500 с сохранением кода', () => {
    const { host, status, json } = makeHost();

    new PrismaExceptionFilter().catch(known('P9999'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'P9999' }),
    );
  });

  it('не утекает meta: ни имена полей, ни значения', () => {
    const { host, json } = makeHost();

    new PrismaExceptionFilter().catch(
      known('P2002', {
        target: ['email'],
        fieldValue: 'secret@example.com',
      }),
      host,
    );

    const body = JSON.stringify(json.mock.calls[0][0]);
    expect(body).not.toContain('secret@example.com');
    expect(body).not.toContain('target');
    expect(body).not.toContain('fieldValue');
  });

  it('ValidationError -> 400 без утечки текста Prisma', () => {
    const { host, status, json } = makeHost();
    const error = new Prisma.PrismaClientValidationError(
      'Invalid `prisma.user.create()` invocation: secret details',
      { clientVersion: '6.0.0' },
    );

    new PrismaExceptionFilter().catch(error, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(JSON.stringify(json.mock.calls[0][0])).not.toContain(
      'secret details',
    );
  });

  it('InitializationError -> 503', () => {
    const { host, status } = makeHost();
    const error = new Prisma.PrismaClientInitializationError(
      'cannot connect',
      '6.0.0',
    );

    new PrismaExceptionFilter().catch(error, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
  });
});
