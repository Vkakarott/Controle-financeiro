import "dotenv/config";
import { execSync } from "node:child_process";

// Applies all migrations to the test database once, before any test file runs.
export default function setup(): void {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) throw new Error("DATABASE_URL_TEST is required to run the tests. See .env.example.");

  execSync("npx prisma migrate deploy", {
    stdio: "pipe",
    env: { ...process.env, DIRECT_URL: url },
  });
}
