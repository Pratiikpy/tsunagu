import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is required");
}
const pool = new pg.Pool({ connectionString: url });
await migrate(drizzle(pool), { migrationsFolder: new URL("../migrations", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1") });
await pool.end();
process.stdout.write("migrations applied\n");
