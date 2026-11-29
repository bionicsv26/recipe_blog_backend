import { Injectable, Logger } from '@nestjs/common';
import {
  HealthIndicatorService,
  HealthIndicatorResult,
} from '@nestjs/terminus';
import { S3Client, HeadBucketCommand } from '@aws-sdk/client-s3';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class S3HealthIndicator {
  private readonly logger = new Logger(S3HealthIndicator.name);
  private readonly bucketName: string;
  private readonly s3Client: S3Client;

  constructor(
    private readonly configService: ConfigService,
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {
    this.bucketName = this.configService.get<string>(
      'S3_BUCKET_NAME',
      'recipe-media',
    );

    this.s3Client = new S3Client({
      endpoint: this.configService.get<string>(
        'S3_ENDPOINT',
        'http://localhost:9000',
      ),
      region: this.configService.get<string>('S3_REGION', 'us-east-1'),
      credentials: {
        accessKeyId: this.configService.get<string>(
          'S3_ACCESS_KEY',
          'minioadmin',
        ),
        secretAccessKey: this.configService.get<string>(
          'S3_SECRET_KEY',
          'minioadmin',
        ),
      },
      forcePathStyle: true,
      tls: this.configService.get<string>('S3_USE_SSL') === 'true',
    });
  }

  async isHealthy(): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check('s3');

    try {
      await this.s3Client.send(
        new HeadBucketCommand({ Bucket: this.bucketName }),
      );
      return indicator.up();
    } catch (error) {
      this.logger.error('S3 health check failed', error);
      return indicator.down({ message: 'S3 unavailable' });
    }
  }
}
