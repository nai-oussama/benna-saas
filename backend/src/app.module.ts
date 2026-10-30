import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AnalyticsModule } from './analytics/analytics.module';
import { AuthModule } from './auth/auth.module';
import { CartModule } from './cart/cart.module';
import { CategoriesModule } from './categories/categories.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { EmailVerifiedGuard } from './common/guards/email-verified.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { SubscriptionGuard } from './common/guards/subscription.guard';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import configuration, { AppConfig } from './config/configuration';
import { envValidationSchema } from './config/env.validation';
import { PrismaModule } from './database';
import { DiscoveryModule } from './discovery/discovery.module';
import { HealthModule } from './health/health.module';
import { MenuItemsModule } from './menu-items/menu-items.module';
import { MenuModule } from './menu/menu.module';
import { OrdersModule } from './orders/orders.module';
import { QrModule } from './qr/qr.module';
import { RestaurantsModule } from './restaurants/restaurants.module';
import { ReviewsModule } from './reviews/reviews.module';
import { ServerCallsModule } from './server-calls/server-calls.module';
import { StorageModule } from './storage/storage.module';
import { SubscriptionsModule } from './subscriptions/subscriptions.module';
import { TablesModule } from './tables/tables.module';
import { UploadsModule } from './uploads/uploads.module';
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
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig, true>) => ({
        throttlers: [
          {
            ttl: configService.get('throttle.ttlMs', { infer: true }),
            limit: configService.get('throttle.limit', { infer: true }),
          },
        ],
      }),
    }),
    PrismaModule,
    StorageModule,
    HealthModule,
    UsersModule,
    AuthModule,
    RestaurantsModule,
    TablesModule,
    QrModule,
    CategoriesModule,
    MenuItemsModule,
    MenuModule,
    DiscoveryModule,
    CartModule,
    OrdersModule,
    ServerCallsModule,
    ReviewsModule,
    AnalyticsModule,
    UploadsModule,
    SubscriptionsModule,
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
    // Order matters: ThrottlerGuard runs first so requests that are being
    // rate-limited are rejected before doing any auth work — including
    // on @Public() routes like login and the QR scan endpoint, which are
    // unauthenticated and otherwise the easiest to hammer. JwtAuthGuard
    // then populates request.user, and EmailVerifiedGuard and RolesGuard
    // read it — verification before roles, so an unconfirmed account is
    // told to check its inbox rather than that its role is insufficient.
    //
    // SubscriptionGuard comes last, and last for a reason: it is the only
    // guard that hits the database on every request, and it asks a
    // question ("is this restaurant paid up?") that is only worth asking
    // about a caller who has already cleared identity, verification and
    // role. A 402 handed to someone whose role never permitted the route
    // would be actively misleading.
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: EmailVerifiedGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: SubscriptionGuard,
    },
  ],
})
export class AppModule {}
