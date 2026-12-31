const feedEl = document.querySelector("#feed");
const panel = document.querySelector("#panel");
const sheet = document.querySelector("#sheet");
const pull = document.querySelector("#pull");
const burst = document.querySelector("#burst");
const countEl = document.querySelector("#count");
const segmentsEl = document.querySelector("#segments");

const COLORS = {
  Body: "#e85d4c",
  "Self-belief": "#f0a202",
  "Emotional regulation": "#3d8bfd",
  "Focus and present moment awareness": "#7c5cfc",
  "Risk and reward assessment": "#1f9d8a",
  "Course strategy mapping": "#2f9e44",
  "Miss management and recovery": "#d9480f",
  "Professional development": "#c2255c",
};

const state = {
  data: null,
  selected: {},
  notes: {},
  chess: {},
  trivia: {},
  timers: {},
  ounces: {},
  expanded: {},
  playing: false,
  pullStart: 0,
  refreshing: false,
  lastTap: 0,
  lastTapId: 0,
  completing: false,
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

async function apiOnce(path, options = {}) {
  const timeout = options.timeout ?? 10000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(path, {
      method: options.method || "GET",
      headers: options.body ? { "Content-Type": "application/json" } : undefined,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Request failed");
    return data;
  } catch (err) {
    if (err?.name === "AbortError") throw new Error("Load timed out");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function api(path, options = {}) {
  try {
    return await apiOnce(path, options);
  } catch (err) {
    if (options.retry === false) throw err;
    return apiOnce(path, options);
  }
}

function showSkeletons() {
  feedEl.innerHTML = `
    <article class="post skeleton" aria-hidden="true">
      <div class="skel-media"></div>
      <div class="skel-line"></div>
      <div class="skel-line short"></div>
    </article>`;
}

function showLoadError(message) {
  feedEl.innerHTML = `
    <section class="empty">
      <h2>Can’t load Keep</h2>
      <p>${escapeHtml(message || "Load failed")}</p>
      <button id="retry-load" type="button">Retry</button>
    </section>`;
  feedEl.querySelector("#retry-load").onclick = () => loadApp();
}

async function loadSpotifyStatus() {
  if (!state.data) return;
  try {
    state.data.spotify = await api("/api/spotify/status", { timeout: 2000, retry: false });
    renderFeed();
  } catch {
    // Keep the cached Spotify status from bootstrap.
  }
}

async function loadApp() {
  showSkeletons();
  try {
    state.data = await api("/api/bootstrap");
    renderFeed();
    loadSpotifyStatus();
  } catch (err) {
    showLoadError(err.message);
  }
}

function applyTheme(theme) {
  const next = theme || localStorage.getItem("keep-theme") || "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("keep-theme", next);
  document.querySelector('meta[name="theme-color"]').setAttribute("content", next === "light" ? "#fafafa" : "#000000");
}

function captionFor(card) {
  const payload = card.payload || {};
  if (payload.caption) return payload.caption;
  if (card.kind === "trivia") return payload.question || card.element.title;
  if (card.kind === "chess") return `${card.element.title}: decision training.`;
  if (card.kind === "music") return `${payload.title || "Track"} · ${payload.artist || ""}`.trim();
  if (card.kind === "science") return payload.title || card.element.title;
  if (card.kind === "reflection") return payload.prompt || card.element.title;
  if (card.kind === "challenge") return payload.prompt || card.element.title;
  return payload.prompt || card.element.title;
}

function creditFor(card) {
  const payload = card.payload || {};
  const bits = [payload.credit || payload.source, payload.license].filter(Boolean);
  return bits.join(" · ");
}

function mediaFor(card) {
  return card.payload?.imageUrl || card.payload?.artwork || "";
}

function parseFen(fen) {
  const rows = String(fen || "").split(" ")[0].split("/");
  const board = [];
  for (const row of rows) {
    const line = [];
    for (const ch of row) {
      if (/\d/.test(ch)) line.push(...Array(Number(ch)).fill(""));
      else line.push(ch);
    }
    board.push(line);
  }
  return board;
}

const PIECES = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟", K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙" };

function squareName(r, file) {
  return `${String.fromCharCode(97 + file)}${8 - r}`;
}

function chessBoard(card) {
  const board = parseFen(card.payload?.fen);
  const selected = state.chess[card.id]?.from;
  return `<div class="board">${board.map((row, r) => row.map((piece, file) => {
    const name = squareName(r, file);
    const tone = (r + file) % 2 ? "dark" : "light";
    return `<button class="sq ${tone}${selected === name ? " sel" : ""}" data-sq="${card.id}:${r}:${file}" type="button">${PIECES[piece] || ""}</button>`;
  }).join("")).join("")}</div><p class="note">${escapeHtml(state.chess[card.id]?.note || "Play the first move.")}</p>`;
}

function stageFor(card) {
  const payload = card.payload || {};
  if (card.kind === "music") {
    const hint = state.data?.spotify?.loggedIn ? "" : `<p class="hint">Connect Keep in Spotify</p>`;
    return `
      <div class="stage">
        ${payload.artwork ? `<img class="music-art" src="${escapeHtml(payload.artwork)}" alt="" />` : `<div class="music-art"></div>`}
        <div class="music-meta"><h2>${escapeHtml(payload.title || "Track")}</h2><p>${escapeHtml(payload.artist || "")}</p></div>
        <button class="play" data-play="${card.id}" type="button" aria-label="Play">${state.playing ? "❚❚" : "▶"}</button>
        ${hint}
        ${payload.url ? `<a class="open-spotify" href="${escapeHtml(payload.url)}" target="_blank" rel="noreferrer">Open in Spotify</a>` : ""}
      </div>`;
  }
  if (card.kind === "chess") return `<div class="stage">${chessBoard(card)}</div>`;
  if (card.kind === "trivia") {
    const picked = state.trivia[card.id];
    return `
      <div class="stage">
        <p class="question">${escapeHtml(payload.question || "")}</p>
        <div class="chips">
          ${(payload.choices || []).map((choice) => {
            const mark = picked ? (choice === payload.answer ? " correct" : choice === picked ? " wrong" : "") : "";
            return `<button class="chip${mark}" data-choice="${card.id}" data-answer="${escapeHtml(choice)}" type="button">${escapeHtml(choice)}</button>`;
          }).join("")}
        </div>
      </div>`;
  }
  if (card.kind === "reflection" || payload.layout === "type") {
    const prompt = payload.prompt || payload.caption || card.element.title;
    return `
      <div class="stage">
        <p class="${payload.layout === "type" ? "" : "prompt"}">${payload.layout === "type" ? `<span class="type-title">${escapeHtml(card.element.title)}</span>` : escapeHtml(prompt)}</p>
        ${card.kind === "reflection" ? `<textarea data-note="${card.id}" placeholder="Write a line">${escapeHtml(state.notes[card.id] || "")}</textarea>` : ""}
      </div>`;
  }
  if (card.kind === "challenge") {
    if (payload.checkin === "ounces") {
      const logged = state.ounces[card.id] || 0;
      const target = payload.targetOz || 80;
      return `
        <div class="stage">
          <p class="prompt">${escapeHtml(payload.prompt || card.element.title)}</p>
          <p class="ounces">${logged} / ${target} oz</p>
          <div class="timer-actions">
            <button data-oz="${card.id}" data-add="8" type="button">+8 oz</button>
            <button data-oz="${card.id}" data-add="20" type="button">+20 oz</button>
          </div>
        </div>`;
    }
    if (payload.timed) {
      const left = state.timers[card.id]?.left ?? payload.seconds ?? 180;
      return `
        <div class="stage">
          <p class="prompt">${escapeHtml(payload.prompt || card.element.title)}</p>
          <div class="timer" data-timer="${card.id}">${formatTime(left)}</div>
          <div class="timer-actions">
            <button data-timer-toggle="${card.id}" type="button">${state.timers[card.id]?.running ? "Pause" : "Start"}</button>
            <button data-timer-reset="${card.id}" type="button">Reset</button>
          </div>
        </div>`;
    }
    return `
      <div class="stage">
        <p class="prompt">${escapeHtml(payload.prompt || card.element.title)}</p>
      </div>`;
  }
  if (card.kind === "science") {
    return `<div class="stage"><p class="question">${escapeHtml(payload.title || card.element.title)}</p><p>${escapeHtml(payload.explanation || "")}</p></div>`;
  }
  return "";
}

function formatTime(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

function renderChrome() {
  const feed = state.data?.feed;
  if (!feed) return;
  const done = feed.doneToday || 0;
  const total = feed.total || 0;
  countEl.textContent = `${done} of ${total}`;
  const marks = Math.min(8, Math.max(1, feed.remaining || 1));
  segmentsEl.innerHTML = Array.from({ length: marks }, (_, index) => `<i class="${index === 0 ? "on" : ""}"></i>`).join("");
}

function renderFeed() {
  const cards = state.data?.feed?.cards || [];
  renderChrome();
  if (!cards.length) {
    feedEl.innerHTML = `<section class="empty"><h2>Today is clear</h2><p>Every outstanding goal is done.</p></section>`;
    return;
  }
  feedEl.innerHTML = cards.map((card) => {
    const image = mediaFor(card);
    const photo = card.kind === "image" && image && card.payload?.layout !== "type";
    const challengePhoto = card.kind === "challenge" && image;
    const sciencePhoto = card.kind === "science" && image;
    const bg = photo || challengePhoto || sciencePhoto;
    const tone = card.kind === "reflection" ? "reflect" : card.payload?.layout === "type" || (card.kind === "image" && !image) ? "type-card" : "";
    const caption = captionFor(card);
    const open = state.expanded[card.id] ? " open" : "";
    return `
      <article class="post ${tone}" data-card="${card.id}">
        ${bg ? `<img class="media" src="${escapeHtml(image)}" alt="" />` : `<div class="media-fallback"></div>`}
        <div class="scrim"></div>
        <header class="post-head">
          <span class="avatar" style="background:${COLORS[card.element.pillar] || "#444"}">${escapeHtml(card.element.title.slice(0, 1))}</span>
          <div><strong>${escapeHtml(card.element.title)}</strong><small>${escapeHtml(card.element.pillar)}</small></div>
          <span class="today">Today</span>
        </header>
        ${stageFor(card)}
        <div class="rail">
          <button data-complete="${card.id}" type="button"><span class="glyph">✓</span><small>Done</small></button>
          <button data-open="${card.id}" type="button"><span class="glyph">☰</span><small>Actions</small></button>
          <button data-reflect="${card.id}" type="button"><span class="glyph">✎</span><small>Reflect</small></button>
          ${card.payload?.url ? `<a href="${escapeHtml(card.payload.url)}" target="_blank" rel="noreferrer"><span class="glyph">↗</span><small>Source</small></a>` : `<button type="button" disabled><span class="glyph">↗</span><small>Source</small></button>`}
        </div>
        <div class="caption${open}">
          <strong>${escapeHtml(card.element.title)}</strong>
          <p>${escapeHtml(caption)}</p>
          ${caption.length > 72 ? `<button class="more" data-more="${card.id}" type="button">${state.expanded[card.id] ? "less" : "more"}</button>` : ""}
          <div class="credit">${escapeHtml(creditFor(card))}</div>
        </div>
      </article>`;
  }).join("");
}

function closeSheet() {
  sheet.classList.add("hidden");
  sheet.innerHTML = "";
}

function openSheet(card, mode) {
  sheet.classList.remove("hidden");
  const note = state.notes[card.id] || "";
  sheet.innerHTML = `
    <div class="sheet-card" id="sheet-card">
      <div class="handle" id="sheet-handle"></div>
      <h2>${escapeHtml(card.element.title)}</h2>
      <p class="meta">${mode === "reflect" ? "Save a note with this rep." : "Choose what you want to accomplish."}</p>
      ${mode === "reflect" ? `<textarea data-note="${card.id}" placeholder="Write a line">${escapeHtml(note)}</textarea>` : card.actions.map((action) => `
        <button class="action${state.selected[card.id] === action.id ? " on" : ""}" data-action="${action.id}" type="button">${escapeHtml(action.title)}</button>
      `).join("")}
    </div>`;
  const cardEl = sheet.querySelector("#sheet-card");
  let startY = 0;
  const handle = sheet.querySelector("#sheet-handle");
  handle.addEventListener("pointerdown", (event) => { startY = event.clientY; });
  handle.addEventListener("pointerup", (event) => {
    if (event.clientY - startY > 40) closeSheet();
  });
  sheet.querySelectorAll("[data-action]").forEach((btn) => {
    btn.onclick = () => {
      state.selected[card.id] = Number(btn.dataset.action);
      closeSheet();
    };
  });
  sheet.querySelectorAll("[data-note]").forEach((field) => {
    field.oninput = () => { state.notes[card.id] = field.value; };
  });
}

function ring(done, goal = 7) {
  const pct = Math.max(0, Math.min(1, done / goal));
  const circ = 2 * Math.PI * 11;
  return `<svg class="ring-progress" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11" fill="none" stroke="rgba(127,127,127,0.35)" stroke-width="3"/><circle cx="14" cy="14" r="11" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="${circ}" stroke-dashoffset="${circ * (1 - pct)}" transform="rotate(-90 14 14)"/></svg>`;
}

function showProfile(kind) {
  const map = state.data.map;
  const history = state.data.history;
  panel.classList.remove("hidden");
  const goals = map.pillars.flatMap((pillar) => pillar.goals.map((goal) => ({ ...goal, pillar: pillar.name })));
  const shown = kind === "history" ? goals.filter((goal) => goal.completions > 0) : goals;
  panel.innerHTML = `
    <div class="panel-top">
      <button class="icon-btn" id="close-panel" type="button">←</button>
      <strong>${kind === "history" ? "History" : "Map"}</strong>
      <span>${map.touched || 0}/${map.total}</span>
    </div>
    <div class="highlights">
      ${map.pillars.map((pillar) => `
        <button class="highlight" data-pillar="${escapeHtml(pillar.name)}" type="button">
          <span class="ring" style="color:${COLORS[pillar.name] || "#888"}">${escapeHtml(pillar.name.slice(0, 1))}</span>
          <small>${escapeHtml(pillar.name)}</small>
        </button>
      `).join("")}
    </div>
    <div class="grid" id="goal-grid">
      ${shown.map((goal) => `
        <button class="cell" data-developed="${goal.id}" data-on="${goal.developed ? "1" : "0"}" data-pillar-name="${escapeHtml(goal.pillar)}" type="button">
          <strong>${escapeHtml(goal.title)}</strong>
          <small>${goal.completions} done</small>
          ${ring(goal.completions)}
        </button>
      `).join("") || `<p class="meta">No completions yet.</p>`}
    </div>
    ${kind === "history" ? `<div class="history-list">${(history.recent || []).slice(0, 12).map((row) => `
      <div class="history-row"><strong>${escapeHtml(row.goal)}</strong><p>${escapeHtml(row.pillar)} · ${escapeHtml(row.date)}</p></div>
    `).join("")}</div>` : ""}
  `;
  panel.querySelector("#close-panel").onclick = () => panel.classList.add("hidden");
  panel.querySelectorAll("[data-pillar]").forEach((btn) => {
    btn.onclick = () => {
      panel.querySelectorAll(".cell").forEach((cell) => {
        cell.hidden = cell.dataset.pillarName !== btn.dataset.pillar;
      });
    };
  });
  panel.querySelectorAll("[data-developed]").forEach((btn) => {
    btn.onclick = async () => {
      state.data.map = await api(`/api/elements/${btn.dataset.developed}/developed`, { method: "POST", body: { developed: btn.dataset.on !== "1" } });
      state.data.feed = await api("/api/feed");
      showProfile(kind);
    };
  });
}

function showBurst() {
  burst.classList.remove("hidden");
  burst.style.animation = "none";
  void burst.offsetWidth;
  burst.style.animation = "";
  setTimeout(() => burst.classList.add("hidden"), 520);
}

async function complete(cardId) {
  if (state.completing) return;
  state.completing = true;
  const post = feedEl.querySelector(`[data-card="${cardId}"]`);
  const button = post?.querySelector(`[data-complete="${cardId}"] .glyph`);
  button?.classList.add("done");
  showBurst();
  post?.classList.add("leaving");
  try {
    await new Promise((resolve) => setTimeout(resolve, 280));
    state.data.feed = await api(`/api/cards/${cardId}/complete`, {
      method: "POST",
      body: { actionId: state.selected[cardId] || null, note: state.notes[cardId] || "" },
    });
    state.data.history = await api("/api/history");
    state.data.map = await api("/api/map");
    renderFeed();
    feedEl.scrollTo({ top: 0, behavior: "smooth" });
  } finally {
    state.completing = false;
  }
}

async function togglePlay(card) {
  try {
    if (state.playing) {
      state.data.spotify = await api("/api/spotify/pause", { method: "POST", body: {} });
      state.playing = false;
    } else {
      state.data.spotify = await api("/api/spotify/play", { method: "POST", body: { uri: card.payload?.uri || "" } });
      state.playing = true;
    }
  } catch (err) {
    state.data.spotify = { ...(state.data.spotify || {}), loggedIn: false, detail: err.message };
    state.playing = false;
  }
  renderFeed();
}

function tickTimers() {
  let dirty = false;
  for (const [id, timer] of Object.entries(state.timers)) {
    if (!timer.running) continue;
    timer.left = Math.max(0, timer.left - 1);
    if (timer.left === 0) timer.running = false;
    const el = feedEl.querySelector(`[data-timer="${id}"]`);
    if (el) el.textContent = formatTime(timer.left);
    else dirty = true;
  }
  if (dirty) renderFeed();
}

feedEl.addEventListener("click", (event) => {
  const open = event.target.closest("[data-open]");
  const reflect = event.target.closest("[data-reflect]");
  const done = event.target.closest("[data-complete]");
  const more = event.target.closest("[data-more]");
  const choice = event.target.closest("[data-choice]");
  const square = event.target.closest("[data-sq]");
  const play = event.target.closest("[data-play]");
  const ounces = event.target.closest("[data-oz]");
  if (ounces) {
    const id = Number(ounces.dataset.oz);
    state.ounces[id] = (state.ounces[id] || 0) + Number(ounces.dataset.add || 0);
    renderFeed();
    return;
  }
  const toggle = event.target.closest("[data-timer-toggle]");
  const reset = event.target.closest("[data-timer-reset]");
  if (event.target.closest("a, textarea, input")) return;
  if (open || reflect) {
    const id = Number((open || reflect).dataset.open || (open || reflect).dataset.reflect);
    const card = state.data.feed.cards.find((item) => item.id === id);
    if (card) openSheet(card, reflect ? "reflect" : "actions");
    return;
  }
  if (done) {
    complete(Number(done.dataset.complete));
    return;
  }
  if (more) {
    const id = Number(more.dataset.more);
    state.expanded[id] = !state.expanded[id];
    renderFeed();
    return;
  }
  if (choice) {
    state.trivia[Number(choice.dataset.choice)] = choice.dataset.answer;
    renderFeed();
    return;
  }
  if (play) {
    const card = state.data.feed.cards.find((item) => item.id === Number(play.dataset.play));
    if (card) togglePlay(card);
    return;
  }
  if (toggle) {
    const id = Number(toggle.dataset.timerToggle);
    const card = state.data.feed.cards.find((item) => item.id === id);
    const current = state.timers[id] || { left: card?.payload?.seconds || 90, running: false };
    current.running = !current.running;
    state.timers[id] = current;
    renderFeed();
    return;
  }
  if (reset) {
    const id = Number(reset.dataset.timerReset);
    const card = state.data.feed.cards.find((item) => item.id === id);
    state.timers[id] = { left: card?.payload?.seconds || 90, running: false };
    renderFeed();
    return;
  }
  if (square) {
    const [cardId, r, file] = square.dataset.sq.split(":");
    const card = state.data.feed.cards.find((item) => item.id === Number(cardId));
    if (!card) return;
    const current = state.chess[card.id] || {};
    const name = squareName(Number(r), Number(file));
    if (!current.from) {
      state.chess[card.id] = { from: name };
      renderFeed();
      return;
    }
    const move = `${current.from}${name}`;
    const expected = (card.payload.solution || [])[0] || "";
    state.chess[card.id] = { note: expected.startsWith(move) ? "That is the first move." : "Not the puzzle move. Try again." };
    renderFeed();
  }
});

feedEl.addEventListener("pointerup", (event) => {
  if (event.target.closest("button, a, textarea")) return;
  const post = event.target.closest("[data-card]");
  if (!post) return;
  const id = Number(post.dataset.card);
  const now = Date.now();
  if (state.lastTapId === id && now - state.lastTap < 280) complete(id);
  state.lastTap = now;
  state.lastTapId = id;
});

feedEl.addEventListener("input", (event) => {
  const field = event.target.closest("[data-note]");
  if (field) state.notes[Number(field.dataset.note)] = field.value;
});

document.querySelector("#map-btn").onclick = () => showProfile("map");
document.querySelector("#history-btn").onclick = () => showProfile("history");
document.querySelector("#theme-btn").onclick = () => applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light");
sheet.onclick = (event) => { if (event.target === sheet) closeSheet(); };

feedEl.addEventListener("touchstart", (event) => {
  state.pullStart = feedEl.scrollTop <= 0 ? event.touches[0].clientY : 0;
}, { passive: true });
feedEl.addEventListener("touchmove", (event) => {
  if (!state.pullStart) return;
  pull.classList.toggle("show", event.touches[0].clientY - state.pullStart > 50);
}, { passive: true });
feedEl.addEventListener("touchend", async () => {
  if (!pull.classList.contains("show") || state.refreshing) return;
  state.refreshing = true;
  pull.textContent = "Refreshing";
  try {
    state.data.feed = await api("/api/feed/refresh", { method: "POST", body: {} });
    renderFeed();
  } finally {
    pull.textContent = "Pull to refresh";
    pull.classList.remove("show");
    state.pullStart = 0;
    state.refreshing = false;
  }
});

async function reloadIfNewDay() {
  if (!state.data?.feed?.date) return;
  const zone = state.data.feed.timezone || "America/Phoenix";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  if (today === state.data.feed.date) return;
  state.data = await api("/api/bootstrap");
  state.selected = {};
  state.chess = {};
  renderFeed();
  loadSpotifyStatus();
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") reloadIfNewDay().catch(() => {});
});
setInterval(() => { reloadIfNewDay().catch(() => {}); }, 60000);
setInterval(tickTimers, 1000);

applyTheme();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
loadApp();
