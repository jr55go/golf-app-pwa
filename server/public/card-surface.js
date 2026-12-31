function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

function ring(value, target, label) {
  const pct = Math.max(0, Math.min(1, (Number(value) || 0) / Math.max(1, Number(target) || 1)));
  const circ = 2 * Math.PI * 42;
  return `<div class="widget-ring" data-widget="ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="8"/><circle cx="50" cy="50" r="42" fill="none" stroke="#fff" stroke-width="8" stroke-dasharray="${circ}" stroke-dashoffset="${circ * (1 - pct)}" transform="rotate(-90 50 50)"/></svg><strong>${escapeHtml(label)}</strong></div>`;
}

export function stageMarkup(card, view = {}) {
  const payload = card.payload || {};
  const headline = payload.headline || payload.what || card.element?.title || "";
  const id = card.id;
  const widget = payload.widget || "";
  if (payload.mode === "listen" || widget === "listen") {
    return `<div class="stage music-stage" data-widget="listen">
      ${payload.artwork ? `<img class="music-art" src="${escapeHtml(payload.artwork)}" alt="" />` : `<div class="music-art" data-widget="art"></div>`}
      <div class="music-meta"><h2>${escapeHtml(headline)}</h2><p>${escapeHtml(payload.show || payload.artist || "")}</p><p>${escapeHtml([payload.spotifyType === "episode" ? "Podcast" : payload.spotifyType === "audiobook" || payload.spotifyType === "chapter" ? "Audiobook chapter" : payload.spotifyType ? "Song" : "", payload.duration || ""].filter(Boolean).join(" · "))}</p><p>${escapeHtml(payload.listenWhy || "")}</p></div>
      <button class="play" data-play="${id}" type="button" aria-label="Play">▶</button>
      ${payload.url ? `<a class="open-spotify-btn" href="${escapeHtml(payload.url)}" target="_blank" rel="noreferrer">Open in Spotify</a>` : `<p class="note">Open the episode in Spotify.</p>`}
    </div>`;
  }
  if (widget === "plate") {
    const marked = view.plate?.[id] || {};
    return `<div class="stage" data-widget="plate">
      <p class="prompt">${escapeHtml(headline)}</p>
      <div class="plate-grid">${(payload.plate || ["Protein", "Carbohydrate", "Produce", "Fat"]).map((part) => `<button class="chip${marked[part] ? " correct" : ""}" data-plate="${id}" data-part="${escapeHtml(part)}" type="button">${escapeHtml(part)}</button>`).join("")}</div>
    </div>`;
  }
  if (widget === "recipe" || widget === "checklist" || widget === "grocery") {
    const checked = view.checks?.[id] || {};
    return `<div class="stage" data-widget="${escapeHtml(widget)}">
      <p class="prompt">${escapeHtml(headline)}</p>
      ${payload.scenario ? `<p class="todo-scenario">${escapeHtml(payload.scenario)}</p>` : ""}
      ${(payload.checklist || []).map((item, index) => `<label class="check-row"><input data-check="${id}" data-item="${index}" type="checkbox" ${checked[index] ? "checked" : ""}/> ${escapeHtml(item)}</label>`).join("")}
    </div>`;
  }
  if (widget === "fact") {
    const open = Boolean(view.revealed?.[`fact:${id}`]);
    return `<div class="stage" data-widget="fact">
      <p class="filler-kicker">Did you know?</p>
      <p class="question">${escapeHtml(payload.fact || payload.what || "")}</p>
      <button class="fact-toggle" data-fact="${id}" type="button" aria-expanded="${open ? "true" : "false"}"><span>${open ? "Hide explanation" : "Why it matters"}</span><span class="chevron" aria-hidden="true">›</span></button>
      ${open ? `<p class="reveal">${escapeHtml(payload.explain || "")}</p>` : ""}
    </div>`;
  }
  if (widget === "quiz" || widget === "scenario") {
    const picked = view.trivia?.[id];
    return `<div class="stage" data-widget="${escapeHtml(widget)}">
      <p class="prompt">${escapeHtml(headline)}</p>
      <p class="todo-scenario">${escapeHtml(payload.scenario || payload.question || payload.hole || payload.how || "")}</p>
      <div class="chips">${(payload.choices || []).map((choice) => {
        const mark = picked ? (choice === payload.answer ? " correct" : choice === picked ? " wrong" : "") : "";
        return `<button class="chip choice${mark}" data-choice="${id}" data-answer="${escapeHtml(choice)}" type="button">${escapeHtml(choice)}</button>`;
      }).join("")}</div>
      ${picked ? `<p class="reveal"><strong>${escapeHtml(payload.answer || "")}</strong>${escapeHtml(payload.explain || "")}</p>` : ""}
    </div>`;
  }
  if (widget === "ounces") {
    const logged = view.ounces?.[id] || 0;
    const target = payload.targetOz || payload.target || 80;
    return `<div class="stage" data-widget="ounces"><p class="prompt">${escapeHtml(headline)}</p>${ring(logged, target, `${logged} / ${target} oz`)}<div class="timer-actions"><button data-oz="${id}" data-add="8" type="button">+8 oz</button><button data-oz="${id}" data-add="20" type="button">+20 oz</button></div></div>`;
  }
  if (widget === "score") {
    const score = view.scores?.[id] || { makes: 0, attempts: 0 };
    return `<div class="stage" data-widget="score"><p class="prompt">${escapeHtml(headline)}</p>${ring(score.makes, payload.target || 8, `${score.makes}/${score.attempts}`)}<div class="timer-actions"><button data-score="${id}" data-make="1" type="button">Make</button><button data-score="${id}" data-make="0" type="button">Miss</button></div></div>`;
  }
  if (widget === "sets") {
    const sets = view.reps?.[id] || 0;
    return `<div class="stage" data-widget="sets"><p class="prompt">${escapeHtml(headline)}</p>${ring(sets, payload.target || 4, `${sets} sets`)}<div class="timer-actions"><button data-rep="${id}" data-add="-1" type="button">−</button><button data-rep="${id}" data-add="1" type="button">+</button></div>${payload.pumpTitle ? `<p class="note">${escapeHtml(payload.spotifyType === "episode" ? "Podcast" : "Song")} · ${escapeHtml(payload.pumpTitle)} · ${escapeHtml(payload.pumpArtist || "")}${payload.duration ? ` · ${escapeHtml(payload.duration)}` : ""}</p><p class="note">${escapeHtml(payload.listenWhy || "")}</p><button class="play" data-play="${id}" type="button" aria-label="Play pump-up song">▶</button>${payload.url ? `<a class="open-spotify-btn" href="${escapeHtml(payload.url)}" target="_blank" rel="noreferrer">Open in Spotify</a>` : ""}` : ""}</div>`;
  }
  if (widget === "timer") {
    const total = payload.seconds || 180;
    const left = view.timers?.[id]?.left ?? total;
    return `<div class="stage" data-widget="timer"><p class="prompt">${escapeHtml(headline)}</p>${ring(total - left, total, `${left}s`)}<div class="timer-actions"><button data-timer-toggle="${id}" type="button">Start</button><button data-timer-reset="${id}" type="button">Reset</button></div></div>`;
  }
  if (widget === "breathe" || widget === "preshot") {
    const phase = view.breathe?.[id]?.phase || "Ready";
    return `<div class="stage" data-widget="${escapeHtml(widget)}"><p class="prompt">${escapeHtml(headline)}</p><div class="pacer">${escapeHtml(phase)}</div><div class="timer-actions"><button data-breathe="${id}" type="button">Start</button></div></div>`;
  }
  if (widget === "visualize" || widget === "reset") {
    const step = view.viz?.[id] || 0;
    const steps = payload.steps || [];
    return `<div class="stage" data-widget="${escapeHtml(widget)}"><p class="prompt">${escapeHtml(headline)}</p>${payload.scenario ? `<p class="todo-scenario">${escapeHtml(payload.scenario)}</p>` : ""}<p class="question">${escapeHtml(steps[step] || "Done")}</p><div class="timer-actions"><button data-viz="${id}" type="button">Next</button></div></div>`;
  }
  if (widget === "gratitude") {
    const lines = view.gratitude?.[id] || ["", "", ""];
    return `<div class="stage" data-widget="gratitude"><p class="prompt">${escapeHtml(headline)}</p>${[0, 1, 2].map((index) => `<input class="gratitude" data-gratitude="${id}" data-line="${index}" value="${escapeHtml(lines[index] || "")}" placeholder="Gratitude ${index + 1}" />`).join("")}</div>`;
  }
  if (widget === "reframe") {
    const row = view.reframe?.[id] || { thought: "", cue: "" };
    return `<div class="stage" data-widget="reframe"><p class="prompt">${escapeHtml(headline)}</p>${payload.scenario ? `<p class="todo-scenario">${escapeHtml(payload.scenario)}</p>` : ""}<input class="gratitude" data-reframe="${id}" data-field="thought" value="${escapeHtml(row.thought)}" placeholder="${escapeHtml(payload.thoughtLabel || "The thought")}" /><input class="gratitude" data-reframe="${id}" data-field="cue" value="${escapeHtml(row.cue)}" placeholder="${escapeHtml(payload.cueLabel || "The fair rewrite")}" /></div>`;
  }
  if (widget === "journal") {
    return `<div class="stage" data-widget="journal"><p class="prompt">${escapeHtml(headline)}</p>${payload.scenario ? `<p class="todo-scenario">${escapeHtml(payload.scenario)}</p>` : ""}<textarea data-note="${id}" placeholder="Write your answer">${escapeHtml(view.notes?.[id] || "")}</textarea></div>`;
  }
  if (widget === "habit") {
    return `<div class="stage" data-widget="habit"><p class="prompt">${escapeHtml(headline)}</p>${payload.scenario ? `<p class="todo-scenario">${escapeHtml(payload.scenario)}</p>` : ""}<p class="note">${escapeHtml(payload.how || "")}</p></div>`;
  }
  return `<div class="stage" data-widget="missing"><p class="prompt">${escapeHtml(headline)}</p></div>`;
}

export function surfaceIsFilled(html) {
  return /data-widget="(?!missing)[^"]+"/.test(html) && !/data-widget="missing"/.test(html);
}
