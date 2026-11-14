import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { DocsController } from './docs.controller.js';

@Module({
  // Discovery lets a test list the routes the application really registers and
  // compare them with the documented ones.
  imports: [DiscoveryModule],
  controllers: [DocsController],
})
export class DocsModule {}
