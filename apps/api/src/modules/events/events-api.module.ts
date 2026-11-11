import { Module } from '@nestjs/common';
import { ApiKeysModule } from '../api-keys/api-keys.module.js';
import { EventsController } from './events.controller.js';

/** The merchant-facing read API for events. Recording them is EventsModule's job. */
@Module({
  imports: [ApiKeysModule],
  controllers: [EventsController],
})
export class EventsApiModule {}
