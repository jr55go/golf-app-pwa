const TABLES = ["pillars", "elements", "actions", "feed_days", "feed_cards", "goal_completions", "content_cache", "daily_plans", "plan_swaps", "feed_stream", "card_skips", "skip_appearances", "filler_seen", "filler_xp", "player_state", "daily_quests"];

export function supabaseConfigured() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function headers(extra = {}) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

function endpoint(table, query = "") {
  const base = process.env.SUPABASE_URL.replace(/\/$/, "");
  return `${base}/rest/v1/${table}${query}`;
}

async function request(table, { method = "GET", query = "", body, prefer } = {}) {
  const res = await fetch(endpoint(table, query), {
    method,
    headers: headers(prefer ? { Prefer: prefer } : {}),
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Supabase ${table} ${res.status}${text ? `: ${text.slice(0, 180)}` : ""}`);
  }
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

function rows(db, table) {
  return db.prepare(`SELECT * FROM ${table}`).all();
}

function replaceLocal(db, table, remoteRows) {
  db.prepare(`DELETE FROM ${table}`).run();
  if (!remoteRows.length) return;
  const columns = Object.keys(remoteRows[0]);
  const insert = db.prepare(
    `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
  );
  for (const row of remoteRows) insert.run(...columns.map((column) => row[column]));
}

export async function pullSupabase(db) {
  if (!supabaseConfigured()) return { pulled: false };
  const remoteElements = await request("elements", { query: "?select=*&order=id.asc" });
  if (!remoteElements?.length) return { pulled: false, empty: true };
  const remoteByTable = {};
  for (const table of TABLES) {
    remoteByTable[table] = (await request(table, { query: "?select=*" })) || [];
  }
  // Delete children before parents so foreign keys stay valid.
  for (const table of [...TABLES].reverse()) {
    db.prepare(`DELETE FROM ${table}`).run();
  }
  for (const table of TABLES) {
    replaceLocal(db, table, remoteByTable[table]);
  }
  const settings = await request("keep_settings", { query: "?select=*" });
  const upsert = db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  );
  for (const row of settings || []) upsert.run(row.key, row.value);
  return { pulled: true };
}

const CONFLICT = {
  pillars: "id",
  elements: "id",
  actions: "id",
  feed_days: "date",
  feed_cards: "id",
  goal_completions: "id",
  content_cache: "key",
  daily_plans: "date",
  plan_swaps: "id",
  feed_stream: "date,idx",
  card_skips: "date,card_id",
  skip_appearances: "date,slot_id",
  filler_seen: "filler_id,date",
  filler_xp: "date,slot_id",
  player_state: "id",
  daily_quests: "date,quest_id",
};

export async function pushSupabase(db) {
  if (!supabaseConfigured()) return { pushed: false };
  for (const table of TABLES) {
    const local = rows(db, table);
    if (!local.length) continue;
    await request(table, {
      method: "POST",
      query: `?on_conflict=${CONFLICT[table]}`,
      prefer: "resolution=merge-duplicates,return=minimal",
      body: local,
    });
  }
  const settings = db.prepare("SELECT key, value FROM settings").all();
  if (settings.length) {
    await request("keep_settings", {
      method: "POST",
      query: "?on_conflict=key",
      prefer: "resolution=merge-duplicates,return=minimal",
      body: settings,
    });
  }
  return { pushed: true };
}

export async function syncSupabase(db, direction = "both") {
  if (!supabaseConfigured()) return { enabled: false };
  if (direction === "pull" || direction === "both") {
    const pulled = await pullSupabase(db);
    if (pulled.empty || direction === "both") await pushSupabase(db);
    return { enabled: true, ...pulled };
  }
  await pushSupabase(db);
  return { enabled: true, pushed: true };
}
