import { Module } from '@nestjs/common';
import { ApiKeysModule } from '../api-keys/api-keys.module.js';
import { DashboardController } from './dashboard.controller.js';

@Module({
  imports: [ApiKeysModule],
  controllers: [DashboardController],
})
export class DashboardModule {}
