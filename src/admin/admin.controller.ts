import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AdminService } from './admin.service';
import { AdminQueryDto } from './dto/admin-query.dto';
import { AdminRecipeListResponseDto } from './dto/admin-recipe-response.dto';
import { AdminReviewListResponseDto } from './dto/admin-review-response.dto';
import { AdminAuthorListResponseDto } from './dto/admin-author-response.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PoliciesGuard } from '../casl/guards/policies.guard';
import { CheckPolicies } from '../casl/decorators/check-policies.decorator';
import { Action, AppAbility } from '../casl/casl-ability.factory';

@ApiTags('Admin')
@ApiBearerAuth('JWT-auth')
@Controller('admin')
@UseGuards(JwtAuthGuard, PoliciesGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('recipes')
  @CheckPolicies((ability: AppAbility) => ability.can(Action.Read, 'all'))
  @ApiOperation({ summary: 'Модерация: все рецепты, включая черновики' })
  @ApiOkResponse({
    type: AdminRecipeListResponseDto,
    description: 'Список всех рецептов',
  })
  @ApiUnauthorizedResponse({ description: 'Требуется авторизация' })
  @ApiForbiddenResponse({ description: 'Только MODERATOR/ADMIN' })
  findRecipes(@Query() query: AdminQueryDto) {
    return this.adminService.findRecipes(query);
  }

  @Get('recipes/authors')
  @CheckPolicies((ability: AppAbility) => ability.can(Action.Read, 'all'))
  @ApiOperation({ summary: 'Фильтрация: авторы, у которых есть рецепты' })
  @ApiOkResponse({
    type: AdminAuthorListResponseDto,
    description: 'Авторы с числом рецептов для селекта фильтра',
  })
  @ApiUnauthorizedResponse({ description: 'Требуется авторизация' })
  @ApiForbiddenResponse({ description: 'Только MODERATOR/ADMIN' })
  findRecipeAuthors() {
    return this.adminService.findRecipeAuthors();
  }

  @Get('reviews')
  @CheckPolicies((ability: AppAbility) => ability.can(Action.Read, 'all'))
  @ApiOperation({ summary: 'Модерация: все отзывы' })
  @ApiOkResponse({
    type: AdminReviewListResponseDto,
    description: 'Список всех отзывов',
  })
  @ApiUnauthorizedResponse({ description: 'Требуется авторизация' })
  @ApiForbiddenResponse({ description: 'Только MODERATOR/ADMIN' })
  findReviews(@Query() query: AdminQueryDto) {
    return this.adminService.findReviews(query);
  }
}
