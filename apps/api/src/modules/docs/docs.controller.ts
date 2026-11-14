import { Controller, Get, Header } from '@nestjs/common';
import { buildOpenApiDocument } from './openapi.js';
import { renderReferencePage } from './reference-page.js';

/** Serves the API reference: as a page for people and as OpenAPI for tools. */
@Controller()
export class DocsController {
  // Built once: the routes and their rules cannot change while the process runs.
  private readonly document = buildOpenApiDocument();
  private readonly page = renderReferencePage(this.document);

  @Get('openapi.json')
  openApi(): Record<string, unknown> {
    return this.document;
  }

  @Get('docs')
  @Header('content-type', 'text/html; charset=utf-8')
  reference(): string {
    return this.page;
  }
}
