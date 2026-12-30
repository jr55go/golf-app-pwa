const TABS = [
  { id: "today", label: "Today", icon: "M7 4v2M17 4v2M5 8h14M6 6h12a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z" },
  { id: "practice", label: "Practice", icon: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3 2" },
  { id: "owed", label: "Owed", icon: "M12 4 3 19h18L12 4Zm0 6v4m0 3h.01" },
  { id: "fund", label: "Fund", icon: "M4 8h16v11H4V8Zm3-3h10v3H7V5Zm3 8h4" },
  { id: "history", label: "History", icon: "M5 19V10m7 9V5m7 14v-6" },
];

const CHECK_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5 9.5 17 19 7.5"/></svg>`;
const MORE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.2" fill="currentColor" stroke="none"/></svg>`;
const CLOSE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>`;

const state = {
  tab: "today",
  data: null,
  loading: true,
  error: "",
  offline: false,
  selectedAreaId: null,
  tick: null,
  undo: null,
};

const $ = (sel) => document.querySelector(sel);
const main = $("#main");
const sheet = $("#sheet");

function money(cents) {
  return (Number(cents || 0) / 100).toLocaleString(undefined, { style: "currency", currency: "USD" });
}

function friendlyDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function friendlyShortDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function weekdayLetter(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, { weekday: "short", timeZone: "UTC" }).slice(0, 2);
}

function friendlyTime(value) {
  if (!value) return "";
  const [h, m] = value.split(":").map(Number);
  const date = new Date();
  date.setHours(h, m, 0, 0);
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function formatClock(total) {
  const s = Math.max(0, Math.floor(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

function ledgerLabel(kind) {
  return { earn: "Earned", transfer: "Transferred", spend: "Spent", reverse: "Reversed" }[kind] || kind;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

function banner(text, kind = "") {
  const el = $("#banner");
  el.className = `banner ${kind} ${text ? "" : "hidden"}`.trim();
  el.textContent = text || "";
}

function toast(message, actionLabel, onAction) {
  const el = $("#toast");
  el.classList.remove("hidden");
  el.innerHTML = `<span>${escapeHtml(message)}</span>${actionLabel ? `<button type="button">${escapeHtml(actionLabel)}</button>` : ""}`;
  clearTimeout(state.undo);
  if (actionLabel) el.querySelector("button").onclick = () => { el.classList.add("hidden"); onAction?.(); };
  state.undo = setTimeout(() => el.classList.add("hidden"), 5000);
}

function applyTheme(theme) {
  const resolved = theme === "dark" || (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  document.documentElement.dataset.theme = resolved;
  document.querySelector('meta[name="theme-color"]').setAttribute("content", resolved === "dark" ? "#0b0f14" : "#f5f6f8");
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

async function refresh() {
  state.loading = !state.data;
  if (state.loading) render();
  try {
    state.data = await api("/api/bootstrap");
    state.offline = false;
    state.error = "";
    banner("");
    applyTheme(state.data.settings.theme || "system");
    if (!state.selectedAreaId) state.selectedAreaId = state.data.areas.find((a) => !a.archived)?.id || null;
  } catch (err) {
    state.offline = true;
    state.error = err.message;
    if (state.data) banner("You're offline. Showing the last loaded day.", "");
    else banner("");
  } finally {
    state.loading = false;
    render();
  }
}

async function mutate(path, body, method = "POST") {
  if (state.offline) {
    banner("You're offline. Reconnect to save that change.", "error");
    return null;
  }
  try {
    const result = await api(path, { method, body });
    await refresh();
    return result;
  } catch (err) {
    banner(err.message, "error");
    return null;
  }
}

function navButtons(target) {
  target.innerHTML = TABS.map((tab) => `
    <button class="${target.id === "tabbar" ? "tab" : "side-link"} ${state.tab === tab.id ? "active" : ""}" data-tab="${tab.id}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${tab.icon}"/></svg>
      <span>${tab.label}</span>
    </button>
  `).join("");
  target.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.onclick = () => setTab(btn.dataset.tab);
  });
}

function setTab(tab) {
  state.tab = tab;
  const current = TABS.find((t) => t.id === tab);
  $("#screen-title").textContent = current.label;
  $("#screen-kicker").textContent = state.data?.today ? friendlyDate(state.data.today.date) : "Keep";
  navButtons($("#tabbar"));
  navButtons($("#side-nav"));
  render();
}

function practiceItem() {
  return state.data?.today.items.find((i) => i.kind === "practice")
    || state.data?.items.find((i) => i.kind === "practice" && !i.archived);
}

function liveElapsed() {
  const timer = state.data?.today.timer;
  if (!timer) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(timer.startedAt).getTime()) / 1000));
}

function emptyState(title, detail) {
  return `<div class="empty"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(detail)}</p></div>`;
}

function render() {
  navButtons($("#tabbar"));
  navButtons($("#side-nav"));
  const onboarding = Boolean(state.data && !state.data.settings.onboardingComplete);
  document.body.classList.toggle("onboarding", onboarding);
  const headerAdd = $("#header-add");
  headerAdd.classList.toggle("hidden", onboarding || state.tab !== "today" || !state.data);
  if (state.loading && !state.data) {
    main.innerHTML = `<div class="skeleton-stack" aria-busy="true"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton short"></div></div>`;
    return;
  }
  if (!state.data) {
    main.innerHTML = `<div class="card error-state"><h2>Can't load Keep</h2><p class="muted">${escapeHtml(state.error || "Check the connection and try again.")}</p><button class="btn primary" id="retry" style="margin-top:16px">Try again</button></div>`;
    $("#retry").onclick = refresh;
    return;
  }
  if (onboarding) {
    renderOnboarding();
    return;
  }
  if (state.data.today?.date) $("#screen-kicker").textContent = friendlyDate(state.data.today.date);
  if (state.tab === "today") renderToday();
  if (state.tab === "practice") renderPractice();
  if (state.tab === "owed") renderOwed();
  if (state.tab === "fund") renderFund();
  if (state.tab === "history") renderHistory();
  startTicker();
}

function startTicker() {
  clearInterval(state.tick);
  if (!state.data?.today.timer) return;
  state.tick = setInterval(() => {
    const clock = document.querySelector("[data-clock]");
    if (clock) clock.textContent = formatClock(liveElapsed());
  }, 500);
}

function renderOnboarding() {
  $("#screen-title").textContent = "Set up Keep";
  $("#screen-kicker").textContent = "First run";
  const items = state.data.items.filter((i) => !i.archived);
  main.innerHTML = `
    <section class="card stack">
      <h2>Confirm your starting list</h2>
      <p class="muted">These examples are editable. Penalties and streaks start only after you confirm. Nothing is owed before that.</p>
      <div class="onboard-list">
        ${items.map((item) => `
          <button class="onboard-item" data-edit="${item.id}">
            <div>
              <h3>${escapeHtml(item.title)}</h3>
              <p class="muted">${item.kind === "practice" ? `${item.practiceTargetValue} ${item.practiceTargetUnit}` : "Daily check"} · ${money(item.rewardCents)}${item.penaltyText ? ` · miss: ${escapeHtml(item.penaltyText)}` : ""}</p>
            </div>
            <span class="muted">Edit</span>
          </button>
        `).join("") || emptyState("No items yet", "Add the habits you want to keep.")}
      </div>
      <button class="btn secondary" id="add-item">Add item</button>
      <button class="btn primary" id="finish-onboard">Start tracking</button>
    </section>
  `;
  $("#add-item").onclick = () => openItemSheet();
  $("#finish-onboard").onclick = async () => {
    const ok = await mutate("/api/onboarding/complete", {});
    if (ok) setTab("today");
  };
  main.querySelectorAll("[data-edit]").forEach((btn) => {
    btn.onclick = () => openItemSheet(state.data.items.find((i) => i.id === Number(btn.dataset.edit)));
  });
}

function renderToday() {
  const t = state.data.today;
  const earned = t.items.reduce((sum, item) => sum + (item.earn || 0), 0);
  const pct = t.totalCount ? Math.round((t.doneCount / t.totalCount) * 100) : 0;
  main.innerHTML = `
    <section class="card">
      <div class="spread">
        <div>
          <h2>${t.rest ? "Rest day" : "Today's list"}</h2>
          <p class="muted">${t.doneCount} of ${t.totalCount} done</p>
        </div>
        <button class="btn secondary" id="rest-btn">${t.rest ? "End rest day" : "Rest day"}</button>
      </div>
      <div class="progress" style="margin-top:14px"><span style="width:${pct}%"></span></div>
      <div class="summary-stats">
        <div><span>Progress</span><strong>${t.doneCount}/${t.totalCount}</strong></div>
        <div><span>Earned today</span><strong>${money(earned)}</strong></div>
        <div><span>Owed</span><strong>${t.owedCount}</strong></div>
      </div>
    </section>
    <section class="card">
      ${t.items.map(itemRow).join("") || emptyState("Nothing scheduled today", "Add an item, or enjoy the open day.")}
    </section>
    <button class="btn primary add-item-bar" id="add-item" style="width:100%">Add item</button>
  `;
  $("#rest-btn").onclick = () => mutate("/api/days/rest", { rest: !t.rest });
  $("#add-item").onclick = () => openItemSheet();
  $("#header-add").onclick = () => openItemSheet();
  main.querySelectorAll("[data-toggle]").forEach((btn) => {
    btn.onclick = async (event) => {
      event.stopPropagation();
      const id = Number(btn.dataset.toggle);
      const item = t.items.find((i) => i.id === id);
      if (item.kind === "practice") return setTab("practice");
      if (item.done) {
        const ok = await mutate(`/api/today/${id}/uncomplete`, {});
        if (ok) toast(`${item.title} reopened`, "Undo", () => mutate(`/api/today/${id}/complete`, {}));
      } else {
        const ok = await mutate(`/api/today/${id}/complete`, {});
        if (ok) toast(`${item.title} checked off`, "Undo", () => mutate(`/api/today/${id}/uncomplete`, {}));
      }
    };
  });
  main.querySelectorAll("[data-open]").forEach((btn) => {
    btn.onclick = () => openItemSheet(state.data.items.find((i) => i.id === Number(btn.dataset.open)));
  });
  main.querySelectorAll("[data-more]").forEach((btn) => {
    btn.onclick = (event) => {
      event.stopPropagation();
      openItemMenu(state.data.items.find((i) => i.id === Number(btn.dataset.more)));
    };
  });
}

function itemRow(item) {
  const meta = [];
  if (item.timeOfDay) meta.push(friendlyTime(item.timeOfDay));
  if (item.deadline) meta.push(`Due ${friendlyTime(item.deadline)}`);
  if (item.kind === "practice" && item.practiceProgress) {
    const current = item.practiceProgress.kind === "count" ? item.practiceCount : item.practiceMinutes;
    meta.push(`${current}/${item.practiceProgress.target} ${item.practiceProgress.unit}`);
  }
  meta.push(money(item.rewardCents));
  return `
    <div class="item ${item.done ? "done" : ""}">
      <button class="check ${item.done ? "done" : ""}" data-toggle="${item.id}" aria-label="${item.done ? "Undo" : "Complete"} ${escapeHtml(item.title)}">${item.done ? CHECK_ICON : ""}</button>
      <button class="item-main" data-open="${item.id}">
        <h3>${escapeHtml(item.title)}</h3>
        <p class="muted ${item.overdue ? "danger-text" : ""}">${meta.join(" · ")}${item.overdue ? " · Past due" : ""}</p>
      </button>
      <button class="overflow" data-more="${item.id}" aria-label="More actions for ${escapeHtml(item.title)}">${MORE_ICON}</button>
    </div>
  `;
}

function renderPractice() {
  const item = practiceItem();
  if (!item) {
    main.innerHTML = `<div class="card">${emptyState("No practice item", "Add a practice habit to start a session.")}</div>`;
    return;
  }
  const todayItem = state.data.today.items.find((i) => i.id === item.id) || item;
  const timer = state.data.today.timer;
  const running = timer && timer.itemId === item.id;
  const progress = todayItem.practiceProgress || { target: item.practiceTargetValue, unit: item.practiceTargetUnit, kind: item.practiceTargetKind };
  const current = progress.kind === "count" ? todayItem.practiceCount || 0 : todayItem.practiceMinutes || 0;
  const pct = Math.min(100, Math.round((current / Math.max(1, progress.target)) * 100));
  const areas = state.data.areas.filter((a) => !a.archived);
  main.innerHTML = `
    <section class="card timer">
      <p class="muted">${escapeHtml(item.title)} · ${current} / ${progress.target} ${escapeHtml(progress.unit)}</p>
      <div class="clock" data-clock>${formatClock(running ? liveElapsed() : 0)}</div>
      <div class="progress"><span style="width:${pct}%"></span></div>
      <div class="areas" style="margin-top:16px; justify-content:center">
        ${areas.map((a) => `<button class="chip ${Number(state.selectedAreaId) === a.id ? "active" : ""}" data-area="${a.id}">${escapeHtml(a.name)}</button>`).join("")}
      </div>
      <div class="actions" style="margin-top:16px">
        ${running ? `<button class="btn primary" id="stop-timer">Stop</button>` : `<button class="btn primary" id="start-timer">Start</button>`}
        <button class="btn secondary" id="log-manual">Log session</button>
      </div>
      ${timer?.areaName ? `<p class="muted" style="margin-top:12px">Working on ${escapeHtml(timer.areaName)}</p>` : ""}
    </section>
    <section class="card">
      <div class="spread"><h2>Drills</h2><button class="btn ghost" id="edit-practice">Edit practice</button></div>
      ${(todayItem.drills || []).map(drillRow).join("") || emptyState("No drills yet", "Add drills from Edit practice.")}
    </section>
    <section class="card stack">
      <h2>Session note</h2>
      <textarea id="practice-note" placeholder="What felt solid, and what to revisit">${escapeHtml(todayItem.note || "")}</textarea>
      <button class="btn secondary" id="save-note">Save note</button>
    </section>
  `;
  main.querySelectorAll("[data-area]").forEach((btn) => {
    btn.onclick = () => { state.selectedAreaId = Number(btn.dataset.area); renderPractice(); };
  });
  $("#start-timer")?.addEventListener("click", () => mutate(`/api/practice/${item.id}/start`, { areaId: state.selectedAreaId }));
  $("#stop-timer")?.addEventListener("click", () => openStopSheet());
  $("#log-manual").onclick = () => openLogSheet(item);
  $("#edit-practice").onclick = () => openItemSheet(item);
  $("#save-note").onclick = () => mutate(`/api/practice/${item.id}/note`, { note: $("#practice-note").value });
  main.querySelectorAll("[data-drill]").forEach((btn) => {
    btn.onclick = () => mutate(`/api/drills/${btn.dataset.drill}/toggle`, { checked: btn.dataset.checked !== "1" });
  });
  main.querySelectorAll("[data-score]").forEach((btn) => {
    btn.onclick = () => openScoreSheet(Number(btn.dataset.score));
  });
}

function drillRow(drill) {
  const last = drill.scores?.[drill.scores.length - 1];
  return `
    <div class="drill">
      <div class="spread">
        <div>
          <h3>${escapeHtml(drill.title)}</h3>
          <p class="muted">${escapeHtml(drill.areaName || "Any area")}${last ? ` · ${last.makes}/${last.attempts}` : ""}</p>
        </div>
        <button class="check ${drill.checked ? "done" : ""}" data-drill="${drill.id}" data-checked="${drill.checked ? "1" : "0"}" aria-label="${drill.checked ? "Uncheck" : "Check"} ${escapeHtml(drill.title)}">${drill.checked ? CHECK_ICON : ""}</button>
      </div>
      ${drill.scoreEnabled ? `<button class="btn secondary" data-score="${drill.id}" style="margin-top:8px">Add score</button>` : ""}
    </div>
  `;
}

function renderOwed() {
  const owed = state.data.penalties.owed;
  main.innerHTML = `
    <section class="card">
      <h2>Penalties still owed</h2>
      <p class="muted">Missed items create a moderate penalty when the day closes. Daily cap: ${state.data.settings.dailyPenaltyCap}.</p>
    </section>
    <section class="card">
      ${owed.map((p) => `
        <div class="item owed-row">
          <div>
            <h3>${escapeHtml(p.text)}</h3>
            <p class="muted">${escapeHtml(p.itemTitle)} · ${friendlyShortDate(p.date)}</p>
          </div>
          <button class="btn secondary" data-done="${p.id}">Done</button>
        </div>
      `).join("") || emptyState("Nothing owed", "Missed items show up here after a day closes.")}
    </section>
  `;
  main.querySelectorAll("[data-done]").forEach((btn) => {
    btn.onclick = () => mutate(`/api/penalties/${btn.dataset.done}/resolve`, { status: "done" });
  });
}

function renderFund() {
  const f = state.data.fund;
  const goal = f.savingsGoalCents;
  const pct = goal ? Math.min(100, Math.round((f.balanceCents / goal) * 100)) : 0;
  main.innerHTML = `
    <section class="card">
      <p class="muted">Earned, not yet transferred</p>
      <div class="money">${money(f.pendingCents)}</div>
      <button class="btn primary" id="transfer" style="width:100%; margin-top:14px" ${f.pendingCents > 0 ? "" : "disabled"}>Mark transferred</button>
    </section>
    <section class="card">
      <p class="muted">Reward fund</p>
      <div class="money">${money(f.balanceCents)}</div>
      ${goal ? `<div class="progress" style="margin:12px 0"><span style="width:${pct}%"></span></div><p class="muted">Goal ${money(goal)}</p>` : `<p class="muted" style="margin-top:8px">No savings goal set.</p>`}
      ${f.weeklyEarningCapCents != null ? `<p class="muted">This week ${money(f.weekEarnedCents)} of ${money(f.weeklyEarningCapCents)}</p>` : ""}
      <button class="btn secondary" id="spend" style="width:100%; margin-top:14px" ${f.balanceCents > 0 ? "" : "disabled"}>Record spend</button>
    </section>
    <section class="card">
      <h2>Ledger</h2>
      ${f.entries.map((e) => `
        <div class="ledger-row ${e.reversed ? "reversed" : ""}">
          <div>
            <h3>${escapeHtml(ledgerLabel(e.kind))}${e.reversed ? " · reversed" : ""}</h3>
            <p class="muted">${escapeHtml(e.note || friendlyShortDate(e.date || state.data.today.date))}${e.note && e.date ? ` · ${friendlyShortDate(e.date)}` : ""}</p>
          </div>
          <span>${money(e.amountCents)}</span>
        </div>
      `).join("") || emptyState("No ledger entries yet", "Checked-off items will earn into this fund.")}
    </section>
  `;
  $("#transfer").onclick = () => mutate("/api/fund/transfer", {});
  $("#spend").onclick = openSpendSheet;
}

function chartRows(rows, valueKey, max) {
  return rows.map((row) => `
    <div class="chart-row">
      <span>${escapeHtml(row.label)}</span>
      <div class="chart-track"><i style="width:${Math.round((row[valueKey] / max) * 100)}%"></i></div>
      <span>${row[valueKey]}</span>
    </div>
  `).join("");
}

function renderHistory() {
  const h = state.data.history;
  const week = h.practiceDays.slice(-7);
  const maxMin = Math.max(1, ...week.map((d) => d.minutes));
  const maxArea = Math.max(1, ...h.areaSplit.map((a) => a.minutes));
  main.innerHTML = `
    <section class="metrics">
      <div class="metric"><span>Day streak</span><strong>${h.currentStreak}</strong></div>
      <div class="metric"><span>Practice streak</span><strong>${h.practiceStreak}</strong></div>
      <div class="metric"><span>Minutes</span><strong>${h.totalPracticeMinutes}</strong></div>
    </section>
    <section class="card">
      <h2>Recent days</h2>
      <div class="days" style="margin-top:12px">
        ${["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => `<div class="day-label">${d}</div>`).join("")}
        ${padRecentDays(h.recent).map((d) => {
          if (!d) return `<div></div>`;
          const before = state.data.settings.startedOn && d.date < state.data.settings.startedOn;
          const kind = before ? "before" : d.kind === "rest" ? "rest" : d.complete ? "complete" : d.done ? "partial" : "";
          return `<div class="day ${kind}" title="${friendlyDate(d.date)}">${Number(d.date.slice(8))}</div>`;
        }).join("")}
      </div>
    </section>
    <section class="card">
      <h2>Practice minutes</h2>
      <p class="muted">Last 7 days · ${h.totalPracticeMinutes} minutes in 30 days</p>
      <div class="bars">
        ${week.map((d) => `
          <div class="bar">
            <div class="bar-track"><i style="height:${Math.round((d.minutes / maxMin) * 100)}%"></i></div>
            <span>${weekdayLetter(d.date)}</span>
            <span>${d.minutes}</span>
          </div>
        `).join("")}
      </div>
    </section>
    <section class="card">
      <h2>Time by area</h2>
      <div class="chart" style="margin-top:12px">
        ${h.areaSplit.length ? chartRows(h.areaSplit.map((a) => ({ label: a.name, minutes: a.minutes })), "minutes", maxArea) : emptyState("No area split yet", "Tag a session to see where the time went.")}
      </div>
    </section>
    <section class="card">
      <h2>Drill scores</h2>
      ${h.drillProgress.map((d) => `
        <div class="drill">
          <h3>${escapeHtml(d.title)}</h3>
          <p class="muted">${escapeHtml(d.areaName || "")}${d.points.length ? ` · ${d.points.map((p) => `${p.makes}/${p.attempts}`).join(" · ")}` : " · No scores yet"}</p>
        </div>
      `).join("") || emptyState("No drill scores yet", "Add a score from Practice after a drill.")}
    </section>
  `;
}

function padRecentDays(days) {
  if (!days.length) return [];
  const [y, m, d] = days[0].date.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return [...Array(weekday).fill(null), ...days];
}

function openSheet(html) {
  sheet.innerHTML = `<div class="sheet-card">${html}</div>`;
  sheet.classList.remove("hidden");
  sheet.onclick = (e) => { if (e.target === sheet) closeSheet(); };
  sheet.querySelector("[data-close]")?.addEventListener("click", closeSheet);
  const focusable = sheet.querySelector("input, select, textarea, button.btn.primary, button.menu-item");
  focusable?.focus();
}

function closeSheet() {
  sheet.classList.add("hidden");
  sheet.innerHTML = "";
}

function sheetHead(title) {
  return `<div class="sheet-head"><h2 id="sheet-title">${escapeHtml(title)}</h2><button class="icon-btn" data-close aria-label="Close">${CLOSE_ICON}</button></div>`;
}

function openItemMenu(item) {
  openSheet(`
    ${sheetHead(item.title)}
    <div class="menu-list">
      <button class="menu-item" id="menu-edit">Edit</button>
      <button class="menu-item danger" id="menu-archive">${item.archived ? "Restore" : "Archive"}</button>
    </div>
  `);
  $("#menu-edit").onclick = () => openItemSheet(item);
  $("#menu-archive").onclick = async () => {
    closeSheet();
    await mutate(`/api/items/${item.id}/archive`, { archived: !item.archived });
  };
}

function openStopSheet() {
  openSheet(`
    ${sheetHead("Stop practice")}
    <p class="muted">Add a count if this block was putts, balls, or another tally.</p>
    <div class="stack" style="margin-top:14px">
      <label>Count <input id="stop-count" type="number" min="0" placeholder="Optional" /></label>
      <button class="btn primary" id="confirm-stop">Save session</button>
    </div>
  `);
  $("#confirm-stop").onclick = async () => {
    const count = $("#stop-count").value;
    closeSheet();
    await mutate("/api/practice/stop", count === "" ? {} : { count: Number(count) });
  };
}

function openLogSheet(item) {
  openSheet(`
    ${sheetHead("Log practice")}
    <div class="stack">
      <label>Area
        <select id="log-area">${state.data.areas.filter((a) => !a.archived).map((a) => `<option value="${a.id}" ${a.id === state.selectedAreaId ? "selected" : ""}>${escapeHtml(a.name)}</option>`).join("")}</select>
      </label>
      <label>Minutes <input id="log-min" type="number" min="0" value="15" /></label>
      <label>Count (${escapeHtml(item.practiceTargetUnit || "balls")}) <input id="log-count" type="number" min="0" placeholder="Optional" /></label>
      <label>Note <input id="log-note" /></label>
      <button class="btn primary" id="confirm-log">Save</button>
    </div>
  `);
  $("#confirm-log").onclick = async () => {
    const body = {
      areaId: Number($("#log-area").value),
      minutes: Number($("#log-min").value || 0),
      count: $("#log-count").value === "" ? 0 : Number($("#log-count").value),
      note: $("#log-note").value,
    };
    closeSheet();
    await mutate(`/api/practice/${item.id}/log`, body);
  };
}

function openScoreSheet(drillId) {
  openSheet(`
    ${sheetHead("Drill score")}
    <div class="stack">
      <label>Makes <input id="makes" type="number" min="0" value="7" /></label>
      <label>Attempts <input id="attempts" type="number" min="1" value="10" /></label>
      <button class="btn primary" id="confirm-score">Save score</button>
    </div>
  `);
  $("#confirm-score").onclick = async () => {
    const body = { makes: Number($("#makes").value), attempts: Number($("#attempts").value) };
    closeSheet();
    await mutate(`/api/drills/${drillId}/score`, body);
  };
}

function openSpendSheet() {
  openSheet(`
    ${sheetHead("Spend from fund")}
    <div class="stack">
      <label>Amount <input id="spend-amt" type="number" min="0.01" step="0.01" /></label>
      <label>Note <input id="spend-note" placeholder="Range balls, glove..." /></label>
      <button class="btn primary" id="confirm-spend">Record</button>
    </div>
  `);
  $("#confirm-spend").onclick = async () => {
    const body = { amountCents: Math.round(Number($("#spend-amt").value) * 100), note: $("#spend-note").value };
    closeSheet();
    await mutate("/api/fund/spend", body);
  };
}

function openItemSheet(item) {
  const editing = Boolean(item);
  const weekdays = item?.weekdays || [0, 1, 2, 3, 4, 5, 6];
  const drills = item?.drills || [];
  openSheet(`
    ${sheetHead(editing ? "Edit item" : "Add item")}
    <div class="stack">
      <label>Title <input id="f-title" value="${escapeHtml(item?.title || "")}" /></label>
      <label>Kind
        <select id="f-kind">
          <option value="check" ${item?.kind !== "practice" ? "selected" : ""}>Daily check</option>
          <option value="practice" ${item?.kind === "practice" ? "selected" : ""}>Practice</option>
        </select>
      </label>
      <div>
        <p class="muted">Weekdays</p>
        <div class="weekdays" id="f-days">
          ${["S", "M", "T", "W", "T", "F", "S"].map((d, i) => `<button type="button" data-day="${i}" class="${weekdays.includes(i) ? "on" : ""}">${d}</button>`).join("")}
        </div>
      </div>
      <label>Time of day <input id="f-time" type="time" value="${item?.timeOfDay || ""}" /></label>
      <label>Deadline <input id="f-dead" type="time" value="${item?.deadline || ""}" /></label>
      <label>Reward ($) <input id="f-reward" type="number" min="0" step="0.01" value="${((item?.rewardCents ?? 50) / 100).toFixed(2)}" /></label>
      <label>Penalty if missed <input id="f-pen" value="${escapeHtml(item?.penaltyText || "")}" placeholder="Run 1 mile" /></label>
      <div id="practice-fields" class="stack ${item?.kind === "practice" ? "" : "hidden"}">
        <label>Target type
          <select id="f-tkind">
            <option value="minutes" ${item?.practiceTargetKind !== "count" ? "selected" : ""}>Minutes</option>
            <option value="count" ${item?.practiceTargetKind === "count" ? "selected" : ""}>Count</option>
          </select>
        </label>
        <label>Target <input id="f-tval" type="number" min="1" value="${item?.practiceTargetValue || 45}" /></label>
        <label>Unit <input id="f-tunit" value="${escapeHtml(item?.practiceTargetUnit || "minutes")}" /></label>
        <label>Drills, one per line. Add |score and an area name if needed.
          <textarea id="f-drills">${drills.map((d) => `${d.title}${d.scoreEnabled ? " |score" : ""}${d.areaName ? ` |${d.areaName}` : ""}`).join("\n")}</textarea>
        </label>
      </div>
      <button class="btn primary" id="save-item">Save</button>
      ${editing ? `<button class="btn danger" id="archive-item">${item.archived ? "Restore" : "Archive"}</button>` : ""}
    </div>
  `);
  $("#f-kind").onchange = () => $("#practice-fields").classList.toggle("hidden", $("#f-kind").value !== "practice");
  $("#f-days").onclick = (e) => { if (e.target.dataset.day) e.target.classList.toggle("on"); };
  $("#save-item").onclick = async () => {
    const body = collectItemForm();
    closeSheet();
    await mutate(editing ? `/api/items/${item.id}` : "/api/items", body, editing ? "PATCH" : "POST");
  };
  $("#archive-item")?.addEventListener("click", async () => {
    closeSheet();
    await mutate(`/api/items/${item.id}/archive`, { archived: !item.archived });
  });
}

function collectItemForm() {
  const kind = $("#f-kind").value;
  const weekdays = [...document.querySelectorAll("#f-days button.on")].map((b) => Number(b.dataset.day));
  const areas = state.data.areas;
  const drills = $("#f-drills")?.value.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
    const parts = line.split("|").map((p) => p.trim());
    const area = areas.find((a) => parts.includes(a.name));
    return { title: parts[0], scoreEnabled: parts.includes("score"), areaId: area?.id || null };
  });
  return {
    title: $("#f-title").value,
    kind,
    weekdays,
    timeOfDay: $("#f-time").value || null,
    deadline: $("#f-dead").value || null,
    rewardCents: Math.round(Number($("#f-reward").value || 0) * 100),
    penaltyText: $("#f-pen").value,
    practiceTargetKind: $("#f-tkind")?.value,
    practiceTargetValue: Number($("#f-tval")?.value || 45),
    practiceTargetUnit: $("#f-tunit")?.value,
    drills,
  };
}

function openSettings() {
  const s = state.data.settings;
  openSheet(`
    ${sheetHead("Settings")}
    <div class="stack">
      <label>Theme
        <select id="s-theme">
          <option value="system" ${s.theme === "system" ? "selected" : ""}>System</option>
          <option value="light" ${s.theme === "light" ? "selected" : ""}>Light</option>
          <option value="dark" ${s.theme === "dark" ? "selected" : ""}>Dark</option>
        </select>
      </label>
      <label>Timezone <input id="s-tz" value="${escapeHtml(s.timezone)}" /></label>
      <label>Daily penalty cap <input id="s-cap" type="number" min="0" max="10" value="${s.dailyPenaltyCap}" /></label>
      <label>Weekly earning cap ($) <input id="s-week" type="number" min="0" step="0.01" value="${s.weeklyEarningCapCents == null ? "" : (s.weeklyEarningCapCents / 100).toFixed(2)}" placeholder="Optional" /></label>
      <label>Savings goal ($) <input id="s-goal" type="number" min="0" step="0.01" value="${s.savingsGoalCents == null ? "" : (s.savingsGoalCents / 100).toFixed(2)}" placeholder="Optional" /></label>
      <button class="btn primary" id="save-settings">Save settings</button>
      <h3>Items</h3>
      <div class="settings-list">
        ${state.data.items.map((i) => `<button class="btn secondary" data-edit-item="${i.id}">${escapeHtml(i.title)}${i.archived ? " · archived" : ""}</button>`).join("")}
      </div>
      <h3>Practice areas</h3>
      ${state.data.areas.map((a) => `<div class="settings-row"><span>${escapeHtml(a.name)}${a.archived ? " · archived" : ""}</span><button class="btn secondary" data-area-arch="${a.id}">${a.archived ? "Restore" : "Archive"}</button></div>`).join("")}
      <label>Add area <input id="new-area" placeholder="Bunker play" /></label>
      <button class="btn secondary" id="add-area">Add area</button>
    </div>
  `);
  $("#save-settings").onclick = async () => {
    const week = $("#s-week").value;
    const goal = $("#s-goal").value;
    const body = {
      theme: $("#s-theme").value,
      timezone: $("#s-tz").value,
      dailyPenaltyCap: Number($("#s-cap").value),
      weeklyEarningCapCents: week === "" ? null : Math.round(Number(week) * 100),
      savingsGoalCents: goal === "" ? null : Math.round(Number(goal) * 100),
    };
    closeSheet();
    await mutate("/api/settings", body, "PATCH");
  };
  sheet.querySelectorAll("[data-edit-item]").forEach((btn) => {
    btn.onclick = () => openItemSheet(state.data.items.find((i) => i.id === Number(btn.dataset.editItem)));
  });
  sheet.querySelectorAll("[data-area-arch]").forEach((btn) => {
    btn.onclick = async () => {
      const area = state.data.areas.find((a) => a.id === Number(btn.dataset.areaArch));
      await mutate(`/api/areas/${area.id}`, { archived: !area.archived }, "PATCH");
      openSettings();
    };
  });
  $("#add-area").onclick = async () => {
    await mutate("/api/areas", { name: $("#new-area").value });
    openSettings();
  };
}

$("#settings-btn").onclick = () => state.data && openSettings();
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !sheet.classList.contains("hidden")) closeSheet();
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if ((state.data?.settings.theme || "system") === "system") applyTheme("system");
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
window.addEventListener("online", refresh);
window.addEventListener("offline", () => {
  state.offline = true;
  banner("You're offline. Showing the last loaded day.");
});

applyTheme("system");
setTab("today");
refresh();
