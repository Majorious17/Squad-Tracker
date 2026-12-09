/* =====================================================================
   SQUAD TRACKER — app logic (saving, stats, standings, goals, share/import)
   Want to rename the 10 steps? Edit the STEPS list near the top.
   ===================================================================== */

/* =====================================================================
   SETTINGS YOU CAN EDIT
   ===================================================================== */

// Your 10-step sales process. Rename these to match your steps.
// Keep the order: step 1 first, step 10 last.
const STEPS = [
  "Arrival",
  "Agenda",
  "Inspect & Measure",
  "Inspection Results",
  "Company Story",
  "Cost vs Value",
  "Product Demo",
  "PTA",
  "ETS",
  "Wrap Up / Cool Down",
];

// Lifetime stats you type in by hand (Squad tab). type: "num" = count, "pct" = percent, "money" = dollars.
const LIFE_FIELDS = [
  { key: "appts",     label: "Appts ran",   type: "num" },
  { key: "pitch",     label: "Pitch rate",  type: "pct" },
  { key: "close",     label: "Close rate",  type: "pct" },
  { key: "retention", label: "Retention",   type: "pct" },
  { key: "gross",     label: "Gross sales", type: "money" },
  { key: "nis",       label: "NIS",         type: "money" },
];

// Coaching tip shown when a rep needs help on a step (Squad tab → Coaching insights).
// Rewrite these in your own words — one per step, same order as STEPS.
const COACHING_TIPS = [
  "Role-play the first 2 minutes at the door: greeting, rapport and a relaxed tone.",
  "Practice laying out the plan for the visit and getting the homeowner's buy-in up front.",
  "Ride along and watch the inspection: are they involving the homeowner and pointing things out?",
  "Practice presenting findings clearly and tying each one to what the homeowner cares about.",
  "Have them tell the company story to you in under 3 minutes, then tighten it together.",
  "Role-play building value before price, and handling \"that's too expensive.\"",
  "Practice the demo focused on the features this homeowner said matter to them.",
  "Role-play this step together and compare it to how your top rep runs it.",
  "Role-play this step together and compare it to how your top rep runs it.",
  "Practice the wrap-up: next steps, setting expectations and leaving on a strong note.",
];

// Outcome choices for an appointment.
// "Canceled" = the deal closed but the documents were canceled afterward.
// It still counts as a sale for close rate and Gross sales, but NOT for NIS (net installed sales).
const OUTCOMES = ["Sold", "No Sale", "Canceled", "Rescheduled"];
const IS_CLOSED_DEAL = (outcome) => outcome === "Sold" || outcome === "Canceled";

// Close rate = Sold ÷ appointments that actually happened.
// "Rescheduled" appointments are left out because no pitch was made.
// To count every appointment instead, change this to: () => true
const COUNTS_TOWARD_CLOSE_RATE = (outcome) => outcome !== "Rescheduled";

// Score colors: at or above SCORE_GOOD = green, at or above SCORE_OK = amber, below = red.
const SCORE_GOOD = 8;
const SCORE_OK = 6;

// Currency shown for sale amounts.
const CURRENCY = "USD";

/* =====================================================================
   SAVING & LOADING (browser localStorage)
   ===================================================================== */

// Names of the storage slots. Changing these will "hide" your old data, so leave them alone.
const KEYS = {
  appointments: "squadTracker.appointments",
  myName: "squadTracker.myName",
  squad: "squadTracker.squad",
  lifetime: "squadTracker.lifetime",
};

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    alert("Couldn't save. Your browser may be in private mode or out of storage.");
  }
}

// App data (kept in memory, saved to localStorage after every change)
let appointments = load(KEYS.appointments, []);  // my appointments
let myName = load(KEYS.myName, "");               // my name, used when sharing
let lifetime = load(KEYS.lifetime, {});           // { "__me__" or "Teammate Name": { appts, sold, revenue, asOf } }
const ME = "__me__";                              // key used for MY lifetime stats
let squad = load(KEYS.squad, {});                 // { "Teammate Name": { name, exportedAt, appointments: [...] } }

/* =====================================================================
   SMALL HELPERS
   ===================================================================== */

const $ = (id) => document.getElementById(id);

// Makes text safe to put on the page (important for files imported from others).
function esc(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// The next half hour (6:10 → 6:30, 6:40 → 7:00) as local "2026-12-02T14:30" — the default for new appointments
function nextHalfHourForInput() {
  const d = new Date();
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  const r = d.getMinutes() % 30;
  if (r) d.setMinutes(d.getMinutes() + 30 - r);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function formatDate(str) {
  const d = new Date(str);
  if (isNaN(d)) return str || "";
  return d.toLocaleString([], { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function formatMoney(n) {
  if (n === null || n === undefined || n === "" || isNaN(n)) return "";
  return new Intl.NumberFormat(undefined, { style: "currency", currency: CURRENCY, maximumFractionDigits: 0 }).format(n);
}

function scoreClass(v) {
  if (v === null || v === undefined) return "none";
  return v >= SCORE_GOOD ? "good" : v >= SCORE_OK ? "ok" : "low";
}

function fmtScore(v) {
  return v === null || v === undefined ? "–" : v.toFixed(1);
}

function fmtPct(v) {
  return v === null || v === undefined ? "–" : Math.round(v * 100) + "%";
}

// Newest appointment first
function sortNewest(list) {
  return [...list].sort((a, b) => String(b.datetime).localeCompare(String(a.datetime)));
}

// Average of one appointment's scores (ignores steps left blank)
function apptAvg(a) {
  const vals = (a.scores || []).filter((v) => typeof v === "number");
  return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
}

let toastTimer;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2800);
}

/* =====================================================================
   STATS — used for both "my" stats and the squad summary
   ===================================================================== */

// `life` (optional) = lifetime stats from before the app: { appts, sold, revenue }.
// They are added to totals, sold, close rate and revenue. Step scores come only from tracked appointments.
function calcStats(list, life) {
  const L = life || {};
  const lAppts = Number(L.appts) || 0, lSold = Number(L.sold) || 0, lRev = Number(L.revenue) || 0;
  const counted = list.filter((a) => COUNTS_TOWARD_CLOSE_RATE(a.outcome));
  const sumAmt = (arr) => arr.reduce((s, a) => s + (Number(a.amount) || 0), 0);
  const sold = list.filter((a) => IS_CLOSED_DEAL(a.outcome));          // every closed deal, canceled or not
  const canceled = list.filter((a) => a.outcome === "Canceled");
  const gross = sumAmt(sold) + lRev;                                   // all closed deals
  const nis = sumAmt(sold) - sumAmt(canceled) + lRev;                  // minus canceled documents

  // Average score for each step (blank scores are skipped)
  const stepAvgs = STEPS.map((_, i) => {
    const vals = list.map((a) => a.scores && a.scores[i]).filter((v) => typeof v === "number");
    return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
  });

  // Weakest step = lowest average
  let weakest = null;
  stepAvgs.forEach((v, i) => {
    if (v !== null && (weakest === null || v < stepAvgs[weakest])) weakest = i;
  });

  return {
    total: list.length + lAppts,
    sold: sold.length + lSold,
    closeRate: counted.length + lAppts ? (sold.length + lSold) / (counted.length + lAppts) : null,
    canceled: canceled.length,
    gross,
    nis,
    stepAvgs,
    weakest,
  };
}

/* =====================================================================
   TABS
   ===================================================================== */

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
    ["mine", "standings", "goals", "squad", "followups", "manage"].forEach((t) => $("tab-" + t).classList.toggle("hidden", btn.dataset.tab !== t));
    document.querySelector("body > main").scrollTop = 0;   // the content area scrolls, not the page
  });
});

/* =====================================================================
   TAB 1 — MY APPOINTMENTS
   ===================================================================== */

// ---- Stats period: which appointments count toward the stats on this tab ----
const PERIODS = {
  week:     { title: "This week",     since: () => { const d = new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; } }, // since Monday
  month:    { title: "This month",    since: () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); } },
  "3months":{ title: "Last 3 months", since: () => { const d = new Date(); d.setHours(0,0,0,0); d.setDate(d.getDate() - 90); return d; } },
  lifetime: { title: "All tracked",   since: () => null },
};
let period = load("squadTracker.period", "month");
if (!PERIODS[period]) period = "month";

function inPeriod(list, p) {
  const since = PERIODS[p].since();
  return since ? list.filter((a) => a.datetime && new Date(a.datetime) >= since) : list;
}

$("period").addEventListener("click", (e) => {
  const b = e.target.closest("[data-period]");
  if (!b) return;
  period = b.dataset.period;
  save("squadTracker.period", period);
  renderMine();
});

// ---- Focus step of the week: lowest-scoring step over the last 7 days (falls back to 30 days) ----
function renderFocus() {
  const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
  let label = "last 7 days";
  let recent = appointments.filter((a) => a.datetime && new Date(a.datetime) >= daysAgo(7));
  let s = calcStats(recent);
  if (s.weakest === null) {
    label = "last 30 days";
    recent = appointments.filter((a) => a.datetime && new Date(a.datetime) >= daysAgo(30));
    s = calcStats(recent);
  }
  $("focus-card").classList.toggle("hidden", s.weakest === null);
  if (s.weakest === null) return;
  const scored = recent.filter((a) => a.scores && typeof a.scores[s.weakest] === "number").length;
  $("focus-step").textContent = `${s.weakest + 1}. ${STEPS[s.weakest]}`;
  $("focus-detail").innerHTML = `Your lowest step: avg <b class="${scoreClass(s.stepAvgs[s.weakest])}">${fmtScore(s.stepAvgs[s.weakest])}</b> over ${scored} appointment${scored === 1 ? "" : "s"} (${label}). Work on this one.`;
}

function renderMine() {
  renderFocus();
  document.querySelectorAll("#period button").forEach((b) => b.classList.toggle("active", b.dataset.period === period));
  $("tracked-title").textContent = period === "lifetime" ? "Tracked in this app (all time)" : PERIODS[period].title;
  $("step-avg-title").textContent = "My average score per step · " + PERIODS[period].title.toLowerCase();
  const s = calcStats(inPeriod(appointments, period));

  // Stat tiles
  $("my-stats").innerHTML = `
    <div class="stat"><div class="num">${s.total}</div><div class="label">Appointments</div></div>
    <div class="stat"><div class="num">${s.sold}</div><div class="label">Sold</div></div>
    <div class="stat"><div class="num">${fmtPct(s.closeRate)}</div><div class="label">Close rate</div></div>
    <div class="stat"><div class="num">${s.canceled}</div><div class="label">Canceled</div></div>
    <div class="stat"><div class="num">${formatMoney(s.gross) || "$0"}</div><div class="label">Gross sales</div></div>
    <div class="stat"><div class="num">${formatMoney(s.nis) || "$0"}</div><div class="label">NIS</div></div>
  `;

  // Lifetime stats (entered by hand in the Squad tab)
  const L = lifetime[ME];
  $("my-life").classList.toggle("hidden", !L || period !== "lifetime");
  if (L) $("my-life-stats").innerHTML = LIFE_FIELDS.map((f) =>
    `<div class="stat"><div class="num">${fmtLife(f, L[f.key])}</div><div class="label">${esc(f.label)}</div></div>`).join("");

  // Step averages with colored bars
  $("my-step-avgs").innerHTML = STEPS.map((name, i) => {
    const v = s.stepAvgs[i];
    const cls = scoreClass(v);
    const width = v === null ? 0 : v * 10;
    return `
      <div class="step-row">
        <div class="name">${i + 1}. ${esc(name)}</div>
        <div class="bar"><div class="${cls}" style="width:${width}%"></div></div>
        <div class="val ${cls}">${fmtScore(v)}</div>
      </div>`;
  }).join("");

  // Appointment list
  const list = sortNewest(appointments);
  $("my-list").innerHTML = list.length
    ? list.map((a) => apptCardHTML(a)).join("")
    : `<div class="empty">No appointments yet.<br>Tap <b>+ New Appointment</b> to add your first one.</div>`;
}

// One appointment "card" in a list. `who` is shown for squad appointments.
function apptCardHTML(a, who) {
  const avg = apptAvg(a);
  const amount = a.amount ? " · " + formatMoney(a.amount) : "";
  return `
    <button class="appt" data-id="${esc(a.id)}" ${who ? `data-who="${esc(who)}"` : ""}>
      ${who ? `<div class="who">${esc(who)}</div>` : ""}
      <div class="top">
        <span class="cust">${esc(a.customer)}</span>
        <span class="badge ${esc((a.outcome || "").replace(/\s/g, "-"))}">${esc(a.outcome || "—")}</span>
      </div>
      <div class="meta">${esc(formatDate(a.datetime))}${esc(amount)}</div>
      <div class="meta">Avg score: <b class="${scoreClass(avg)}">${fmtScore(avg)}</b></div>
    </button>`;
}

// Tap an appointment in my list → open it in the editor
$("my-list").addEventListener("click", (e) => {
  const card = e.target.closest(".appt");
  if (card) openEditor(card.dataset.id);
});

/* =====================================================================
   ADD / EDIT APPOINTMENT SCREEN
   ===================================================================== */

let editingId = null;        // null = new appointment
let editorOutcome = "";      // selected outcome
let editorScores = [];       // 10 scores (number or null)

// Build the outcome buttons once
$("f-outcome").innerHTML = OUTCOMES.map((o) => `<button type="button" class="choice" data-outcome="${esc(o)}">${esc(o)}</button>`).join("");
$("f-outcome").addEventListener("click", (e) => {
  const btn = e.target.closest(".choice");
  if (!btn) return;
  editorOutcome = editorOutcome === btn.dataset.outcome ? "" : btn.dataset.outcome;
  updateOutcomeButtons();
});
function updateOutcomeButtons() {
  document.querySelectorAll("#f-outcome .choice").forEach((b) => b.classList.toggle("active", b.dataset.outcome === editorOutcome));
}

// Build the 10 self-evaluation blocks once
$("f-steps").innerHTML = STEPS.map((name, i) => `
  <div class="step-eval">
    <h3><span>${i + 1}. ${esc(name)}</span><span class="muted" id="score-label-${i}"></span></h3>
    <div class="scores" data-step="${i}">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<button type="button" class="score-btn" data-score="${n}" aria-label="${n} out of 10"><span class="dot"></span>${n}</button>`).join("")}
    </div>
    <textarea class="step-note" id="note-${i}" placeholder="What went right / what went wrong"></textarea>
  </div>`).join("");

$("f-steps").addEventListener("click", (e) => {
  const btn = e.target.closest(".score-btn");
  if (!btn) return;
  const step = Number(btn.parentElement.dataset.step);
  const n = Number(btn.dataset.score);
  editorScores[step] = editorScores[step] === n ? null : n;   // tap again to clear
  updateScoreButtons();
});
function updateScoreButtons() {
  document.querySelectorAll("#f-steps .scores").forEach((row) => {
    const step = Number(row.dataset.step);
    const chosen = editorScores[step];
    const color = chosen ? `var(--${scoreClass(chosen)})` : "";
    row.querySelectorAll(".score-btn").forEach((b) => {
      const n = Number(b.dataset.score);
      b.classList.toggle("active", n === chosen);
      b.classList.toggle("filled", !!chosen && n <= chosen);
      b.style.setProperty("--dot-color", color);
    });
    $("score-label-" + step).textContent = editorScores[step] ? editorScores[step] + "/10" : "not rated";
  });
}

// ---- Date + scroll-wheel time picker (hours / minutes / AM-PM) ----
// Each wheel is a scroll box with CSS scroll-snap; the row in the middle is the chosen value.
const pad2 = (n) => String(n).padStart(2, "0");
const wheelEls = { hour: $("wheel-hour"), min: $("wheel-min"), ampm: $("wheel-ampm") };

function buildWheel(el, values) {        // values: [{ value, label }]
  el._values = values;
  el.innerHTML = `<div class="wheel-spacer"></div>` +
    values.map((v, i) => `<div class="wheel-item" role="option" data-i="${i}">${esc(v.label)}</div>`).join("") +
    `<div class="wheel-spacer"></div>`;
}
function wheelRow(el) { const it = el.querySelector(".wheel-item"); return (it && it.offsetHeight) || 40; }
function wheelIndex(el) { return Math.max(0, Math.min(el._values.length - 1, Math.round(el.scrollTop / wheelRow(el)))); }
function wheelValue(el) { return el._values[wheelIndex(el)].value; }
function markWheel(el) {
  const i = wheelIndex(el);
  el.querySelectorAll(".wheel-item").forEach((it, j) => { it.classList.toggle("sel", j === i); it.setAttribute("aria-selected", j === i); });
}
function setWheel(el, value, smooth) {
  const i = Math.max(0, el._values.findIndex((v) => v.value === value));
  el.scrollTo({ top: i * wheelRow(el), behavior: smooth ? "smooth" : "auto" });
  markWheel(el);
}

buildWheel(wheelEls.hour, [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => ({ value: h, label: String(h) })));
buildWheel(wheelEls.ampm, [{ value: "AM", label: "AM" }, { value: "PM", label: "PM" }]);
Object.values(wheelEls).forEach((el) => {
  let raf = 0;
  el.addEventListener("scroll", () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => markWheel(el)); });
  // Tap a number to spin to it (handy with a mouse)
  el.addEventListener("click", (e) => {
    const it = e.target.closest(".wheel-item");
    if (it) setWheel(el, el._values[Number(it.dataset.i)].value, true);
  });
});

// "YYYY-MM-DDTHH:MM" → fill the date box and spin the wheels to that time.
// Call this while the editor is visible (wheels can't be scrolled while hidden).
function setDateTimeFields(str) {
  const [date, time] = String(str || "").split("T");
  $("f-date").value = date || "";
  let [h, m] = String(time || "12:00").split(":").map(Number);
  if (!Number.isFinite(h)) h = 12;
  if (!Number.isFinite(m)) m = 0;
  // Minutes go in 5-minute steps. An older appointment saved at e.g. 6:32 gets "32" added so its time isn't changed.
  const mins = [];
  for (let k = 0; k < 60; k += 5) mins.push(k);
  if (!mins.includes(m)) { mins.push(m); mins.sort((a, b) => a - b); }
  buildWheel(wheelEls.min, mins.map((v) => ({ value: v, label: pad2(v) })));
  setWheel(wheelEls.hour, h % 12 || 12);
  setWheel(wheelEls.min, m);
  setWheel(wheelEls.ampm, h >= 12 ? "PM" : "AM");
}

// Read the wheels → "HH:MM" (24-hour), the same format appointments have always been saved in
function readTimeWheels() {
  const h12 = wheelValue(wheelEls.hour), m = wheelValue(wheelEls.min), pm = wheelValue(wheelEls.ampm) === "PM";
  return pad2((h12 % 12) + (pm ? 12 : 0)) + ":" + pad2(m);
}

function openEditor(id) {
  const a = id ? appointments.find((x) => x.id === id) : null;
  editingId = a ? a.id : null;

  $("editor-title").textContent = a ? "Edit appointment" : "New appointment";
  $("f-customer").value = a ? a.customer : "";
  $("f-address").value = a ? a.address || "" : "";
  $("f-amount").value = a && a.amount !== null && a.amount !== undefined ? a.amount : "";
  $("f-notes").value = a ? a.notes || "" : "";
  $("f-fu-at").value = a ? a.followUpAt || "" : "";
  $("f-fu-note").value = a ? a.followUpNote || "" : "";
  editorOutcome = a ? a.outcome || "" : "";
  editorScores = STEPS.map((_, i) => (a && a.scores ? a.scores[i] ?? null : null));
  STEPS.forEach((_, i) => { $("note-" + i).value = a && a.comments ? a.comments[i] || "" : ""; });

  updateOutcomeButtons();
  updateScoreButtons();
  $("delete-btn").classList.toggle("hidden", !a);
  showScreen("editor");
  setDateTimeFields(a ? a.datetime : nextHalfHourForInput());   // after showScreen so the wheels can scroll
}

function saveAppointment() {
  const customer = $("f-customer").value.trim();
  if (!customer) { toast("Please enter the customer name"); $("f-customer").focus(); return; }
  const date = $("f-date").value;
  if (!date) { toast("Please enter the date"); $("f-date").focus(); return; }
  const datetime = date + "T" + readTimeWheels();

  const amountRaw = $("f-amount").value;
  const record = {
    id: editingId || newId(),
    customer,
    datetime,
    address: $("f-address").value.trim(),
    outcome: editorOutcome,
    amount: amountRaw === "" ? null : Number(amountRaw),
    notes: $("f-notes").value.trim(),
    scores: [...editorScores],
    comments: STEPS.map((_, i) => $("note-" + i).value.trim()),
    followUpAt: $("f-fu-at").value,
    followUpNote: $("f-fu-note").value.trim(),
    // keep "done" only if the follow-up time didn't change
    followUpDone: (() => { const old = editingId && appointments.find((x) => x.id === editingId); return !!(old && old.followUpDone && old.followUpAt === $("f-fu-at").value); })(),
    updatedAt: new Date().toISOString(),
  };

  if (editingId) {
    appointments = appointments.map((a) => (a.id === editingId ? record : a));
  } else {
    appointments.push(record);
  }
  save(KEYS.appointments, appointments);
  hideScreen("editor");
  renderAll();
  toast("Saved ✓");
}

function deleteAppointment() {
  if (!editingId) return;
  if (!confirm("Delete this appointment? This can't be undone.")) return;
  appointments = appointments.filter((a) => a.id !== editingId);
  save(KEYS.appointments, appointments);
  hideScreen("editor");
  renderAll();
  toast("Deleted");
}

$("new-appt-btn").addEventListener("click", () => openEditor(null));
$("save-btn").addEventListener("click", saveAppointment);
$("delete-btn").addEventListener("click", deleteAppointment);
$("editor-back").addEventListener("click", () => hideScreen("editor"));

/* Full-screen open/close */
function showScreen(id) {
  $(id).classList.remove("hidden");
  $(id).scrollTop = 0;
  document.body.style.overflow = "hidden";   // stop the page behind from scrolling
}
function hideScreen(id) {
  $(id).classList.add("hidden");
  document.body.style.overflow = "";
}

/* =====================================================================
   TAB 2 — SQUAD
   ===================================================================== */

// --- My name setting ---
$("my-name").value = myName;
$("my-name").addEventListener("input", (e) => {
  myName = e.target.value.trim();
  save(KEYS.myName, myName);
  renderSquad();
});

// --- Share my results (exports a .json file) ---
$("share-btn").addEventListener("click", async () => {
  if (!myName) {
    toast("Enter your name first so your results are labeled");
    $("my-name").focus();
    return;
  }
  if (!appointments.length && !lifetime[ME]) { toast("You don't have any appointments or lifetime stats to share yet"); return; }

  const data = {
    app: "squad-tracker",      // used to check the file when importing
    version: 1,
    name: myName,
    exportedAt: new Date().toISOString(),
    stepNames: STEPS,
    appointments,
    lifetime: lifetime[ME] || null,
  };
  const json = JSON.stringify(data, null, 2);
  const safeName = myName.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "me";
  const fileName = `squad-results-${safeName}-${new Date().toISOString().slice(0, 10)}.json`;

  // On phones: open the share menu (text, email, AirDrop...) if the browser supports it
  try {
    const file = new File([json], fileName, { type: "application/json" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "My sales results" });
      return;
    }
  } catch (e) {
    if (e.name === "AbortError") return;   // user closed the share menu
    // anything else: fall through to a normal download
  }

  // Everywhere else: download the file
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Saved " + fileName + " — send it to your squad");
});

// --- Import squad results ---
$("import-btn").addEventListener("click", () => $("file-input").click());

$("file-input").addEventListener("change", async (e) => {
  const imported = [];
  const failed = [];

  for (const file of e.target.files) {
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== "squad-tracker" || !Array.isArray(data.appointments)) throw new Error("wrong file");
      const name = String(data.name || "").trim() || file.name;

      if (myName && name.toLowerCase() === myName.toLowerCase() &&
          !confirm(`"${file.name}" has your own name on it. Import it as a teammate anyway?`)) continue;

      squad[name] = {
        name,
        exportedAt: data.exportedAt || "",
        appointments: data.appointments.map(cleanImported),
      };
      const cl = cleanLifetime(data.lifetime);
      if (cl) lifetime[name] = cl;
      imported.push(name);
    } catch (err) {
      failed.push(file.name);
    }
  }

  save(KEYS.squad, squad);
  save(KEYS.lifetime, lifetime);
  e.target.value = "";   // so the same file can be picked again later
  renderSquad();

  let msg = imported.length ? "Imported: " + imported.join(", ") : "";
  if (failed.length) msg += (msg ? ". " : "") + "Couldn't read: " + failed.join(", ");
  if (msg) toast(msg);
});

// Keep only the fields we expect from an imported appointment.
function cleanImported(a) {
  const score = (v) => (typeof v === "number" && v >= 1 && v <= 10 ? v : null);
  return {
    id: String(a.id || newId()),
    customer: String(a.customer || ""),
    datetime: String(a.datetime || ""),
    address: String(a.address || ""),
    outcome: OUTCOMES.includes(a.outcome) ? a.outcome : "",
    amount: a.amount === null || a.amount === undefined || isNaN(Number(a.amount)) ? null : Number(a.amount),
    notes: String(a.notes || ""),
    scores: STEPS.map((_, i) => score(a.scores && a.scores[i])),
    comments: STEPS.map((_, i) => String((a.comments && a.comments[i]) || "")),
  };
}

// --- Squad summary + lists ---
function renderSquad() {
  // Everyone in the summary: me first (if I have data), then imported teammates
  const people = [];
  if (appointments.length) people.push({ label: (myName || "Me") + " (me)", appointments });
  Object.keys(squad).sort((a, b) => a.localeCompare(b)).forEach((n) => people.push({ label: n, appointments: squad[n].appointments }));

  // Summary table
  if (!people.length) {
    $("squad-summary").innerHTML = `<div class="empty">No data yet. Add your own appointments or import a teammate's file.</div>`;
  } else {
    const rows = people.map((p) => ({ label: p.label, s: calcStats(p.appointments) }));
    const allAppts = people.flatMap((p) => p.appointments);
    const team = calcStats(allAppts);

    // One block per person: name / appts / close on top, step scores in two rows of 5, then weakest step
    const personHTML = (label, s, cls = "") => `
      <div class="sum-person ${cls}">
        <div class="sum-head">
          <span class="sum-name">${esc(label)}</span>
          <span class="sum-nums">${s.total} appts · ${fmtPct(s.closeRate)} close</span>
        </div>
        <div class="sum-steps">
          ${s.stepAvgs.map((v, i) => `<div class="sum-step" title="${esc(STEPS[i])}"><span class="sum-step-n">S${i + 1}</span><b class="${scoreClass(v)}">${fmtScore(v)}</b></div>`).join("")}
        </div>
        <div class="sum-weak">Weakest step: ${s.weakest === null ? "–" : `<span class="low"><b>${s.weakest + 1}</b></span> ${esc(STEPS[s.weakest])}`}</div>
      </div>`;

    $("squad-summary").innerHTML = `
      ${rows.map((r) => personHTML(r.label, r.s)).join("")}
      ${people.length > 1 ? personHTML("Team average", team, "team") : ""}
      <div class="step-legend">${STEPS.map((n, i) => `<div>S${i + 1} = ${esc(n)}</div>`).join("")}</div>
      <p class="muted" style="margin-bottom:0">
        <span class="good">■</span> ${SCORE_GOOD}+ strong &nbsp;
        <span class="ok">■</span> ${SCORE_OK}–${SCORE_GOOD - 0.1} okay &nbsp;
        <span class="low">■</span> under ${SCORE_OK}: coaching opportunity
      </p>`;
  }

  // Imported teammates (with remove buttons)
  const names = Object.keys(squad).sort();
  $("people-card").classList.toggle("hidden", !names.length);
  $("people-list").innerHTML = names.map((n) => `
    <div class="person-row">
      <div>
        <b>${esc(n)}</b>
        <div class="muted">${squad[n].appointments.length} appointments${squad[n].exportedAt ? " · shared " + esc(formatDate(squad[n].exportedAt)) : ""}</div>
      </div>
      <button class="small-btn" data-remove="${esc(n)}">Remove</button>
    </div>`).join("");

  // Filter dropdown (keep current choice if still valid)
  const filter = $("squad-filter");
  const current = filter.value;
  filter.innerHTML = `<option value="">Everyone</option>` + names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("");
  filter.value = names.includes(current) ? current : "";

  renderLifetime();
  if (typeof renderInsights === "function") renderInsights();
  renderSquadList();
  renderStandings();   // standings + goals use the same people, so refresh them too
  renderGoals();
}

/* ---------- Lifetime stats (from before the app) ---------- */

// Everyone who isn't me: imported teammates + anyone with lifetime stats
function teammateNames() {
  const set = new Set(Object.keys(squad));
  Object.keys(lifetime).forEach((n) => { if (n !== ME) set.add(n); });
  return [...set].sort((a, b) => a.localeCompare(b));
}

function cleanLifetime(l) {
  if (!l) return null;
  // Older saved format (appts / sold / revenue) → convert
  if (l.sold !== undefined && l.close === undefined) {
    l = { appts: l.appts, close: l.appts ? (l.sold / l.appts) * 100 : null, gross: l.revenue, asOf: l.asOf };
  }
  const out = { asOf: String(l.asOf || "") };
  let any = false;
  LIFE_FIELDS.forEach((f) => {
    const v = l[f.key];
    if (v === null || v === undefined || v === "" || isNaN(Number(v))) { out[f.key] = null; return; }
    out[f.key] = Math.max(0, Number(v));
    any = true;
  });
  return any ? out : null;
}

function fmtLife(f, v) {
  if (v === null || v === undefined) return "–";
  if (f.type === "pct") return (Math.round(v * 10) / 10) + "%";
  if (f.type === "money") return formatMoney(v) || "$0";
  return Math.round(v).toLocaleString();
}

// Build the input boxes from LIFE_FIELDS
$("life-fields").innerHTML = LIFE_FIELDS.map((f) => `
  <label class="field">
    ${esc(f.label)}${f.type === "pct" ? " (%)" : f.type === "money" ? " ($)" : ""}
    <input type="number" id="life-${f.key}" inputmode="decimal" min="0" step="any" placeholder="${f.type === "pct" ? "e.g. 35" : "0"}">
  </label>`).join("");

// Convert any lifetime stats saved in the old format
Object.keys(lifetime).forEach((k) => { const c = cleanLifetime(lifetime[k]); if (c) lifetime[k] = c; else delete lifetime[k]; });

function renderLifetime() {
  const who = $("life-who");
  const current = who.value;
  const names = teammateNames();
  who.innerHTML = `<option value="${ME}">Me${myName ? " (" + esc(myName) + ")" : ""}</option>` +
    names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("") +
    `<option value="__new__">+ Add someone new</option>`;
  who.value = [ME, "__new__", ...names].includes(current) ? current : ME;
  fillLifetimeForm();

  const entries = Object.keys(lifetime).sort((a, b) => (a === ME ? -1 : b === ME ? 1 : a.localeCompare(b)));
  // Lifetime table for the whole squad
  $("life-table-card").classList.toggle("hidden", !entries.length);
  $("life-table").innerHTML = entries.length ? `
    <div class="table-wrap"><table>
      <thead><tr><th>Name</th>${LIFE_FIELDS.map((f) => `<th>${esc(f.label)}</th>`).join("")}</tr></thead>
      <tbody>${entries.map((k) => `<tr><td>${esc(k === ME ? (myName || "Me") + " (me)" : k)}</td>${LIFE_FIELDS.map((f) => `<td>${esc(fmtLife(f, lifetime[k][f.key]))}</td>`).join("")}</tr>`).join("")}</tbody>
    </table></div>` : "";

  $("life-list").innerHTML = entries.map((k) => {
    const l = lifetime[k];
    const label = k === ME ? (myName || "Me") + " (me)" : k;
    const summary = LIFE_FIELDS.filter((f) => l[f.key] !== null).map((f) => `${esc(f.label)}: ${esc(fmtLife(f, l[f.key]))}`).join(" · ");
    return `
      <div class="person-row">
        <div>
          <b>${esc(label)}</b>
          <div class="muted">${summary}</div>
        </div>
        <button class="small-btn" data-life-remove="${esc(k)}">Remove</button>
      </div>`;
  }).join("");
}

function fillLifetimeForm() {
  const key = $("life-who").value;
  $("life-name-wrap").classList.toggle("hidden", key !== "__new__");
  const l = key !== "__new__" ? lifetime[key] : null;
  LIFE_FIELDS.forEach((f) => { $("life-" + f.key).value = l && l[f.key] !== null ? l[f.key] : ""; });
}

$("life-who").addEventListener("change", fillLifetimeForm);

$("life-save").addEventListener("click", () => {
  let key = $("life-who").value;
  if (key === "__new__") {
    key = $("life-name").value.trim();
    if (!key) { toast("Enter the teammate's name"); $("life-name").focus(); return; }
  }
  const entry = { asOf: new Date().toISOString() };
  LIFE_FIELDS.forEach((f) => { entry[f.key] = $("life-" + f.key).value; });
  const badPct = LIFE_FIELDS.find((f) => f.type === "pct" && Number(entry[f.key]) > 100);
  if (badPct) { toast(badPct.label + " can't be over 100%"); return; }
  const cl = cleanLifetime(entry);
  if (!cl) { toast("Enter at least one number"); return; }
  lifetime[key] = cl;
  save(KEYS.lifetime, lifetime);
  $("life-name").value = "";
  renderAll();
  $("life-who").value = key;
  fillLifetimeForm();
  toast("Lifetime stats saved");
});

$("life-list").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-life-remove]");
  if (!btn) return;
  const k = btn.dataset.lifeRemove;
  if (!confirm(`Remove lifetime stats for ${k === ME ? "you" : k}?`)) return;
  delete lifetime[k];
  save(KEYS.lifetime, lifetime);
  renderAll();
});

function renderSquadList() {
  const only = $("squad-filter").value;
  const items = [];
  Object.values(squad).forEach((p) => {
    if (only && p.name !== only) return;
    p.appointments.forEach((a) => items.push({ who: p.name, a }));
  });
  items.sort((x, y) => String(y.a.datetime).localeCompare(String(x.a.datetime)));

  $("squad-list").innerHTML = items.length
    ? items.map((it) => apptCardHTML(it.a, it.who)).join("")
    : `<div class="empty">No squad appointments yet.<br>Tap <b>Import squad results</b> to load a teammate's file.</div>`;
}

$("squad-filter").addEventListener("change", renderSquadList);

$("people-list").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-remove]");
  if (!btn) return;
  const name = btn.dataset.remove;
  if (!confirm(`Remove ${name}'s results from this device?`)) return;
  delete squad[name];
  save(KEYS.squad, squad);
  renderSquad();
});

// Tap a squad appointment → open the read-only viewer
$("squad-list").addEventListener("click", (e) => {
  const card = e.target.closest(".appt");
  if (!card) return;
  const person = squad[card.dataset.who];
  const a = person && person.appointments.find((x) => x.id === card.dataset.id);
  if (a) openViewer(a, person.name);
});

function openViewer(a, who) {
  $("viewer-title").textContent = who;
  const avg = apptAvg(a);
  $("viewer-body").innerHTML = `
    <div class="card">
      <div class="top" style="display:flex;justify-content:space-between;gap:8px;align-items:center">
        <h2 style="margin:0">${esc(a.customer)}</h2>
        <span class="badge ${esc((a.outcome || "").replace(/\s/g, "-"))}">${esc(a.outcome || "—")}</span>
      </div>
      <p class="muted">${esc(formatDate(a.datetime))}${a.address ? "<br>" + esc(a.address) : ""}</p>
      ${a.amount ? `<p><b>Sale:</b> ${esc(formatMoney(a.amount))}</p>` : ""}
      <p><b>Average score:</b> <span class="${scoreClass(avg)}"><b>${fmtScore(avg)}</b></span></p>
      ${a.notes ? `<p><b>Notes:</b><br>${esc(a.notes).replace(/\n/g, "<br>")}</p>` : ""}
    </div>
    <div class="card">
      <h2>Self-evaluation</h2>
      ${STEPS.map((name, i) => {
        const v = a.scores[i];
        return `
          <div class="step-eval">
            <h3><span>${i + 1}. ${esc(name)}</span><span class="${scoreClass(v)}">${v ? v + "/10" : "not rated"}</span></h3>
            ${a.comments[i] ? `<div class="muted">${esc(a.comments[i]).replace(/\n/g, "<br>")}</div>` : ""}
          </div>`;
      }).join("")}
    </div>`;
  showScreen("viewer");
}
$("viewer-back").addEventListener("click", () => hideScreen("viewer"));

/* =====================================================================
   START THE APP
   ===================================================================== */

/* =====================================================================
   SAVE A FILE (share menu on phones, download on computers)
   ===================================================================== */
async function saveFile(text, fileName, type, title) {
  try {
    const file = new File([text], fileName, { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title });
      return true;
    }
  } catch (e) {
    if (e.name === "AbortError") return false;
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url; link.download = fileName;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/* =====================================================================
   BACKUP & RESTORE
   ===================================================================== */
const BACKUP_KEY = "squadTracker.lastBackup";

function renderBackupStatus() {
  const last = load(BACKUP_KEY, "");
  if (!last) { $("backup-status").textContent = "No backup yet."; return; }
  const days = Math.floor((Date.now() - new Date(last)) / 86400000);
  $("backup-status").textContent = "Last backup: " + (days === 0 ? "today" : days === 1 ? "yesterday" : days + " days ago") + ".";
}

$("backup-btn").addEventListener("click", async () => {
  const data = {
    app: "squad-tracker-backup", version: 1, createdAt: new Date().toISOString(),
    myName, appointments, squad, lifetime, period,
  };
  const ok = await saveFile(JSON.stringify(data, null, 2), `squad-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`, "application/json", "Squad Tracker backup");
  if (ok) { save(BACKUP_KEY, new Date().toISOString()); renderBackupStatus(); toast("Backup made ✓ Keep the file somewhere safe"); }
});

$("restore-btn").addEventListener("click", () => $("restore-input").click());
$("restore-input").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== "squad-tracker-backup" || !Array.isArray(data.appointments)) throw new Error("not a backup");
    const when = data.createdAt ? formatDate(data.createdAt) : "an unknown date";
    if (!confirm(`Restore the backup from ${when}? This REPLACES everything currently in the app (${data.appointments.length} appointments in the backup).`)) return;
    appointments = data.appointments; myName = String(data.myName || "");
    squad = data.squad || {}; lifetime = data.lifetime || {};
    if (PERIODS[data.period]) period = data.period;
    save(KEYS.appointments, appointments); save(KEYS.myName, myName); save(KEYS.squad, squad);
    save(KEYS.lifetime, lifetime); save("squadTracker.period", period);
    $("my-name").value = myName;
    renderAll();
    toast("Backup restored ✓");
  } catch (err) {
    toast("That file isn't a Squad Tracker backup");
  }
});

/* =====================================================================
   FOLLOW-UPS (reminders to reconnect with homeowners)
   ===================================================================== */
function followUps() {
  return appointments.filter((a) => a.followUpAt);
}
function isDue(a) { return !a.followUpDone && new Date(a.followUpAt) <= new Date(); }

function fuCardHTML(a) {
  const due = isDue(a);
  const cls = a.followUpDone ? "done" : due ? "due" : "";
  return `
    <div class="fu ${cls}">
      <div class="top">
        <b style="font-size:17px">${esc(a.customer)}</b>
        <span class="when">${due ? "Due · " : ""}${esc(formatDate(a.followUpAt))}</span>
      </div>
      ${a.followUpNote ? `<div style="margin-top:4px">${esc(a.followUpNote)}</div>` : ""}
      <div class="muted" style="margin-top:4px">${esc(a.outcome || "No outcome")}${a.amount ? " · " + esc(formatMoney(a.amount)) : ""}${a.address ? " · " + esc(a.address) : ""}</div>
      <div class="actions">
        ${a.followUpDone
          ? `<button data-fu-undo="${esc(a.id)}">Mark not done</button>`
          : `<button class="primary" data-fu-done="${esc(a.id)}">Done ✓</button><button data-fu-cal="${esc(a.id)}">Add to calendar</button>`}
        <button data-fu-open="${esc(a.id)}">Open</button>
      </div>
    </div>`;
}

function renderFollowUps() {
  const list = followUps().sort((x, y) => String(x.followUpAt).localeCompare(String(y.followUpAt)));
  const due = list.filter(isDue);
  const upcoming = list.filter((a) => !a.followUpDone && !isDue(a));
  const done = list.filter((a) => a.followUpDone).reverse().slice(0, 15);
  $("fu-due").innerHTML = due.length ? due.map(fuCardHTML).join("") : `<div class="empty">Nothing due. Nice work.</div>`;
  $("fu-upcoming").innerHTML = upcoming.length ? upcoming.map(fuCardHTML).join("") : `<div class="empty">No upcoming follow-ups. Add one inside an appointment.</div>`;
  $("fu-done").innerHTML = done.length ? done.map(fuCardHTML).join("") : `<div class="empty">None yet.</div>`;

  // Red count on the tab + on the app icon (when installed and supported)
  $("fu-count").textContent = due.length;
  $("fu-count").classList.toggle("hidden", !due.length);
  try { if (navigator.setAppBadge) due.length ? navigator.setAppBadge(due.length) : navigator.clearAppBadge(); } catch (e) {}

  $("notif-btn").classList.toggle("hidden", !("Notification" in window) || Notification.permission === "granted");
}

$("tab-followups").addEventListener("click", (e) => {
  const id = (k) => e.target.closest(`[data-fu-${k}]`)?.dataset["fu" + k[0].toUpperCase() + k.slice(1)];
  const doneId = id("done"), undoId = id("undo"), calId = id("cal"), openId = id("open");
  const setDone = (aid, v) => {
    appointments = appointments.map((a) => (a.id === aid ? { ...a, followUpDone: v } : a));
    save(KEYS.appointments, appointments); renderFollowUps();
  };
  if (doneId) { setDone(doneId, true); toast("Follow-up done ✓"); }
  if (undoId) setDone(undoId, false);
  if (openId) openEditor(openId);
  if (calId) addToCalendar(appointments.find((a) => a.id === calId));
});

// Calendar file (.ics) with an alert at the follow-up time → real phone reminder even when the app is closed
function addToCalendar(a) {
  if (!a) return;
  const pad = (n) => String(n).padStart(2, "0");
  const fmt = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const icsText = (t) => String(t || "").replace(/[\\;,]/g, (m) => "\\" + m).replace(/\n/g, "\\n");
  const start = new Date(a.followUpAt);
  const end = new Date(start.getTime() + 15 * 60000);
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Squad Tracker//EN", "BEGIN:VEVENT",
    `UID:${a.id}-followup@squad-tracker`, `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`, `DTEND:${fmt(end)}`,
    `SUMMARY:${icsText("Follow up: " + a.customer)}`,
    `DESCRIPTION:${icsText((a.followUpNote || "Reconnect with the homeowner.") + (a.outcome ? " (" + a.outcome + ")" : ""))}`,
    a.address ? `LOCATION:${icsText(a.address)}` : "",
    "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT0M", `DESCRIPTION:${icsText("Follow up: " + a.customer)}`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].filter(Boolean).join("\r\n");
  saveFile(ics, `follow-up-${a.customer.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.ics`, "text/calendar", "Follow-up reminder");
}

// Pop-up notifications while the app is open (closed-app reminders come from the calendar)
$("notif-btn").addEventListener("click", async () => {
  if (!("Notification" in window)) return;
  const res = await Notification.requestPermission();
  toast(res === "granted" ? "Notifications on ✓" : "Notifications are blocked in your settings");
  renderFollowUps();
});

const NOTIFIED_KEY = "squadTracker.notified";
function checkDueNotifications() {
  const notified = load(NOTIFIED_KEY, []);
  const fresh = followUps().filter((a) => isDue(a) && !notified.includes(a.id + a.followUpAt));
  if (!fresh.length) return;
  if ("Notification" in window && Notification.permission === "granted") {
    fresh.forEach((a) => { try { new Notification("Follow up: " + a.customer, { body: a.followUpNote || "Time to reconnect with the homeowner.", icon: "icons/icon-192.png" }); } catch (e) {} });
  } else {
    toast(`You have ${fresh.length} follow-up${fresh.length === 1 ? "" : "s"} due. See the Follow-ups tab.`);
  }
  save(NOTIFIED_KEY, [...notified, ...fresh.map((a) => a.id + a.followUpAt)].slice(-500));
}
setInterval(() => { renderFollowUps(); checkDueNotifications(); }, 60000);

/* =====================================================================
   COACHING INSIGHTS (scores on sold vs no-sale appointments)
   ===================================================================== */
function stepAvg(list, i) {
  const vals = list.map((a) => a.scores && a.scores[i]).filter((v) => typeof v === "number");
  return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
}

function insightHTML(label, list) {
  const s = calcStats(list);
  const sold = list.filter((a) => a.outcome === "Sold");
  const lost = list.filter((a) => a.outcome === "No Sale");
  const rows = STEPS.map((name, i) => {
    const so = stepAvg(sold, i), lo = stepAvg(lost, i);
    return { i, name, so, lo, gap: so !== null && lo !== null ? so - lo : null };
  });
  const gaps = rows.filter((r) => r.gap !== null).sort((a, b) => b.gap - a.gap);
  const decider = gaps.length && gaps[0].gap > 0 ? gaps[0] : null;

  let html = `<div class="insight"><div class="name">${esc(label)}</div>`;
  if (s.weakest === null) return html + `<p class="muted">No scored appointments yet.</p></div>`;

  html += `<p>Needs work: <b>${s.weakest + 1}. ${esc(STEPS[s.weakest])}</b> (avg <b class="${scoreClass(s.stepAvgs[s.weakest])}">${fmtScore(s.stepAvgs[s.weakest])}</b>)</p>`;
  if (decider) {
    html += `<p>Deciding step: <b>${decider.i + 1}. ${esc(decider.name)}</b>. Scores <b class="good">${fmtScore(decider.so)}</b> when they sell vs <b class="low">${fmtScore(decider.lo)}</b> when they don't.</p>`;
  } else {
    html += `<p class="muted">Log at least one scored <b>Sold</b> and one scored <b>No Sale</b> to see which step decides the sale.</p>`;
  }
  const focus = decider && decider.gap >= 1 ? decider.i : s.weakest;
  html += `<div class="tip"><b>How you can help (${esc(STEPS[focus])}):</b> ${esc(COACHING_TIPS[focus] || "Role-play this step together.")}</div>`;
  if (gaps.length) {
    html += `<details><summary>Sold vs no-sale, every step</summary>
      <div class="table-wrap"><table>
        <thead><tr><th style="text-align:left">Step</th><th>Sold</th><th>No sale</th><th>Gap</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td style="text-align:left">${r.i + 1}. ${esc(r.name)}</td>
          <td class="${scoreClass(r.so)}">${fmtScore(r.so)}</td><td class="${scoreClass(r.lo)}">${fmtScore(r.lo)}</td>
          <td>${r.gap === null ? "–" : (r.gap > 0 ? "+" : "") + r.gap.toFixed(1)}</td></tr>`).join("")}</tbody>
      </table></div></details>`;
  }
  return html + `</div>`;
}

function renderInsights() {
  const people = [];
  if (appointments.length) people.push([(myName || "Me") + " (me)", appointments]);
  Object.keys(squad).sort((a, b) => a.localeCompare(b)).forEach((n) => people.push([n, squad[n].appointments]));
  $("insights").innerHTML = people.length
    ? people.map(([label, list]) => insightHTML(label, list)).join("")
    : `<div class="empty">No appointments yet. Log your own or import a teammate's file.</div>`;
}


/* =====================================================================
   STANDINGS — one ring per person: green = NIS, orange = canceled
   ===================================================================== */

// Retention = closed deals that did NOT cancel ÷ all closed deals
function retentionOf(list) {
  const closed = list.filter((a) => IS_CLOSED_DEAL(a.outcome));
  if (!closed.length) return null;
  return closed.filter((a) => a.outcome !== "Canceled").length / closed.length;
}

// Everyone in the squad: me + imported teammates
function squadPeople() {
  const people = [{ key: ME, label: myName || "Me", me: true, appointments }];
  Object.keys(squad).sort((a, b) => a.localeCompare(b))
    .forEach((n) => people.push({ key: n, label: n, me: false, appointments: squad[n].appointments || [] }));
  return people;
}

// Gross, NIS and retention for one person in a period.
// Lifetime also adds the "before the app" numbers typed in on the Squad tab.
function standingFor(person, p) {
  const list = inPeriod(person.appointments, p);
  const s = calcStats(list);
  let gross = s.gross, nis = s.nis, ret = retentionOf(list);
  const L = p === "lifetime" ? lifetime[person.key] : null;
  if (L) {
    gross += Number(L.gross) || 0;
    nis += Number(L.nis) || 0;
    if (ret === null && L.retention !== null && L.retention !== undefined) ret = L.retention / 100;
  }
  return { gross, nis, ret };
}

function shortMoney(n) {
  n = Number(n) || 0;
  if (Math.abs(n) >= 1000000) return "$" + (n / 1000000).toFixed(1).replace(/\.0$/, "") + "M";
  if (Math.abs(n) >= 1000) return "$" + (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  return "$" + Math.round(n);
}

function ringSVG(gross, nis, ret) {
  const r = 50, C = 2 * Math.PI * r;
  const share = gross > 0 ? Math.max(0, Math.min(1, nis / gross)) : 0;
  const base = gross > 0 ? "var(--cancel)" : "var(--border)";
  return `<svg viewBox="0 0 130 130" role="img" aria-label="Gross ${esc(shortMoney(gross))}, NIS ${esc(shortMoney(nis))}">
    <circle cx="65" cy="65" r="${r}" fill="none" stroke="${base}" stroke-width="12"/>
    ${share > 0 ? `<circle cx="65" cy="65" r="${r}" fill="none" stroke="var(--good)" stroke-width="12"
      stroke-dasharray="${(C * share).toFixed(2)} ${C.toFixed(2)}" transform="rotate(-90 65 65)"${share < 1 ? ' stroke-linecap="butt"' : ""}/>` : ""}
    <text x="65" y="53" text-anchor="middle" fill="var(--text)" font-size="17" font-weight="700">${esc(shortMoney(gross))}</text>
    <line x1="42" y1="60" x2="88" y2="60" stroke="var(--muted)" stroke-width="1"/>
    <text x="65" y="76" text-anchor="middle" fill="var(--good)" font-size="15" font-weight="700">${esc(shortMoney(nis))}</text>
    <text x="65" y="91" text-anchor="middle" fill="var(--muted)" font-size="9.5">${ret === null ? "– retention" : Math.round(ret * 100) + "% retention"}</text>
  </svg>`;
}

let stPeriod = load("squadTracker.standingsPeriod", "month");
if (!PERIODS[stPeriod]) stPeriod = "month";

$("st-period").addEventListener("click", (e) => {
  const b = e.target.closest("[data-period]");
  if (!b) return;
  stPeriod = b.dataset.period;
  save("squadTracker.standingsPeriod", stPeriod);
  renderStandings();
});

function renderStandings() {
  document.querySelectorAll("#st-period button").forEach((b) => b.classList.toggle("active", b.dataset.period === stPeriod));
  $("st-title").textContent = stPeriod === "lifetime" ? "Lifetime" : PERIODS[stPeriod].title;
  const rows = squadPeople().map((p) => ({ p, s: standingFor(p, stPeriod) }))
    .sort((a, b) => b.s.nis - a.s.nis || b.s.gross - a.s.gross);
  if (rows.length === 1 && !rows[0].s.gross && !Object.keys(squad).length) {
    $("st-grid").innerHTML = `<div class="empty">No sales yet. Log appointments, and import teammates' files on the Squad tab to see everyone here.</div>`;
    return;
  }
  $("st-grid").innerHTML = `<div class="ring-grid">${rows.map((r, i) => `
    <div class="ring-card">
      <div class="who"><span class="rank">#${i + 1}</span>${esc(r.p.label)}${r.p.me ? " (me)" : ""}</div>
      ${ringSVG(r.s.gross, r.s.nis, r.s.ret)}
    </div>`).join("")}</div>`;
}

/* =====================================================================
   GOALS — fill the bucket with NIS each month
   ===================================================================== */

// Monthly NIS goals. Change these numbers to change the goals.
const GOAL_LEADER = 80000;   // squad leader
const GOAL_MEMBER = 60000;   // squad members

let myRole = load("squadTracker.role", null);   // "leader" or "member" (only for me; teammates count as members). null = not picked yet

// Shows or hides leader-only things (the Manage Squad tab)
function applyRole() {
  const leader = myRole === "leader";
  $("manage-tab-btn").classList.toggle("hidden", !leader);
  if (!leader && !$("tab-manage").classList.contains("hidden")) document.querySelector('.tab-btn[data-tab="mine"]').click();
  $("welcome").classList.toggle("hidden", !!myRole);
}

$("welcome").addEventListener("click", (e) => {
  const b = e.target.closest("[data-role]");
  if (!b) return;
  myRole = b.dataset.role;
  save("squadTracker.role", myRole);
  applyRole();
  renderGoals();
});

$("role-row").addEventListener("click", (e) => {
  const b = e.target.closest("[data-role]");
  if (!b) return;
  myRole = b.dataset.role;
  save("squadTracker.role", myRole);
  applyRole();
  renderGoals();
});

let bucketCount = 0;
// Fills green up to the goal. Past the goal, gold starts filling from the bottom again
// (a full gold bucket = double the goal). Past double, purple fills a third time.
const BUCKET_COLORS = ["var(--good)", "#facc15", "#a78bfa"];
function bucketSVG(pct) {
  const id = "bk" + (bucketCount++);
  pct = Math.max(0, pct);
  const lap = Math.min(Math.floor(pct), BUCKET_COLORS.length - 1);       // how many times it's been filled
  const part = lap === BUCKET_COLORS.length - 1 ? Math.min(1, pct - lap) : pct - lap;
  const top = 30, bottom = 140, waterY = bottom - (bottom - top) * part;
  const body = "M20 30 L140 30 L124 140 L36 140 Z";
  const under = lap > 0 ? `<rect x="0" y="0" width="160" height="150" fill="${BUCKET_COLORS[lap - 1]}" clip-path="url(#${id})"/>` : "";
  return `<svg viewBox="0 0 160 150" role="img" aria-label="${Math.round(pct * 100)}% of goal">
    <path d="M30 32 Q80 -18 130 32" fill="none" stroke="var(--muted)" stroke-width="4"/>
    <defs><clipPath id="${id}"><path d="${body}"/></clipPath></defs>
    <path d="${body}" fill="var(--field)"/>
    ${under}
    <rect x="0" y="${waterY.toFixed(1)}" width="160" height="${(bottom - waterY + 1).toFixed(1)}" fill="${BUCKET_COLORS[lap]}" clip-path="url(#${id})"/>
    <path d="${body}" fill="none" stroke="var(--text)" stroke-width="4" stroke-linejoin="round"/>
    <rect x="14" y="24" width="132" height="10" rx="5" fill="var(--text)"/>
    <text x="80" y="98" text-anchor="middle" font-size="24" font-weight="800" fill="#fff" stroke="rgba(0,0,0,0.6)" stroke-width="4" paint-order="stroke">${Math.round(pct * 100)}%</text>
  </svg>`;
}

function renderGoals() {
  bucketCount = 0;
  const now = new Date();
  const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
  $("goal-title").textContent = `${now.toLocaleString([], { month: "long" })} NIS goal · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left`;
  $("goal-lead-amt").textContent = formatMoney(GOAL_LEADER);
  $("goal-mem-amt").textContent = formatMoney(GOAL_MEMBER);
  document.querySelectorAll("#role-row button").forEach((b) => b.classList.toggle("active", b.dataset.role === myRole));

  const card = (p, mine) => {
    const goal = p.me && myRole === "leader" ? GOAL_LEADER : GOAL_MEMBER;
    const nis = calcStats(inPeriod(p.appointments, "month")).nis;
    const pct = goal ? nis / goal : 0;
    const left = Math.max(0, goal - nis);
    const status = left === 0
      ? `<div class="hit">Goal hit! +${formatMoney(nis - goal) || "$0"} over</div>`
      : `<div class="muted">${formatMoney(left)} to go${mine ? ` · about ${formatMoney(left / daysLeft)}/day` : ""}</div>`;
    return `<div class="bucket-card${mine ? " mine" : ""}">
      <div class="who">${esc(p.label)}${p.me ? " (me)" : ""}</div>
      ${bucketSVG(pct)}
      <div class="amt">${formatMoney(nis) || "$0"}</div>
      <div class="muted">of ${formatMoney(goal)}</div>
      ${status}
    </div>`;
  };
  const people = squadPeople();
  applyRole();
  $("goal-mine").innerHTML = card(people[0], true);
  $("goal-squad").innerHTML = people.slice(1).map((p) => card(p, false)).join("");
}

function renderAll() {
  renderMine();
  renderSquad();
  renderInsights();
  renderFollowUps();
  renderBackupStatus();
}
renderAll();
checkDueNotifications();

// Offline support + installable app (only works once the app is online, e.g. GitHub Pages)
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
