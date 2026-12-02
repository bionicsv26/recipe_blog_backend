import { createZodDto } from 'nestjs-zod';
import {
  hasAtLeastOneField,
  AT_LEAST_ONE_FIELD_MESSAGE,
} from '../../common/dto/patch.schema';
import { RecipeFields } from './create-recipe.dto';

export const UpdateRecipeSchema = RecipeFields.partial().refine(
  hasAtLeastOneField,
  { message: AT_LEAST_ONE_FIELD_MESSAGE },
);

export class UpdateRecipeDto extends createZodDto(UpdateRecipeSchema) {}
