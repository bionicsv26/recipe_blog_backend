import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';

type PrismaException =
  | Prisma.PrismaClientKnownRequestError
  | Prisma.PrismaClientValidationError
  | Prisma.PrismaClientInitializationError;

interface MappedError {
  status: HttpStatus;
  message: string;
}

const KNOWN_CODES: Record<string, MappedError> = {
  P2000: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Value too long for field',
  },
  P2002: {
    status: HttpStatus.CONFLICT,
    message: 'Unique constraint violated',
  },
  P2003: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Referenced record does not exist',
  },
  P2004: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Database constraint violated',
  },
  P2011: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Required field is missing',
  },
  P2012: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Required value is missing',
  },
  P2025: {
    status: HttpStatus.NOT_FOUND,
    message: 'Record not found',
  },
  P2024: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message: 'Database is busy, retry later',
  },
  P2028: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message: 'Transaction timed out, retry later',
  },
  // FILTER-01: конфликт транзакции — конкурентная запись, повтор разрешим.
  P2034: {
    status: HttpStatus.CONFLICT,
    message: 'Concurrent modification, retry the request',
  },
  // FILTER-01: обрыв соединения транзиентен, это не внутренняя ошибка.
  P1017: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message: 'Database connection lost, retry later',
  },
};

@Catch(
  Prisma.PrismaClientKnownRequestError,
  Prisma.PrismaClientValidationError,
  Prisma.PrismaClientInitializationError,
)
export class PrismaExceptionFilter implements ExceptionFilter<PrismaException> {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(exception: PrismaException, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const { status, message, code } = this.resolve(exception);
    const line = `${request.method} ${request.url} -> ${status}`;

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(`${line} ${code ?? ''}`, exception.stack);
    } else {
      this.logger.warn(`${line} ${code ?? ''}: ${exception.message}`);
    }

    response.status(status).json({
      statusCode: status,
      message,
      ...(code ? { code } : {}),
    });
  }

  private resolve(exception: PrismaException): MappedError & { code?: string } {
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      const mapped = KNOWN_CODES[exception.code];
      if (mapped) {
        return { ...mapped, code: exception.code };
      }
      return {
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: 'Database error',
        code: exception.code,
      };
    }

    if (exception instanceof Prisma.PrismaClientValidationError) {
      return {
        status: HttpStatus.BAD_REQUEST,
        message: 'Invalid data for database operation',
      };
    }

    return {
      status: HttpStatus.SERVICE_UNAVAILABLE,
      message: 'Database unavailable',
    };
  }
}
