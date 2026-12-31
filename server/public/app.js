const feedEl = document.querySelector("#feed");
const panel = document.querySelector("#panel");
const sheet = document.querySelector("#sheet");
const pull = document.querySelector("#pull");

const state = { data: null, selected: {}, chess: {}, pullStart: 0, refreshing: false };

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

function piece(ch) {
  return ({ K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙", k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" })[ch] || "";
}

function renderBoard(fen, cardId) {
  const rows = fen.split(" ")[0].split("/");
  let html = `<div class="board" data-board="${cardId}">`;
  rows.forEach((row, r) => {
    let file = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) {
        for (let i = 0; i < Number(ch); i += 1) {
          html += `<button class="sq ${(r + file) % 2 ? "dark" : "light"}" data-sq="${cardId}:${r}:${file}" type="button"></button>`;
          file += 1;
        }
      } else {
        html += `<button class="sq ${(r + file) % 2 ? "dark" : "light"}" data-sq="${cardId}:${r}:${file}" type="button">${piece(ch)}</button>`;
        file += 1;
      }
    }
  });
  return `${html}</div>`;
}

function cardBody(card) {
  const p = card.payload || {};
  if (card.kind === "music") {
    const link = p.url ? `<p class="meta"><a href="${escapeHtml(p.url)}" target="_blank" rel="noreferrer">Open in Spotify</a></p>` : "";
    const device = state.data?.spotify?.detail ? `<p class="meta">${escapeHtml(state.data.spotify.detail)}</p>` : "";
    return `${p.artwork ? `<img class="art" src="${escapeHtml(p.artwork)}" alt="" />` : ""}<p class="body">${escapeHtml(p.title)} · ${escapeHtml(p.artist)}</p><p class="meta">${escapeHtml(p.source || "Music")}</p>${link}${device}`;
  }
  if (card.kind === "image" || (card.kind === "science" && p.imageUrl)) {
    return `<p class="body">${escapeHtml(p.caption || p.title || "")}</p><p class="meta">${escapeHtml(p.credit || p.source || "")}${p.license ? ` · ${escapeHtml(p.license)}` : ""}</p>`;
  }
  if (card.kind === "science") {
    return `<p class="body">${escapeHtml(p.title || "")}</p><p class="meta">${escapeHtml((p.explanation || "").slice(0, 220))}</p>`;
  }
  if (card.kind === "trivia") {
    return `<p class="body">${escapeHtml(p.question)}</p><div class="choices">${(p.choices || []).map((choice) => `<button class="choice" data-choice="${card.id}" data-answer="${escapeHtml(choice)}" type="button">${escapeHtml(choice)}</button>`).join("")}</div>`;
  }
  if (card.kind === "chess") {
    const note = state.chess[card.id]?.note || `Lichess puzzle${p.rating ? ` · ${p.rating}` : ""}. Play the first move.`;
    return `<p class="meta">${escapeHtml(note)}</p>${renderBoard(p.fen || "8/8/8/8/8/8/8/8 w - - 0 1", card.id)}`;
  }
  if (card.kind === "challenge") return `<p class="body">${escapeHtml(p.prompt)}</p>`;
  return `<p class="body">${escapeHtml(p.prompt || p.explanation || "")}</p>`;
}

function renderFeed() {
  const feed = state.data.feed;
  document.querySelector("#kicker").textContent = feed.date;
  document.querySelector("#title").textContent = `${feed.remaining} left`;
  if (!feed.cards.length) {
    feedEl.innerHTML = `<section class="empty"><h2>Today’s feed is clear</h2><p class="meta">Completed cards stay in History. The map still holds every goal.</p></section>`;
    return;
  }
  feedEl.innerHTML = feed.cards.map((card) => {
    const image = card.payload?.imageUrl || card.payload?.artwork || "";
    return `
      <article class="card" data-card="${card.id}" style="${image ? `background-image:url('${escapeHtml(image)}')` : ""}">
        <div class="card-copy">
          <p class="pillar">${escapeHtml(card.element.pillar)}</p>
          <h2>${escapeHtml(card.element.title)}</h2>
          ${cardBody(card)}
          ${state.selected[card.id] ? `<p class="meta chosen">${escapeHtml(card.actions.find((action) => action.id === state.selected[card.id])?.title || "")}</p>` : `<p class="meta">Tap the card to choose an action.</p>`}
          <div class="row">
            <button class="btn" data-open="${card.id}" type="button">Actions</button>
            <button class="btn primary" data-complete="${card.id}" type="button">Complete</button>
          </div>
        </div>
      </article>
    `;
  }).join("");
}

function openActions(card) {
  sheet.classList.remove("hidden");
  sheet.innerHTML = `
    <div class="sheet-card">
      <p class="pillar">${escapeHtml(card.element.pillar)}</p>
      <h2>${escapeHtml(card.element.title)}</h2>
      <p class="meta">Choose what you want to accomplish.</p>
      <div class="actions">
        ${card.actions.map((action) => `<button class="action" data-action="${action.id}" type="button">${escapeHtml(action.title)}</button>`).join("")}
      </div>
      <div class="row"><button class="btn" data-close type="button">Close</button></div>
    </div>
  `;
  sheet.querySelector("[data-close]").onclick = closeSheet;
  sheet.querySelectorAll("[data-action]").forEach((btn) => {
    btn.onclick = () => {
      state.selected[card.id] = Number(btn.dataset.action);
      closeSheet();
      renderFeed();
    };
  });
}

function closeSheet() {
  sheet.classList.add("hidden");
  sheet.innerHTML = "";
}

function showMap() {
  const map = state.data.map;
  panel.classList.remove("hidden");
  panel.innerHTML = `
    <button class="btn" id="close-panel" type="button">Back to feed</button>
    <p class="kicker">Open Window</p>
    <h1>${escapeHtml(map.centralGoal)}</h1>
    <p class="meta">${map.touched || 0} of ${map.total || map.pillars.reduce((sum, pillar) => sum + pillar.goals.length, 0)} goals have a completion.</p>
    ${map.pillars.map((pillar) => `
      <h2>${escapeHtml(pillar.name)}</h2>
      ${pillar.goals.map((goal) => `
        <button class="goal" data-developed="${goal.id}" data-on="${goal.developed ? "1" : "0"}" type="button">
          <span>${escapeHtml(goal.title)}<br /><small>${goal.completions} ${goal.completions === 1 ? "completion" : "completions"}</small></span>
          <small>${goal.developed ? "Developed" : "Open"}</small>
        </button>
      `).join("")}
    `).join("")}
  `;
  panel.querySelector("#close-panel").onclick = () => panel.classList.add("hidden");
  panel.querySelectorAll("[data-developed]").forEach((btn) => {
    btn.onclick = async () => {
      state.data.map = await api(`/api/elements/${btn.dataset.developed}/developed`, { method: "POST", body: { developed: btn.dataset.on !== "1" } });
      state.data.feed = await api("/api/feed");
      showMap();
    };
  });
}

function showHistory() {
  const history = state.data.history;
  panel.classList.remove("hidden");
  panel.innerHTML = `
    <button class="btn" id="close-panel" type="button">Back to feed</button>
    <p class="kicker">History</p>
    <h1>Completion record</h1>
    <p class="meta">${state.data.feed.touched || 0} of ${state.data.feed.total} goals have a completion.</p>
    ${history.recent.map((row) => `
      <div class="history-row">
        <strong>${escapeHtml(row.goal)}</strong>
        <p class="meta">${escapeHtml(row.pillar)} · ${escapeHtml(row.date)}${row.action ? ` · ${escapeHtml(row.action)}` : ""}</p>
      </div>
    `).join("") || `<p class="meta">No completed activities yet.</p>`}
  `;
  panel.querySelector("#close-panel").onclick = () => panel.classList.add("hidden");
}

async function load() {
  state.data = await api("/api/bootstrap");
  renderFeed();
}

async function complete(cardId) {
  state.data.feed = await api(`/api/cards/${cardId}/complete`, { method: "POST", body: { actionId: state.selected[cardId] || null } });
  state.data.history = await api("/api/history");
  state.data.map = await api("/api/map");
  renderFeed();
}

function squareName(r, file) {
  return `${String.fromCharCode(97 + file)}${8 - r}`;
}

feedEl.addEventListener("click", (event) => {
  const open = event.target.closest("[data-open]");
  const done = event.target.closest("[data-complete]");
  const choice = event.target.closest("[data-choice]");
  const square = event.target.closest("[data-sq]");
  const link = event.target.closest("a");
  if (link) return;
  if (open) {
    const card = state.data.feed.cards.find((item) => item.id === Number(open.dataset.open));
    if (card) openActions(card);
    return;
  }
  if (done) {
    complete(Number(done.dataset.complete));
    return;
  }
  if (choice) {
    const card = state.data.feed.cards.find((item) => item.id === Number(choice.dataset.choice));
    const correct = choice.dataset.answer === card.payload.answer;
    choice.classList.add(correct ? "correct" : "wrong");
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
      square.classList.add("sel");
      return;
    }
    const move = `${current.from}${name}`;
    const expected = (card.payload.solution || [])[0] || "";
    state.chess[card.id] = {
      note: expected.startsWith(move) ? "That is the first move." : "Not the puzzle move. Try again.",
    };
    renderFeed();
    return;
  }
  const cardEl = event.target.closest("[data-card]");
  if (cardEl) {
    const card = state.data.feed.cards.find((item) => item.id === Number(cardEl.dataset.card));
    if (card) openActions(card);
  }
});

document.querySelector("#map-btn").onclick = showMap;
document.querySelector("#history-btn").onclick = showHistory;
sheet.onclick = (event) => { if (event.target === sheet) closeSheet(); };

feedEl.addEventListener("touchstart", (event) => {
  state.pullStart = feedEl.scrollTop <= 0 ? event.touches[0].clientY : 0;
}, { passive: true });
feedEl.addEventListener("touchmove", (event) => {
  if (!state.pullStart) return;
  const delta = event.touches[0].clientY - state.pullStart;
  pull.classList.toggle("show", delta > 50);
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
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") reloadIfNewDay().catch(() => {});
});
setInterval(() => { reloadIfNewDay().catch(() => {}); }, 60000);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
load().catch((err) => {
  feedEl.innerHTML = `<section class="empty"><h2>Can’t load Keep</h2><p class="meta">${escapeHtml(err.message)}</p></section>`;
});
