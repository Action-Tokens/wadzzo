// pnpm db:setup  →  brings the Docker development database (`pnpm db:up`) up to
// packages/db's schema and adds the two platform rows. Safe to run again after a
// schema change. Refuses any database that isn't on this computer.
import { spawnSync } from "node:child_process";

const LOCAL_URL = "postgresql://wadzzo:wadzzo@127.0.0.1:55433/wadzzo_dev";
const url = process.env.LOCAL_DATABASE_URL ?? LOCAL_URL;
const host = new URL(url).hostname;
if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(host)) {
  console.error(`Refusing to set up ${host}: db:setup only works on a database on this computer.`);
  process.exit(1);
}

const env = { ...process.env, DATABASE_URL: url };
const prisma = (args, input) => {
  const result = spawnSync("pnpm", ["exec", "prisma", ...args], {
    env,
    input,
    stdio: [input ? "pipe" : "inherit", "inherit", "inherit"],
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
};

console.log("[db:setup] creating the tables from prisma/schema.prisma …");
prisma(["db", "push"]);

console.log("[db:setup] adding the wadzzo and clintoncounty platforms …");
prisma(
  ["db", "execute", "--stdin"],
  `INSERT INTO "Platform" ("id","name","isRoot","webUrl","brandUrl","active","createdAt","updatedAt") VALUES
     ('wadzzo','Wadzzo',true,'http://localhost:3000','http://localhost:3001',true,now(),now()),
     ('clintoncounty','Clinton, IA',false,'http://localhost:3000','http://localhost:3001',true,now(),now())
   ON CONFLICT ("id") DO NOTHING;`,
);

console.log(`[db:setup] ready: ${url}`);
