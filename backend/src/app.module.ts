import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AnalyticsModule } from './analytics/analytics.module';
import { AuthModule } from './auth/auth.module';
import { CartModule } from './cart/cart.module';
import { CategoriesModule } from './categories/categories.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import configuration from './config/configuration';
import { envValidationSchema } from './config/env.validation';
import { PrismaModule } from './database';
import { HealthModule } from './health/health.module';
import { MenuItemsModule } from './menu-items/menu-items.module';
import { MenuModule } from './menu/menu.module';
import { OrdersModule } from './orders/orders.module';
import { QrModule } from './qr/qr.module';
import { RestaurantsModule } from './restaurants/restaurants.module';
import { ReviewsModule } from './reviews/reviews.module';
import { TablesModule } from './tables/tables.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validationSchema: envValidationSchema,
      validationOptions: {
        // Surface every invalid/missing variable at once on boot, not
        // just the first one encountered.
        abortEarly: false,
      },
    }),
    PrismaModule,
    HealthModule,
    UsersModule,
    AuthModule,
    RestaurantsModule,
    TablesModule,
    QrModule,
    CategoriesModule,
    MenuItemsModule,
    MenuModule,
    CartModule,
    OrdersModule,
    ReviewsModule,
    AnalyticsModule,
    // Further feature modules are added here one at a time as they're built.
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformInterceptor,
    },
    // Order matters: JwtAuthGuard populates request.user, RolesGuard reads
    // it. Both are global — every route requires a valid staff JWT unless
    // marked @Public(), and @Roles() further restricts by role on top.
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AppModule {}
