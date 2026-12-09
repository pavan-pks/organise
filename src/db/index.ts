import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

export class DatabaseConfigError extends Error {
  constructor(
    message = "DATABASE_URL is not configured. Set DATABASE_URL in your environment to connect to Neon PostgreSQL.",
  ) {
    super(message);
    this.name = "DatabaseConfigError";
  }
}

type GlobalDbCache = typeof globalThis & {
  __organiseNeonSql?: NeonQueryFunction<false, false>;
  __organiseDb?: NeonHttpDatabase<typeof schema>;
  __organiseDbUrl?: string;
};

const globalForDb = globalThis as GlobalDbCache;

function readDatabaseUrl(): string | undefined {
  const url = process.env.DATABASE_URL?.trim();
  return url && url.length > 0 ? url : undefined;
}

export function isDatabaseConfigured(): boolean {
  return readDatabaseUrl() !== undefined;
}

export function getNeonSql(): NeonQueryFunction<false, false> {
  const url = readDatabaseUrl();
  if (!url) {
    throw new DatabaseConfigError();
  }

  if (globalForDb.__organiseNeonSql && globalForDb.__organiseDbUrl === url) {
    return globalForDb.__organiseNeonSql;
  }

  const sql = neon(url);
  globalForDb.__organiseNeonSql = sql;
  globalForDb.__organiseDbUrl = url;
  globalForDb.__organiseDb = undefined;
  return sql;
}

export function getDb(): NeonHttpDatabase<typeof schema> {
  const url = readDatabaseUrl();
  if (!url) {
    throw new DatabaseConfigError();
  }

  if (globalForDb.__organiseDb && globalForDb.__organiseDbUrl === url) {
    return globalForDb.__organiseDb;
  }

  const sql = getNeonSql();
  const db = drizzle(sql, { schema });
  globalForDb.__organiseDb = db;
  return db;
}

export type Database = NeonHttpDatabase<typeof schema>;
export { schema };
