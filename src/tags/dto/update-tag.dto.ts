import { createZodDto } from 'nestjs-zod';
import {
  hasAtLeastOneField,
  AT_LEAST_ONE_FIELD_MESSAGE,
} from '../../common/dto/patch.schema';
import { CreateTagSchema } from './create-tag.dto';

export const UpdateTagSchema = CreateTagSchema.partial().refine(
  hasAtLeastOneField,
  { message: AT_LEAST_ONE_FIELD_MESSAGE },
);

export class UpdateTagDto extends createZodDto(UpdateTagSchema) {}
