import { Controller, Get } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  HealthCheckResult,
  HealthIndicatorResult,
  HealthIndicatorFunction,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator';
import { PrismaHealthIndicator } from './prisma.health';
import { RedisHealthIndicator } from './redis.health';
import { S3HealthIndicator } from './s3.health';

const DEFAULT_HEAP_MB = 300;

@Controller('health')
@Public()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly healthIndicatorService: HealthIndicatorService,
    private readonly prisma: PrismaHealthIndicator,
    private readonly redis: RedisHealthIndicator,
    private readonly s3: S3HealthIndicator,
  ) {}

  @Get()
  @HealthCheck()
  @SkipThrottle()
  checkReadiness(): Promise<HealthCheckResult> {
    return this.health.check([
      () => this.withTimeout(() => this.prisma.isHealthy(), 3000),
      () => this.withTimeout(() => this.redis.isHealthy(), 3000),
      () => this.withTimeout(() => this.s3.isHealthy(), 5000),
      () => this.checkMemory(),
    ]);
  }

  @Get('live')
  @HealthCheck()
  @SkipThrottle()
  checkLiveness(): Promise<HealthCheckResult> {
    return this.health.check([
      () => this.prisma.isHealthy(),
      () => this.checkMemory(),
    ]);
  }

  private checkMemory(): HealthIndicatorResult {
    const indicator = this.healthIndicatorService.check('memory');
    const heapMb = Math.round(process.memoryUsage().heapUsed / 1024 / 1024);
    const limitMb = Number(process.env.HEALTH_MAX_HEAP_MB ?? DEFAULT_HEAP_MB);

    return heapMb < limitMb
      ? indicator.up({ heapUsedMb: heapMb, limitMb })
      : indicator.down({ heapUsedMb: heapMb, limitMb });
  }

  private async withTimeout(
    fn: HealthIndicatorFunction,
    ms: number,
  ): Promise<HealthIndicatorResult> {
    let timeoutId: NodeJS.Timeout;

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(
        () => reject(new Error(`Health check timeout ${ms}ms`)),
        ms,
      );
    });

    try {
      const result = await Promise.race([fn(), timeoutPromise]);
      clearTimeout(timeoutId!);
      return result;
    } catch (error) {
      clearTimeout(timeoutId!);
      throw error;
    }
  }
}
