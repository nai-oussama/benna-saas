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
} from '@nestjs/common';
import { Category, StaffRole } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { assertTenantAccess } from '../common/utils/tenant.util';
import type { SafeUser } from '../users/safe-user';
import { CategoriesService } from './categories.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

const MUTATE_ROLES = [
  StaffRole.MANAGER,
  StaffRole.OWNER,
  StaffRole.SYSTEM_ADMIN,
] as const;

/**
 * Nested under the owning restaurant, mirroring TablesController's
 * tenant-scoping pattern: the :restaurantId in the URL must equal the
 * caller's own restaurantId (assertTenantAccess), SYSTEM_ADMIN excepted.
 * Read access is open to any authenticated staff; mutating a category is
 * Manager/Owner/Admin only, per "Manage categories" in
 * PROJECT_REQUIREMENTS.md.
 */
@Controller('restaurants/:restaurantId/categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Roles(...MUTATE_ROLES)
  @Post()
  create(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Body() dto: CreateCategoryDto,
    @CurrentUser() user: SafeUser,
  ): Promise<Category> {
    assertTenantAccess(user, restaurantId);
    return this.categoriesService.create(restaurantId, dto);
  }

  @Get()
  findAll(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @CurrentUser() user: SafeUser,
  ): Promise<Category[]> {
    assertTenantAccess(user, restaurantId);
    return this.categoriesService.findAll(restaurantId);
  }

  @Get(':id')
  findOne(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SafeUser,
  ): Promise<Category> {
    assertTenantAccess(user, restaurantId);
    return this.categoriesService.findOneOrThrow(restaurantId, id);
  }

  @Roles(...MUTATE_ROLES)
  @Patch(':id')
  update(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
    @CurrentUser() user: SafeUser,
  ): Promise<Category> {
    assertTenantAccess(user, restaurantId);
    return this.categoriesService.update(restaurantId, id, dto);
  }

  @Roles(...MUTATE_ROLES)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: SafeUser,
  ): Promise<void> {
    assertTenantAccess(user, restaurantId);
    return this.categoriesService.remove(restaurantId, id);
  }
}
