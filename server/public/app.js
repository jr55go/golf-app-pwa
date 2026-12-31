import { stageMarkup } from "./card-surface.js";

const feedEl = document.querySelector("#feed");
const panel = document.querySelector("#panel");
const sheet = document.querySelector("#sheet");
const pull = document.querySelector("#pull");
const burst = document.querySelector("#burst");
const countEl = document.querySelector("#count");
const levelEl = document.querySelector("#level");
const comboEl = document.querySelector("#combo");
const xpFill = document.querySelector("#xp-fill");

const COLORS = {
  Body: "#e85d4c",
  "Self-belief": "#f0a202",
  "Emotional regulation": "#3d8bfd",
  "Practice and competition": "#7c5cfc",
  "Focus and present moment awareness": "#7c5cfc",
  "Risk and reward assessment": "#1f9d8a",
  "Ball striking": "#2f9e44",
  "Course strategy mapping": "#2f9e44",
  "Miss management and recovery": "#d9480f",
  "Professional development": "#c2255c",
};

function pillInk(hex) {
  const raw = String(hex || "#444444").replace("#", "");
  const value = Number.parseInt(raw.length === 3 ? raw.split("").map((part) => part + part).join("") : raw, 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => {
    const scaled = channel / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  });
  const background = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  const white = 1.05 / (background + 0.05);
  const black = (background + 0.05) / 0.05;
  return white >= black ? "#fff" : "#000";
}

const state = {
  data: null,
  selected: {},
  notes: {},
  trivia: {},
  timers: {},
  ounces: {},
  plate: {},
  reps: {},
  scores: {},
  historyDate: "",
  gratitude: {},
  checks: {},
  reframe: {},
  breathe: {},
  listen: {},
  viz: {},
  expanded: {},
  playing: false,
  pullStart: 0,
  refreshing: false,
  lastTap: 0,
  lastTapId: 0,
  completing: false,
  stream: [],
  nextCursor: 0,
  blocked: false,
  locked: false,
  browseFacts: false,
  dayComplete: false,
  passed: {},
  activeIndex: 0,
  loadingPage: false,
  revealed: {},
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
    state.stream = [];
    state.nextCursor = 0;
    state.passed = {};
    await loadPage(true);
    await revealLock();
    renderFeed();
    if (state.locked) focusLock();
    loadSpotifyStatus();
    if (!state.data.feed?.week?.setupComplete) showWeekSetup();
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

function cardHeadline(card) {
  return card.payload?.headline || card.payload?.what || card.element?.title || "";
}

function captionFor(card) {
  const payload = card.payload || {};
  if (payload.why) return payload.why;
  if (payload.caption && !/\d{1,2}:\d{2}/.test(payload.caption)) return payload.caption;
  if (card.kind === "trivia") return payload.question || card.element.title;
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
  if (card.payload?.imageUrl) return card.payload.imageUrl;
  if (card.payload?.mode === "listen") return "";
  return "";
}

function ringWidget(value, target, label) {
  const pct = Math.max(0, Math.min(1, (Number(value) || 0) / Math.max(1, Number(target) || 1)));
  const circ = 2 * Math.PI * 42;
  return `<div class="widget-ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="8"/><circle cx="50" cy="50" r="42" fill="none" stroke="#fff" stroke-width="8" stroke-dasharray="${circ}" stroke-dashoffset="${circ * (1 - pct)}" transform="rotate(-90 50 50)"/></svg><strong>${escapeHtml(label)}</strong></div>`;
}

function stageFor(card) {
  return stageMarkup(card, state);
  const payload = card.payload || {};
  const headline = cardHeadline(card);
  if (card.kind === "music" || payload.mode === "listen") {
    const paired = Boolean(state.data?.spotify?.loggedIn);
    const playing = Boolean(state.playing && state.listen[card.id]);
    const listened = state.listen[card.id]?.seconds || 0;
    const duration = Number(payload.durationSeconds) || 0;
    const pct = duration ? Math.min(100, Math.round((listened / duration) * 100)) : Math.min(100, listened);
    return `
      <div class="stage music-stage">
        ${payload.artwork ? `<img class="music-art" src="${escapeHtml(payload.artwork)}" alt="" />` : `<div class="music-art"></div>`}
        <div class="music-meta">
          <h2>${escapeHtml(headline || payload.title || "Episode")}</h2>
          <p>${escapeHtml(payload.show || payload.artist || "")}</p>
        </div>
        ${paired ? `<button class="play" data-play="${card.id}" type="button" aria-label="${playing ? "Pause" : "Play"}">${playing ? "❚❚" : "▶"}</button>` : ""}
        ${paired && playing ? `<div class="play-progress" aria-hidden="true"><i style="width:${pct}%"></i></div><p class="hint">${listened}s</p>` : ""}
        ${!paired && payload.url ? `<a class="open-spotify-btn" href="${escapeHtml(payload.url)}" target="_blank" rel="noreferrer">Open in Spotify</a>` : ""}
      </div>`;
  }
  if (card.kind === "scenario" || payload.widget === "scenario") {
    const picked = state.trivia[card.id];
    return `
      <div class="stage">
        <p class="action-title">${escapeHtml(headline)}</p>
        <p class="question">${escapeHtml(payload.hole || payload.how || "")}</p>
        <div class="chips">
          ${(payload.choices || []).map((choice) => {
            const mark = picked ? (choice === payload.answer ? " correct" : choice === picked ? " wrong" : "") : "";
            return `<button class="chip${mark}" data-choice="${card.id}" data-answer="${escapeHtml(choice)}" type="button">${escapeHtml(choice)}</button>`;
          }).join("")}
        </div>
        ${picked ? `<p class="note">${escapeHtml(payload.explain || "")}</p>` : ""}
      </div>`;
  }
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
  if (payload.widget === "gratitude") {
    const lines = state.gratitude[card.id] || ["", "", ""];
    return `
      <div class="stage">
        <p class="prompt">${escapeHtml(headline)}</p>
        ${[0,1,2].map((i) => `<input class="gratitude" data-gratitude="${card.id}" data-line="${i}" value="${escapeHtml(lines[i] || "")}" placeholder="Gratitude ${i + 1}" />`).join("")}
      </div>`;
  }
  if (payload.widget === "reframe") {
    const row = state.reframe[card.id] || { thought: "", cue: "" };
    return `
      <div class="stage">
        <p class="prompt">${escapeHtml(headline)}</p>
        <input class="gratitude" data-reframe="${card.id}" data-field="thought" value="${escapeHtml(row.thought)}" placeholder="Negative thought" />
        <input class="gratitude" data-reframe="${card.id}" data-field="cue" value="${escapeHtml(row.cue)}" placeholder="Committed cue" />
      </div>`;
  }
  if (payload.widget === "bodyscan" || payload.widget === "reset") {
    const step = state.viz[card.id] || 0;
    const steps = payload.widget === "reset" ? ["Name 3 things you see", "Name 2 things you feel", "Name the next shot"] : (payload.steps || []);
    return `
      <div class="stage">
        <p class="prompt">${escapeHtml(headline)}</p>
        <p class="question">${escapeHtml(steps[Math.min(step, steps.length - 1)] || "Done")}</p>
        <div class="timer-actions"><button data-viz="${card.id}" type="button">Next</button></div>
      </div>`;
  }
  if (payload.widget === "breathe" || payload.widget === "breathe478" || payload.widget === "preshot") {
    const phase = state.breathe[card.id]?.phase || "Ready";
    const scale = state.breathe[card.id]?.scale || 0.7;
    return `
      <div class="stage">
        <p class="prompt">${escapeHtml(headline)}</p>
        <div class="pacer" style="transform:scale(${scale})">${escapeHtml(phase)}</div>
        <div class="timer-actions"><button data-breathe="${card.id}" type="button">${state.breathe[card.id]?.running ? "Pause" : "Start"}</button></div>
      </div>`;
  }
  if (payload.widget === "visualize") {
    const step = state.viz[card.id] || 0;
    const steps = payload.steps || [];
    return `
      <div class="stage">
        <p class="prompt">${escapeHtml(headline)}</p>
        <p class="question">${escapeHtml(steps[step] || "Done")}</p>
        <div class="timer-actions"><button data-viz="${card.id}" type="button">${step + 1 >= steps.length ? "Finish" : "Next step"}</button></div>
      </div>`;
  }
  if (payload.widget === "checklist") {
    const checked = state.checks[card.id] || {};
    return `
      <div class="stage">
        <p class="prompt">${escapeHtml(headline)}</p>
        ${(payload.checklist || []).map((item, i) => `<label class="check-row"><input data-check="${card.id}" data-item="${i}" type="checkbox" ${checked[i] ? "checked" : ""}/> ${escapeHtml(item)}</label>`).join("")}
      </div>`;
  }
  if (payload.widget === "journal" || card.kind === "reflection" || payload.layout === "type") {
    return `
      <div class="stage">
        <p class="prompt">${escapeHtml(headline)}</p>
        <textarea data-note="${card.id}" placeholder="Write a line">${escapeHtml(state.notes[card.id] || "")}</textarea>
      </div>`;
  }
  if (card.kind === "challenge" || card.kind === "image") {
    if (payload.widget === "meals") {
      return `
        <div class="stage">
          <p class="prompt">${escapeHtml(headline)}</p>
        </div>`;
    }
    if (payload.widget === "ounces" || payload.checkin === "ounces") {
      const logged = state.ounces[card.id] || 0;
      const target = payload.targetOz || payload.target || 80;
      return `
        <div class="stage">
          <p class="prompt">${escapeHtml(headline)}</p>
          ${ringWidget(logged, target, `${logged} / ${target} oz`)}
          <div class="timer-actions">
            <button data-oz="${card.id}" data-add="8" type="button">+8 oz</button>
            <button data-oz="${card.id}" data-add="20" type="button">+20 oz</button>
          </div>
        </div>`;
    }
    if (payload.widget === "timer" || payload.timed) {
      const total = payload.seconds || 180;
      const left = state.timers[card.id]?.left ?? total;
      return `
        <div class="stage">
          <p class="prompt">${escapeHtml(headline)}</p>
          ${ringWidget(total - left, total, `${left}s`)}
          <div class="timer-actions">
            <button data-timer-toggle="${card.id}" type="button">${state.timers[card.id]?.running ? "Pause" : "Start"}</button>
            <button data-timer-reset="${card.id}" type="button">Reset</button>
          </div>
        </div>`;
    }
    if (payload.widget === "sets") {
      const sets = state.reps[card.id] || 0;
      return `
        <div class="stage">
          <p class="prompt">${escapeHtml(headline)}</p>
          ${payload.pumpTitle ? `<div class="pump-row">${payload.artwork ? `<img class="pump-art" src="${escapeHtml(payload.artwork)}" alt="" />` : ""}<div><strong>${escapeHtml(payload.pumpTitle)}</strong><small>${escapeHtml(payload.pumpArtist || "")}</small></div>${state.data?.spotify?.loggedIn ? `<button class="play small" data-play="${card.id}" type="button" aria-label="Play pump-up track">${state.playing ? "❚❚" : "▶"}</button>` : payload.url ? `<a class="open-spotify-btn compact" href="${escapeHtml(payload.url)}" target="_blank" rel="noreferrer">Open in Spotify</a>` : ""}</div>` : ""}
          ${ringWidget(sets, payload.target || 4, `${sets} sets`)}
          <div class="timer-actions">
            <button data-rep="${card.id}" data-add="-1" type="button">−</button>
            <button data-rep="${card.id}" data-add="1" type="button">+</button>
          </div>
        </div>`;
    }
    if (payload.widget === "grocery" || payload.widget === "checklist" && payload.mode === "offline") {
      const checked = state.checks[card.id] || {};
      return `
        <div class="stage">
          <p class="prompt">${escapeHtml(headline)}</p>
          ${(payload.checklist || []).map((item, i) => `<label class="check-row"><input data-check="${card.id}" data-item="${i}" type="checkbox" ${checked[i] ? "checked" : ""}/> ${escapeHtml(item)}</label>`).join("")}
        </div>`;
    }
    if (payload.widget === "score") {
      const score = state.scores[card.id] || { makes: 0, attempts: 0 };
      return `
        <div class="stage">
          <p class="prompt">${escapeHtml(headline)}</p>
          ${ringWidget(score.makes, payload.target || 8, `${score.makes}/${score.attempts}`)}
          <div class="timer-actions">
            <button data-score="${card.id}" data-make="1" type="button">Make</button>
            <button data-score="${card.id}" data-make="0" type="button">Miss</button>
          </div>
        </div>`;
    }
    const reps = state.reps[card.id] || 0;
    return `
      <div class="stage">
        <p class="prompt">${escapeHtml(headline)}</p>
        ${ringWidget(reps, payload.target || 8, `${reps}`)}
        <div class="timer-actions">
          <button data-rep="${card.id}" data-add="-1" type="button">−</button>
          <button data-rep="${card.id}" data-add="1" type="button">+</button>
        </div>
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
  const game = feed.game || {};
  if (levelEl) levelEl.textContent = `Lv ${game.level || 1}`;
  if (comboEl) comboEl.textContent = `${Number(game.combo || 1).toFixed(1)}× · ${game.streak || 0}d`;
  if (xpFill) xpFill.style.width = `${Math.round(((game.levelProgress || 0) / (game.levelXp || 120)) * 100)}%`;
}

async function loadPage(reset = false) {
  if (state.loadingPage) return;
  if (!reset && (state.blocked || state.locked)) return;
  state.loadingPage = true;
  try {
    const cursor = reset ? 0 : state.nextCursor;
    const browse = state.browseFacts ? "&browse=1" : "";
    const page = await api(`/api/feed/page?cursor=${cursor}&limit=20${browse}`);
    state.dayComplete = Boolean(page.dayComplete);
    if (page.dayComplete && !state.browseFacts) {
      state.stream = page.cards;
    } else if (state.browseFacts && reset) {
      state.stream = page.cards;
    } else {
      state.stream = reset ? page.cards : state.stream.concat(page.cards);
    }
    state.nextCursor = page.nextCursor;
    state.blocked = Boolean(page.blocked) && !state.browseFacts;
    state.locked = Boolean(page.locked);
    if (state.data?.feed) {
      state.data.feed.game = page.game;
      state.data.feed.lock = page.locked ? { index: page.lockIndex } : null;
    }
  } finally {
    state.loadingPage = false;
  }
}

async function revealLock() {
  let guard = 0;
  while (state.locked && state.stream.findIndex((card) => card.locked) < 0 && guard < 12) {
    const before = state.stream.length;
    state.locked = false;
    await loadPage(false);
    state.locked = true;
    guard += 1;
    if (state.stream.length === before) break;
  }
}

function focusLock() {
  const index = state.stream.findIndex((card) => card.locked);
  if (index < 0) return;
  state.locked = true;
  feedEl.classList.add("locked");
  const lock = feedEl.querySelector(".lock-screen");
  const top = lock ? lock.offsetTop : index * feedEl.clientHeight;
  feedEl.scrollTop = top;
  state.activeIndex = index;
}

function fillerStage(card) {
  const item = card.payload || {};
  const revealed = state.revealed[card.slotId];
  if (card.fillerKind === "poll" || item.kind === "poll") {
    return `
      <div class="stage" data-widget="filler">
        <p class="filler-kicker">Which club?</p>
        <p class="question">${escapeHtml(item.title || "")}</p>
        ${(item.choices || []).map((choice) => `<button class="chip" data-reveal="${escapeHtml(card.slotId)}" type="button">${escapeHtml(choice)}</button>`).join("")}
        ${revealed ? `<p class="reveal">${escapeHtml(item.answer || "")} · ${escapeHtml(item.body || "")}</p>` : ""}
      </div>`;
  }
  if (card.fillerKind === "trivia" || item.kind === "trivia" || card.fillerKind === "rules") {
    const picked = state.trivia[card.slotId];
    return `
      <div class="stage" data-widget="filler">
        <p class="filler-kicker">${card.fillerKind === "rules" ? "Rules" : "Golf trivia"}</p>
        <p class="question">${escapeHtml(item.title || "")}</p>
        <div class="chips">
          ${(item.choices || []).map((choice) => {
            const mark = picked ? (choice === item.answer ? " correct" : choice === picked ? " wrong" : "") : "";
            return `<button class="chip${mark}" data-filler-choice="${escapeHtml(card.slotId)}" data-answer="${escapeHtml(choice)}" type="button">${escapeHtml(choice)}</button>`;
          }).join("")}
        </div>
        ${picked || revealed ? `<p class="reveal">${escapeHtml(item.explain || item.body || item.answer || "")}</p>` : ""}
      </div>`;
  }
  if (card.fillerKind === "podcast" || item.kind === "podcast") {
    return `
      <div class="stage" data-widget="filler">
        <p class="filler-kicker">Golf podcast</p>
        ${item.artwork ? `<img class="music-art" src="${escapeHtml(item.artwork)}" alt="" />` : ""}
        <p class="action-title">${escapeHtml(item.title || "")}</p>
        <p>${escapeHtml(item.show || item.body || "")}</p>
        ${item.url ? `<a class="open-spotify-btn" href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer">Open in Spotify</a>` : ""}
      </div>`;
  }
  const label = card.fillerKind === "rules" ? "Strange rules" : card.fillerKind === "legend" ? "LPGA history" : card.fillerKind === "architecture" ? "Course architecture" : card.fillerKind === "physics" ? "Equipment and physics" : "Tour pro habit";
  return `
    <div class="stage" data-widget="filler">
      <p class="filler-kicker">${escapeHtml(label)}</p>
      <p class="action-title">${escapeHtml(item.title || "")}</p>
      <p class="question">${escapeHtml(item.body || "")}</p>
    </div>`;
}

let renderingFeed = false;
let ignoreScrollUntil = 0;

function renderFeed() {
  renderingFeed = true;
  const cards = state.stream || [];
  renderChrome();
  feedEl.classList.toggle("locked", Boolean(state.locked));
  if (!cards.length) {
    feedEl.innerHTML = `<section class="empty"><h2>Today is clear</h2><p>Every outstanding goal is done.</p></section>`;
    renderingFeed = false;
    ignoreScrollUntil = Date.now() + 120;
    return;
  }
  const keepTop = feedEl.scrollTop;
  feedEl.innerHTML = cards.map((card) => {
    if (card.kind === "complete") {
      const done = card.payload || {};
      return `
        <article class="post todo-post day-complete" data-complete-day="1" style="--pillar:#2f9e44">
          <div class="todo-shell">
            <header class="post-head">
              <div class="todo-meta">
                <span class="type-pill">TODAY</span>
                <span class="todo-progress">${Number(done.done || 0)} of ${Number(done.total || 0)}</span>
              </div>
              <small>${escapeHtml(formatDay(done.date))}</small>
            </header>
            <div class="todo-body">
              <div class="todo-card day-complete-card">
                <div class="day-ring" aria-hidden="true">✓</div>
                <h2 class="prompt">You're done for the day</h2>
                <p class="todo-why">${Number(done.done || 0)} of ${Number(done.total || 0)} to-dos finished. ${Number(done.xpToday || 0)} XP today. Streak ${Number(done.streak || 0)} ${Number(done.streak || 0) === 1 ? "day" : "days"}. Level ${Number(done.level || 1)}, ${Number(done.combo || 1).toFixed(1)}× combo.</p>
                <p class="note">${Number(done.covered || 0)} of ${Number(done.elementTotal || 66)} elements covered today. ${escapeHtml(done.resetLabel || "Tomorrow's list arrives at midnight.")}</p>
                <div class="day-level" aria-hidden="true"><i style="width:${Math.round(((done.levelProgress || 0) / (done.levelXp || 120)) * 100)}%"></i></div>
                <ul class="day-list">
                  ${(done.items || []).map((item) => `<li><span>${escapeHtml(formatStamp(item.completedAt))}</span><strong>${escapeHtml(item.headline || item.goal)}</strong><button type="button" data-undo="${item.cardId}">Undo</button></li>`).join("")}
                </ul>
                <div class="day-complete-actions">
                  <button type="button" data-browse-facts>Browse golf facts</button>
                  <button type="button" data-view-history>View history</button>
                </div>
              </div>
            </div>
          </div>
        </article>`;
    }
    if (card.kind === "filler") {
      return `
        <article class="post todo-post" data-slot="${escapeHtml(card.slotId)}" data-filler="1" style="--pillar:#2f9e44">
          <div class="todo-shell">
            <header class="post-head">
              <div class="todo-meta">
                <span class="type-pill">DID YOU KNOW · GOLF</span>
              </div>
              <small>Golf filler</small>
            </header>
            <div class="todo-body">
              <div class="todo-card">
                ${fillerStage(card)}
                <p class="todo-why">${escapeHtml((card.fillerKind === "trivia" || card.fillerKind === "poll" || card.fillerKind === "rules") && !state.revealed[card.slotId] ? "Choose an answer." : (card.payload?.explain && card.payload.explain !== card.payload.body ? card.payload.explain : ""))}</p>
              </div>
            </div>
          </div>
        </article>`;
    }
    const area = card.element.pillar || card.payload?.pillar || "";
    const pillarClass = `pillar-${String(area).toLowerCase().replace(/[^a-z]+/g, "-")}`;
    const caption = captionFor(card);
    if (card.locked) {
      return `
        <article class="post todo-post lock-screen ${pillarClass}" data-card="${card.id}" data-slot="${escapeHtml(card.slotId)}" style="--pillar:${COLORS[area] || "#444"}">
          <div class="todo-shell">
            <header class="post-head">
              <div class="todo-meta">
                <span class="type-pill">${escapeHtml(card.payload?.label || card.element.title)}</span>
              </div>
              <small>${escapeHtml(area)}</small>
            </header>
            <div class="todo-body">
              <div class="todo-card">
                <p class="lock-kicker">You have to do this now.</p>
                <p class="prompt">${escapeHtml(cardHeadline(card))}</p>
                <p class="todo-why">${escapeHtml(card.payload?.why || "")}</p>
                <p class="note">${escapeHtml(card.payload?.how || "")}</p>
                <p class="note">Quick version: ${escapeHtml(card.payload?.quick || "")}</p>
                <button class="todo-done" data-complete="${card.id}" type="button">Done</button>
                <button class="lock-quick-btn" data-quick="${card.id}" type="button">Quick</button>
              </div>
            </div>
          </div>
        </article>`;
    }
    const banner = card.banner ? `<div class="skip-banner${card.skips >= 2 ? " strong" : ""}">${escapeHtml(card.banner)}</div>` : "";
    return `
      <article class="post todo-post ${pillarClass}" data-card="${card.id}" data-slot="${escapeHtml(card.slotId)}" style="--pillar:${COLORS[area] || "#444"}">
        <div class="todo-shell">
          <header class="post-head">
            <div class="todo-meta">
              <span class="type-pill" style="color:${area === "Self-belief" ? "#000" : "#fff"}">${escapeHtml(card.payload?.label || card.element.title)}</span>
              <span class="todo-progress">today ${Number(state.data?.feed?.doneToday || 0)} of ${Number(state.data?.feed?.total || 0)}</span>
            </div>
            <small>${escapeHtml(area)}</small>
          </header>
          ${banner}
          <div class="todo-body">
            <div class="todo-card">
              ${stageFor(card)}
              <p class="todo-why">${escapeHtml(caption)}</p>
              <button class="todo-done" data-complete="${card.id}" type="button">Done</button>
              <div class="todo-links">
                <button data-open="${card.id}" type="button">Plan</button>
                <button data-reflect="${card.id}" type="button">Reflect</button>
                ${card.payload?.url ? `<a href="${escapeHtml(card.payload.url)}" target="_blank" rel="noreferrer">Source</a>` : `<span>Source</span>`}
              </div>
            </div>
          </div>
        </div>
      </article>`;
  }).join("");
  feedEl.scrollTop = keepTop;
  syncChrome();
  if (state.locked) focusLock();
  renderingFeed = false;
  ignoreScrollUntil = Date.now() + 120;
}

function closeSheet() {
  sheet.classList.add("hidden");
  sheet.innerHTML = "";
}

function openSheet(card, mode) {
  sheet.classList.remove("hidden");
  const note = state.notes[card.id] || "";
  const payload = card.payload || {};
  sheet.innerHTML = `
    <div class="sheet-card" id="sheet-card">
      <div class="handle" id="sheet-handle"></div>
      <h2>${mode === "reflect" ? escapeHtml(card.element.title) : escapeHtml(payload.label || card.element.title)}</h2>
      <p class="meta">${escapeHtml((payload.elements || []).map((item) => `${item.title} · ${item.pillar}`).join(" · ") || `${card.element.title} · ${card.element.pillar}`)}</p>
      ${mode === "reflect" ? `<textarea data-note="${card.id}" placeholder="Write a line">${escapeHtml(note)}</textarea>` : `
        <p class="plan-what">${escapeHtml(cardHeadline(card))}</p>
        <p><strong>How</strong> ${escapeHtml(payload.how || "")}</p>
        <p><strong>Why</strong> ${escapeHtml(payload.why || "")}</p>
        ${creditFor(card) ? `<p class="meta">${escapeHtml(creditFor(card))}</p>` : ""}
        <button class="action" data-swap="${card.id}" type="button">Swap</button>
      `}
    </div>`;
  const cardEl = sheet.querySelector("#sheet-card");
  let startY = 0;
  const handle = sheet.querySelector("#sheet-handle");
  handle.addEventListener("pointerdown", (event) => { startY = event.clientY; });
  handle.addEventListener("pointerup", (event) => {
    if (event.clientY - startY > 40) closeSheet();
  });
  sheet.querySelectorAll("[data-swap]").forEach((btn) => {
    btn.onclick = async () => {
      state.data.feed = await api(`/api/cards/${btn.dataset.swap}/swap`, { method: "POST", body: {} });
      closeSheet();
      const keep = feedEl.scrollTop;
      state.stream = [];
      state.nextCursor = 0;
      await loadPage(true);
      renderFeed();
      feedEl.scrollTop = keep;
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

function historyValue(row) {
  const values = row.values || {};
  if (values.makes != null || values.attempts != null) return `${values.makes || 0}/${values.attempts || 0} makes`;
  if (values.sets != null) return `${values.sets} sets`;
  if (values.ounces != null) return `${values.ounces} oz`;
  if (values.choice) return `Selected: ${values.choice}`;
  if (values.text) return `"${values.text}"`;
  if (values.listenSeconds) return `${values.listenSeconds}s listened`;
  if (values.reps != null) return `${values.reps} reps`;
  return row.note || "";
}

function elementLine(card) {
  const elements = card.payload?.elements || [];
  if (elements.length > 1) return elements.map((item) => item.title).join(" · ");
  return card.element?.pillar || "";
}

function formatDay(value) {
  if (!value) return "";
  const date = new Date(`${value}T12:00:00-07:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/Phoenix", weekday: "long", month: "long", day: "numeric" }).format(date);
}

function formatStamp(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/Phoenix", hour: "numeric", minute: "2-digit" }).format(date);
}

function shiftDate(date, days) {
  const next = new Date(`${date}T12:00:00-07:00`);
  next.setDate(next.getDate() + days);
  return next.toISOString().slice(0, 10);
}

async function showHistory(date) {
  const day = date || state.data.feed.date;
  state.historyDate = day;
  state.data.history = await api(`/api/history?date=${encodeURIComponent(day)}`);
  const history = state.data.history;
  panel.classList.remove("hidden");
  panel.innerHTML = `
    <div class="panel-top">
      <button class="icon-btn" id="close-panel" type="button">←</button>
      <strong>History</strong>
      <span>${history.summary?.completed || 0}/${history.summary?.total || 66}</span>
    </div>
    <div class="history-switch">
      <button id="hist-prev" type="button">Previous</button>
      <strong>${escapeHtml(day)}</strong>
      <button id="hist-next" type="button">Next</button>
    </div>
    <p class="meta">First ${escapeHtml(formatStamp(history.summary?.first) || "—")} · Last ${escapeHtml(formatStamp(history.summary?.last) || "—")}</p>
    <p class="meta">Week ${escapeHtml(history.week?.start || "")}–${escapeHtml(history.week?.end || "")}: ${history.week?.completions || 0} actions, ${history.week?.skips || 0} skips, ${history.week?.activeDays || 0} days, level ${history.week?.level || 1}</p>
    <p class="meta">Coverage: ${history.week?.covered || 0}/${history.week?.elementTotal || 66} goals this week</p>
    <p class="meta">${(history.game?.quests || []).map((quest) => `${quest.title} ${quest.progress}/${quest.target}`).join(" · ")}</p>
    <div class="history-list">
      ${(history.recent || []).map((row) => `
        <div class="history-row">
          <strong>${escapeHtml(formatStamp(row.completedAt))} · ${escapeHtml(row.goal)}</strong>
          <p>${escapeHtml(row.pillar)}</p>
          <p>${escapeHtml(row.action || "")}</p>
          <p>${escapeHtml(historyValue(row))}</p>
        </div>
      `).join("") || `<p class="meta">No completions this day.</p>`}
    </div>`;
  panel.querySelector("#close-panel").onclick = () => panel.classList.add("hidden");
  panel.querySelector("#hist-prev").onclick = () => showHistory(shiftDate(day, -1));
  panel.querySelector("#hist-next").onclick = () => showHistory(shiftDate(day, 1));
}

function showWeekSetup() {
  const week = state.data.feed.week || {};
  panel.classList.remove("hidden");
  panel.innerHTML = `
    <div class="panel-top">
      <button class="icon-btn" id="close-panel" type="button">←</button>
      <strong>Your week</strong>
      <span></span>
    </div>
    <form id="week-form" class="week-form">
      <label>Wake <input name="wake" value="${escapeHtml(week.wake || "06:00")}" /></label>
      <label>Bedtime <input name="bedtime" value="${escapeHtml(week.bedtime || "22:00")}" /></label>
      <label>Gym days <input name="gymDays" value="${escapeHtml((week.gymDays || []).join(","))}" /></label>
      <label>Play days <input name="playDays" value="${escapeHtml((week.playDays || []).join(","))}" /></label>
      <label>Meal-prep day <input name="mealPrepDay" value="${escapeHtml(week.mealPrepDay || "sun")}" /></label>
      <label>Next tournament <input name="tournamentDate" value="${escapeHtml(week.tournamentDate || "")}" placeholder="YYYY-MM-DD" /></label>
      <label>To-dos per day <input name="dailyTodos" type="number" min="6" max="9" value="${escapeHtml(String(week.dailyTodos || 7))}" /></label>
      <label>Lock after this many passes <input name="skipThreshold" value="${escapeHtml(String(week.skipThreshold || 3))}" /></label>
      <button type="submit">Save week</button>
    </form>`;
  panel.querySelector("#close-panel").onclick = () => panel.classList.add("hidden");
  panel.querySelector("#week-form").onsubmit = async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target).entries());
    data.gymDays = String(data.gymDays || "").split(",").map((item) => item.trim()).filter(Boolean);
    data.playDays = String(data.playDays || "").split(",").map((item) => item.trim()).filter(Boolean);
    data.skipThreshold = Number(data.skipThreshold || 3);
    data.dailyTodos = Number(data.dailyTodos || 7);
    state.data.feed.week = await api("/api/week", { method: "POST", body: data });
    panel.classList.add("hidden");
  };
}

function showProfile(kind) {
  if (kind === "history") return showHistory(state.data.feed.date);
  const map = state.data.map;
  panel.classList.remove("hidden");
  const goals = map.pillars.flatMap((pillar) => pillar.goals.map((goal) => ({ ...goal, pillar: pillar.name })));
  const shown = goals;
  panel.innerHTML = `
    <div class="panel-top">
      <button class="icon-btn" id="close-panel" type="button">←</button>
      <strong>Map</strong>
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

function completionValues(card, cardId) {
  const widget = card?.payload?.widget || "";
  if (widget === "ounces") return { ounces: state.ounces[cardId] || 0 };
  if (widget === "sets") return { sets: state.reps[cardId] || 0 };
  if (widget === "score") return { makes: state.scores[cardId]?.makes || 0, attempts: state.scores[cardId]?.attempts || 0 };
  if (widget === "scenario" || widget === "quiz") return { choice: state.trivia[cardId] || "" };
  if (widget === "journal") return { text: state.notes[cardId] || "" };
  if (widget === "gratitude") return { text: (state.gratitude[cardId] || []).filter(Boolean).join(" · ") };
  if (widget === "reframe") return { text: state.reframe[cardId]?.cue || "" };
  if (widget === "listen") return { listenSeconds: state.listen[cardId]?.seconds || 0 };
  if (widget === "plate") return { text: Object.keys(state.plate[cardId] || {}).filter((part) => state.plate[cardId][part]).join(", ") };
  if (widget === "fact") return { text: card?.payload?.fact || "" };
  if (state.reps[cardId]) return { reps: state.reps[cardId] };
  return {};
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
    const card = state.stream.find((item) => item.id === cardId) || state.data.feed.cards.find((item) => item.id === cardId);
    state.data.feed = await api(`/api/cards/${cardId}/complete`, {
      method: "POST",
      body: {
        quick: Boolean(state.quickComplete),
        note: state.notes[cardId] || "",
        values: completionValues(card, cardId),
      },
    });
    state.data.history = await api("/api/history");
    state.data.map = await api("/api/map");
    state.locked = false;
    state.blocked = false;
    feedEl.classList.remove("locked");
    state.stream = [];
    state.nextCursor = 0;
    state.browseFacts = false;
    await loadPage(true);
    renderFeed();
    if (!state.dayComplete) showConfetti();
    if (navigator.vibrate) navigator.vibrate(12);
  } finally {
    state.completing = false;
    state.quickComplete = false;
  }
}

function showConfetti() {
  const layer = document.createElement("div");
  layer.className = "confetti";
  layer.innerHTML = Array.from({ length: 18 }, (_, i) => `<i style="left:${8 + i * 5}%;background:${i % 2 ? "#fff" : "#f0a202"};animation-delay:${i * 12}ms"></i>`).join("");
  document.body.appendChild(layer);
  setTimeout(() => layer.remove(), 800);
}

async function togglePlay(card) {
  try {
    if (state.playing) {
      state.data.spotify = await api("/api/spotify/pause", { method: "POST", body: {} });
      state.playing = false;
    } else {
      state.data.spotify = await api("/api/spotify/play", { method: "POST", body: { uri: card.payload?.uri || "" } });
      state.playing = true;
      state.listen[card.id] = state.listen[card.id] || { seconds: 0, started: Date.now() };
      state.listen[card.id].started = Date.now();
    }
  } catch (err) {
    state.data.spotify = { ...(state.data.spotify || {}), loggedIn: false, detail: err.message };
    state.playing = true;
    state.listen[card.id] = state.listen[card.id] || { seconds: 0, started: Date.now() };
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
    if (el) el.textContent = `${timer.left}s`;
    else dirty = true;
  }
  if (dirty) renderFeed();
  for (const [id, row] of Object.entries(state.listen)) {
    if (!row.started || !state.playing) continue;
    row.seconds = (row.seconds || 0) + 1;
  }
  for (const [id, row] of Object.entries(state.breathe)) {
    if (!row.running) continue;
    row.tick = (row.tick || 0) + 1;
    const phases = ["In", "Hold", "Out", "Hold"];
    row.phase = phases[Math.floor(row.tick / 4) % 4];
    row.scale = row.phase === "In" ? 1 : row.phase === "Out" ? 0.7 : row.scale;
    const el = feedEl.querySelector(`[data-card="${id}"] .pacer`);
    if (el) {
      el.textContent = row.phase;
      el.style.transform = `scale(${row.scale})`;
    }
  }
}

feedEl.addEventListener("click", async (event) => {
  const open = event.target.closest("[data-open]");
  const reflect = event.target.closest("[data-reflect]");
  const browseFacts = event.target.closest("[data-browse-facts]");
  if (browseFacts) {
    state.browseFacts = true;
    state.blocked = false;
    state.nextCursor = 0;
    await loadPage(true);
    let guard = 0;
    while (!state.stream.some((card) => card.kind === "filler") && guard < 8) {
      const before = state.stream.length;
      await loadPage(false);
      guard += 1;
      if (state.stream.length === before) break;
    }
    renderFeed();
    const filler = feedEl.querySelector("article[data-filler]");
    if (filler) feedEl.scrollTop = filler.offsetTop;
    return;
  }
  const historyBtn = event.target.closest("[data-view-history]");
  if (historyBtn) {
    showHistory();
    return;
  }
  const undo = event.target.closest("[data-undo]");
  if (undo) {
    await api(`/api/cards/${undo.dataset.undo}/undo`, { method: "POST", body: {} });
    state.browseFacts = false;
    state.data = await api("/api/bootstrap");
    state.stream = [];
    state.nextCursor = 0;
    await loadPage(true);
    renderFeed();
    return;
  }
  const done = event.target.closest("[data-complete]");
  const more = event.target.closest("[data-more]");
  const choice = event.target.closest("[data-choice]");
  const play = event.target.closest("[data-play]");
  const plate = event.target.closest("[data-plate]");
  const fact = event.target.closest("[data-fact]");
  if (plate) {
    const id = Number(plate.dataset.plate);
    state.plate[id] = state.plate[id] || {};
    state.plate[id][plate.dataset.part] = !state.plate[id][plate.dataset.part];
    renderFeed();
    return;
  }
  if (fact) {
    const id = Number(fact.dataset.fact);
    state.revealed[`fact:${id}`] = !state.revealed[`fact:${id}`];
    renderFeed();
    return;
  }
  const ounces = event.target.closest("[data-oz]");
  const rep = event.target.closest("[data-rep]");
  const score = event.target.closest("[data-score]");
  const breathe = event.target.closest("[data-breathe]");
  const viz = event.target.closest("[data-viz]");
  if (breathe) {
    const id = Number(breathe.dataset.breathe);
    const row = state.breathe[id] || { running: false, tick: 0, phase: "Ready", scale: 0.7 };
    row.running = !row.running;
    state.breathe[id] = row;
    renderFeed();
    return;
  }
  if (viz) {
    const id = Number(viz.dataset.viz);
    state.viz[id] = (state.viz[id] || 0) + 1;
    renderFeed();
    return;
  }
  if (rep) {
    const id = Number(rep.dataset.rep);
    state.reps[id] = Math.max(0, (state.reps[id] || 0) + Number(rep.dataset.add || 0));
    renderFeed();
    return;
  }
  if (score) {
    const id = Number(score.dataset.score);
    const current = state.scores[id] || { makes: 0, attempts: 0 };
    current.attempts += 1;
    if (score.dataset.make === "1") current.makes += 1;
    state.scores[id] = current;
    renderFeed();
    return;
  }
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
    const card = state.stream.find((item) => item.id === id) || state.data.feed.cards.find((item) => item.id === id);
    if (card) openSheet(card, reflect ? "reflect" : "actions");
    return;
  }
  const fillerChoice = event.target.closest("[data-filler-choice]");
  if (fillerChoice) {
    const slotId = fillerChoice.dataset.fillerChoice;
    state.trivia[slotId] = fillerChoice.dataset.answer;
    state.revealed[slotId] = true;
    api("/api/feed/filler", { method: "POST", body: { slotId } }).then((result) => {
      if (state.data?.feed) state.data.feed.game = result.game;
      renderChrome();
    }).catch(() => {});
    renderFeed();
    return;
  }
  const reveal = event.target.closest("[data-reveal]");
  if (reveal) {
    const slotId = reveal.dataset.reveal;
    state.revealed[slotId] = true;
    api("/api/feed/filler", { method: "POST", body: { slotId } }).then((result) => {
      if (state.data?.feed) state.data.feed.game = result.game;
      renderChrome();
    }).catch(() => {});
    renderFeed();
    return;
  }
  const quick = event.target.closest("[data-quick]");
  if (quick) {
    state.quickComplete = true;
    complete(Number(quick.dataset.quick));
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
});

async function notePass(index) {
  const card = state.stream[index];
  if (!card || card.kind === "filler" || card.locked) return;
  if (state.passed[card.slotId]) return;
  state.passed[card.slotId] = true;
  try {
    const result = await api("/api/feed/pass", { method: "POST", body: { slotId: card.slotId } });
    if (state.data?.feed) state.data.feed.game = result.game;
    renderChrome();
    const keep = feedEl.scrollTop;
    const height = feedEl.clientHeight || 1;
    const want = Math.max(0, Math.round(keep / height));
    state.stream = [];
    state.nextCursor = 0;
    state.locked = false;
    state.blocked = false;
    await loadPage(true);
    let guard = 0;
    while (state.stream.length <= want && !state.blocked && guard < 12) {
      const before = state.stream.length;
      await loadPage(false);
      guard += 1;
      if (state.stream.length === before) break;
    }
    await revealLock();
    renderFeed();
    feedEl.scrollTop = keep;
    if (result.locked || state.locked) focusLock();
  } catch {
    state.passed[card.slotId] = false;
  }
}

feedEl.addEventListener("scroll", () => {
  if (renderingFeed || Date.now() < ignoreScrollUntil) return;
  const height = feedEl.clientHeight || 1;
  const index = Math.round(feedEl.scrollTop / height);
  if (state.locked) {
    const lockAt = state.stream.findIndex((card) => card.locked);
    if (lockAt >= 0 && index > lockAt) feedEl.scrollTop = lockAt * height;
    return;
  }
  if (index !== state.activeIndex) {
    const previous = state.activeIndex;
    state.activeIndex = index;
    clearTimeout(state.passTimer);
    state.passTimer = setTimeout(() => notePass(previous), 450);
  }
  if (!state.blocked && feedEl.scrollTop + height * 2 >= feedEl.scrollHeight - 8) {
    loadPage(false).then(() => renderFeed()).catch(() => {});
  }
}, { passive: true });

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
  const gratitude = event.target.closest("[data-gratitude]");
  if (gratitude) {
    const id = Number(gratitude.dataset.gratitude);
    const lines = state.gratitude[id] || ["", "", ""];
    lines[Number(gratitude.dataset.line)] = gratitude.value;
    state.gratitude[id] = lines;
  }
  const reframe = event.target.closest("[data-reframe]");
  if (reframe) {
    const id = Number(reframe.dataset.reframe);
    const row = state.reframe[id] || { thought: "", cue: "" };
    row[reframe.dataset.field] = reframe.value;
    state.reframe[id] = row;
  }
});

feedEl.addEventListener("change", (event) => {
  const check = event.target.closest("[data-check]");
  if (!check) return;
  const id = Number(check.dataset.check);
  const row = state.checks[id] || {};
  row[check.dataset.item] = check.checked;
  state.checks[id] = row;
});

document.querySelector("#map-btn").onclick = () => showProfile("map");
document.querySelector("#history-btn").onclick = () => showProfile("history");
document.querySelector("#week-btn").onclick = () => showWeekSetup();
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
    state.stream = [];
    state.nextCursor = 0;
    await loadPage(true);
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
  state.stream = [];
  state.nextCursor = 0;
  await loadPage(true);
  renderFeed();
  loadSpotifyStatus();
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") reloadIfNewDay().catch(() => {});
});
setInterval(() => { reloadIfNewDay().catch(() => {}); }, 60000);
setInterval(tickTimers, 1000);

function syncChrome() {
  const bar = document.querySelector(".topbar");
  if (bar) document.documentElement.style.setProperty("--header-h", `${Math.ceil(bar.getBoundingClientRect().height)}px`);
  const height = Math.round(window.visualViewport?.height || window.innerHeight);
  document.documentElement.style.setProperty("--app-height", `${height}px`);
  if (window.scrollY) window.scrollTo(0, 0);
}

window.visualViewport?.addEventListener("resize", syncChrome);
window.visualViewport?.addEventListener("scroll", syncChrome);
window.addEventListener("resize", syncChrome);
document.addEventListener("focusin", (event) => {
  if (!event.target.matches("textarea, input")) return;
  syncChrome();
  event.target.scrollIntoView({ block: "center", inline: "nearest" });
});

applyTheme();
syncChrome();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
loadApp();
