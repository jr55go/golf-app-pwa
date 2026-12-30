import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function wrapNodeSqlite(DatabaseSync, backup) {
  return class NodeSqliteDatabase {
    constructor(file) {
      this.file = file;
      this.db = new DatabaseSync(file);
    }
    exec(sql) {
      return this.db.exec(sql);
    }
    pragma(value) {
      return this.db.exec(`PRAGMA ${value}`);
    }
    prepare(sql) {
      return this.db.prepare(sql);
    }
    async backup(dest) {
      await backup(this.db, dest);
    }
    close() {
      try {
        this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      } catch {
        // Memory databases and some builds skip WAL.
      }
      this.db.close();
    }
  };
}

function wrapSqlJs(SQL) {
  return class SqlJsDatabase {
    constructor(file) {
      this.file = file;
      this.memory = file === ":memory:";
      const bytes = !this.memory && fs.existsSync(file) ? fs.readFileSync(file) : null;
      this.db = bytes ? new SQL.Database(bytes) : new SQL.Database();
    }
    persist() {
      if (this.memory) return;
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, Buffer.from(this.db.export()));
    }
    exec(sql) {
      this.db.exec(sql);
      this.persist();
    }
    pragma(value) {
      this.exec(`PRAGMA ${value}`);
    }
    prepare(sql) {
      const self = this;
      return {
        get(...params) {
          const stmt = self.db.prepare(sql);
          try {
            if (params.length) stmt.bind(params);
            return stmt.step() ? stmt.getAsObject() : undefined;
          } finally {
            stmt.free();
          }
        },
        all(...params) {
          const stmt = self.db.prepare(sql);
          const rows = [];
          try {
            if (params.length) stmt.bind(params);
            while (stmt.step()) rows.push(stmt.getAsObject());
            return rows;
          } finally {
            stmt.free();
          }
        },
        run(...params) {
          self.db.run(sql, params);
          const info = self.db.exec("SELECT last_insert_rowid() AS id, changes() AS n");
          const values = info[0]?.values?.[0] || [0, 0];
          self.persist();
          return { lastInsertRowid: Number(values[0]), changes: Number(values[1]) };
        },
      };
    }
    async backup(dest) {
      this.persist();
      if (this.memory) {
        fs.writeFileSync(dest, Buffer.from(this.db.export()));
        return;
      }
      fs.copyFileSync(this.file, dest);
    }
    close() {
      this.persist();
      this.db.close();
    }
  };
}

async function loadDriver() {
  if (process.env.KEEP_SQLITE !== "sql.js") {
    try {
      const sqlite = await import("node:sqlite");
      if (sqlite.DatabaseSync) {
        return { name: "node:sqlite", Database: wrapNodeSqlite(sqlite.DatabaseSync, sqlite.backup) };
      }
    } catch {
      // Node 20 has no built-in SQLite. Fall through to the WASM driver.
    }
  }
  const initSqlJs = (await import("sql.js")).default;
  const wasmDir = path.dirname(require.resolve("sql.js"));
  const SQL = await initSqlJs({
    locateFile: (file) => path.join(wasmDir, file),
  });
  return { name: "sql.js", Database: wrapSqlJs(SQL) };
}

const driver = await loadDriver();

export const storageDriver = driver.name;

export function openSqlite(file) {
  return new driver.Database(file);
}
