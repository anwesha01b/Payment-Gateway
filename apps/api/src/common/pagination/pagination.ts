import { z } from 'zod';

/** Query parameters every list endpoint accepts. */
export const paginationFields = {
  limit: z.coerce
    .number('limit must be a number')
    .int('limit must be a whole number')
    .min(1, 'limit must be at least 1')
    .max(100, 'limit must be at most 100')
    .default(10),
  /** Id of the last item of the previous page. */
  starting_after: z.string().max(64).optional(),
};

export interface PageQuery {
  limit: number;
  starting_after?: string;
}

export interface Page<Item> {
  items: Item[];
  has_more: boolean;
}

/** Newest first, with the id as a tie-breaker so the order is stable across pages. */
export const NEWEST_FIRST = [{ createdAt: 'desc' }, { id: 'desc' }] as const;

/**
 * Prisma arguments for one page. It asks for one row more than the page size;
 * {@link toPage} uses that extra row to tell whether another page exists.
 */
export function pageArgs(query: PageQuery) {
  return {
    orderBy: [...NEWEST_FIRST],
    take: query.limit + 1,
    ...(query.starting_after ? { cursor: { id: query.starting_after }, skip: 1 } : {}),
  };
}

export function toPage<Row, Item>(
  rows: Row[],
  limit: number,
  present: (row: Row) => Item,
): Page<Item> {
  return { items: rows.slice(0, limit).map(present), has_more: rows.length > limit };
}
