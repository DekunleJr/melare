/* eslint-disable @typescript-eslint/no-require-imports */
// Start-up file for cPanel "Setup Node.js App". It starts the website and then
// applies any database updates. "npm run package:cpanel" copies it into deploy/.
"use strict";

const path = require("node:path");

process.chdir(__dirname);
process.env.NODE_ENV = "production";
// Shared hosting limits threads: resize one picture at a time.
process.env.VIPS_CONCURRENCY ||= "1";
// The host can stop an idle app, so a cPanel cron job runs reminders and backups.
process.env.DISABLE_SCHEDULER ||= "1";

require("./server.js");

updateDatabase().catch((error) => console.error("Database update failed:", error));

async function updateDatabase() {
  const mysql = require("mysql2/promise");
  const { drizzle } = require("drizzle-orm/mysql2");
  const { migrate } = require("drizzle-orm/mysql2/migrator");
  const connection = await mysql.createConnection({
    uri: process.env.DATABASE_URL,
    timezone: "Z",
    charset: "utf8mb4",
  });
  try {
    // The host may start several copies of the app: only one may update at a time.
    const [[lock]] = await connection.query(
      "SELECT GET_LOCK(CONCAT(DATABASE(), '.migrate'), 120) AS held",
    );
    if (Number(lock.held) !== 1) throw new Error("Another copy of the app is still updating.");
    const [tables] = await connection.query("SHOW TABLES");
    if (tables.length === 0) {
      await connection
        .query("ALTER DATABASE CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci")
        .catch((error) => console.warn("Could not set the database character set:", error.message));
    }
    await migrate(drizzle(connection), { migrationsFolder: path.join(__dirname, "drizzle") });
    console.log("Database is up to date.");
  } finally {
    await connection.end();
  }
}
