import { EventType } from '@paygate/shared';
import { z } from 'zod';
import { paginationFields } from '../../common/pagination/pagination.js';
import { Mode } from '../../generated/prisma/client.js';

/** Subscribes an endpoint to every event, including types added in the future. */
export const ALL_EVENTS = '*';

const SUBSCRIBABLE = [ALL_EVENTS, ...Object.values(EventType)] as const;

const url = z
  .string('url is required')
  .trim()
  .max(2048, 'url must be at most 2048 characters')
  .refine((value) => URL.canParse(value), 'url must be a valid URL');

const events = z
  .array(z.enum(SUBSCRIBABLE, 'events contains an unknown event type'), 'events must be a list')
  .min(1, 'events must name at least one event type, or "*" for all')
  .transform((list) => [...new Set(list)]);

export const createWebhookEndpointSchema = z.strictObject({
  mode: z.enum(Mode, 'mode must be "test" or "live"').default(Mode.test),
  url,
  events: events.default([ALL_EVENTS]),
});

export const updateWebhookEndpointSchema = z
  .strictObject({
    url: url.optional(),
    events: events.optional(),
    enabled: z.boolean('enabled must be true or false').optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one field to change');

export const listDeliveriesSchema = z.strictObject({ ...paginationFields });

export type CreateWebhookEndpointInput = z.output<typeof createWebhookEndpointSchema>;
export type UpdateWebhookEndpointInput = z.output<typeof updateWebhookEndpointSchema>;
export type ListDeliveriesQuery = z.output<typeof listDeliveriesSchema>;
