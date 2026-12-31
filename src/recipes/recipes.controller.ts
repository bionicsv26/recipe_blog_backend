import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { RecipesService } from './recipes.service';
import { CreateRecipeDto } from './dto/create-recipe.dto';
import { UpdateRecipeDto } from './dto/update-recipe.dto';
import { QueryRecipeDto } from './dto/query-recipe.dto';
import { Public } from '../common/decorators/public.decorator';
import {
  CurrentUser,
  type CurrentUserData,
} from '../common/decorators/current-user.decorator';
import type { Request } from 'express';
import { RecipesViewService } from './recipes-view.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PoliciesGuard } from '../casl/guards/policies.guard';
import { CheckPolicies } from '../casl/decorators/check-policies.decorator';
import { Action, AppAbility } from '../casl/casl-ability.factory';
import { SimilarRecipesQueryDto } from './dto/similar-recipes-query.dto';
import {
  MyRecipeResponseDto,
  RecipeDetailResponseDto,
  RecipeListResponseDto,
  SimilarRecipeResponseDto,
} from './dto/recipe-response.dto';
import { MessageResponseDto } from '../common/dto/message-response.dto';

@ApiTags('Recipes')
@Controller('recipes')
export class RecipesController {
  constructor(
    private readonly recipesService: RecipesService,
    private readonly recipesViewService: RecipesViewService,
  ) {}

  /**
   * 1. Публичный поиск и каталог опубликованных рецептов с пагинацией и фильтрами
   * GET /recipes?page=1&limit=10&search=пирог&difficulty=EASY
   */
  @Public()
  @Get()
  @ApiOperation({
    summary: 'Каталог рецептов с пагинацией, фильтрацией и сортировкой',
  })
  @ApiOkResponse({
    type: RecipeListResponseDto,
    description: 'Список опубликованных рецептов с метаданными пагинации',
  })
  async findAll(
    @Query() query: QueryRecipeDto,
    @CurrentUser() currentUser?: CurrentUserData,
  ) {
    return this.recipesService.findAll(query, currentUser);
  }

  /**
   * 2. Защищенный роут: Получение всех рецептов текущего авторизованного пользователя (включая черновики)
   * GET /recipes/my
   * ВАЖНО: Маршрут /my объявлен выше /:slug, чтобы NestJS не перехватывал 'my' как параметр slug.
   */
  @ApiBearerAuth('JWT-auth')
  @Get('my')
  @ApiOperation({
    summary:
      'Список рецептов текущего авторизованного автора (включая черновики)',
  })
  @ApiOkResponse({
    type: [MyRecipeResponseDto],
    description: 'Список рецептов автора',
  })
  @ApiUnauthorizedResponse({ description: 'Требуется авторизация' })
  async findMyRecipes(@CurrentUser() user: CurrentUserData) {
    return this.recipesService.findMyRecipes(user);
  }

  @Public()
  @Get(':id/similar')
  @ApiOperation({
    summary: 'Получение похожих рекомендаций к рецепту по категориям и тегам',
  })
  @ApiOkResponse({
    type: [SimilarRecipeResponseDto],
    description: 'Список из 3-5 похожих опубликованных рецептов',
  })
  @ApiNotFoundResponse({ description: 'Исходный рецепт не найден' })
  async findSimilar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query() query: SimilarRecipesQueryDto,
  ) {
    return this.recipesService.findSimilar(id, query.limit);
  }

  /**
   * 3. Публичный просмотр рецепта по slug (для неопубликованных доступ только автору/админу)
   * GET /recipes/shokoladnyy-tort-1
   */
  @Public()
  @Get(':slug')
  @ApiOperation({ summary: 'Получение детальной информации о рецепте по slug' })
  @ApiOkResponse({
    type: RecipeDetailResponseDto,
    description: 'Детальные данные рецепта',
  })
  @ApiNotFoundResponse({
    description: 'Рецепт не найден или черновик недоступен',
  })
  async findBySlug(
    @Param('slug') slug: string,
    @Req() req: Request,
    @CurrentUser() currentUser?: CurrentUserData,
  ) {
    const recipe = await this.recipesService.findBySlug(slug, currentUser);

    // Черновик и просмотр автором своего рецепта не должны двигать счётчик:
    // по viewsCount сортируется «Популярные» в каталоге.
    if (recipe.isPublished && recipe.authorId !== currentUser?.id) {
      const clientIdentifier =
        currentUser?.id || req.ip || req.socket.remoteAddress || 'anonymous';

      // Инкремент в фоне, не блокируя отдачу ответа
      this.recipesViewService
        .incrementView(recipe.id, clientIdentifier)
        .catch(() => {});
    }

    return recipe;
  }

  /**
   * 4. Защищенный роут: Создание нового рецепта
   * POST /recipes
   */
  @ApiBearerAuth('JWT-auth')
  @UseGuards(JwtAuthGuard, PoliciesGuard)
  @CheckPolicies((ability: AppAbility) => ability.can(Action.Create, 'Recipe'))
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Создание нового рецепта' })
  @ApiCreatedResponse({
    type: RecipeDetailResponseDto,
    description: 'Рецепт успешно создан',
  })
  @ApiBadRequestResponse({ description: 'Ошибка валидации структуры рецепта' })
  @ApiUnauthorizedResponse({ description: 'Требуется авторизация' })
  @ApiForbiddenResponse({
    description: 'Недостаточно прав для создания рецепта',
  })
  async create(
    @Body() dto: CreateRecipeDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.recipesService.create(dto, user);
  }

  /**
   * 5. Защищенный роут: Частичное обновление рецепта (проверка прав в RecipesService через CASL)
   * PATCH /recipes/:id
   */
  @ApiBearerAuth('JWT-auth')
  @Patch(':id')
  @ApiOperation({ summary: 'Редактирование рецепта' })
  @ApiOkResponse({
    type: RecipeDetailResponseDto,
    description: 'Рецепт успешно обновлен',
  })
  @ApiBadRequestResponse({ description: 'Некорректные данные обновления' })
  @ApiUnauthorizedResponse({ description: 'Требуется авторизация' })
  @ApiForbiddenResponse({
    description: 'Редактирование разрешено только автору или администратору',
  })
  @ApiNotFoundResponse({ description: 'Рецепт не найден' })
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateRecipeDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.recipesService.update(id, dto, user);
  }

  /**
   * 6. Защищенный роут: Удаление рецепта (автор или ADMIN/MODERATOR)
   * DELETE /recipes/:id
   */
  @ApiBearerAuth('JWT-auth')
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Удаление рецепта' })
  @ApiOkResponse({
    type: MessageResponseDto,
    description: 'Рецепт успешно удален',
  })
  @ApiUnauthorizedResponse({ description: 'Требуется авторизация' })
  @ApiForbiddenResponse({
    description: 'Удаление разрешено только автору или администратору',
  })
  @ApiNotFoundResponse({ description: 'Рецепт не найден' })
  async remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.recipesService.remove(id, user);
  }
}
