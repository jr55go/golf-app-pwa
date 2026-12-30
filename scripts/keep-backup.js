import { openDatabase, backupDatabase } from "../server/db.js";

const sourceDir = process.argv[2];
const dest = process.argv[3];
if (!sourceDir || !dest) {
  console.error("usage: node scripts/keep-backup.js DATA_DIR DEST.sqlite");
  process.exit(1);
}

const db = openDatabase(sourceDir);
await backupDatabase(db, dest);
db.close();
