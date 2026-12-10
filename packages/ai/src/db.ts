/**
 * Everything here talks to the database through the two raw-query methods every Prisma client
 * has, so the brand apps' client and the worker's own client can both be passed in.
 */
export interface SqlDb {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
  $executeRawUnsafe(query: string, ...values: unknown[]): Promise<number>;
}

/** Ids for rows written here (Prisma's cuid default only applies to rows Prisma writes). */
export const newId = () => `ai_${crypto.randomUUID().replace(/-/g, "")}`;
