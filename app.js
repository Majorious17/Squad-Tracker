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

// Stats you enter for a date range (Import tab → "Entered stats"), typed in or uploaded from a CSV file.
// These are for history from BEFORE your squad logged appointments in the app, and they count in every stat.
//   key     = how it's saved            label   = what you see
//   type    = "num" count, "pct" percent, "money" dollars
//   csv     = column name in the upload file (the template uses this order)
//   example = value used in the downloadable template
const RANGE_FIELDS = [
  { key: "appts",     label: "Appts ran",   type: "num",   csv: "appts_ran",     example: "40" },
  { key: "pitch",     label: "Pitch rate",  type: "pct",   csv: "pitch_pct",     example: "85%" },
  { key: "close",     label: "Close rate",  type: "pct",   csv: "close_pct",     example: "35%" },
  { key: "retention", label: "Retention",   type: "pct",   csv: "retention_pct", example: "90%" },
  { key: "gross",     label: "Gross sales", type: "money", csv: "gross",         example: "$120,000" },
  { key: "nis",       label: "NIS",         type: "money", csv: "nis",           example: "$108,000" },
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
  lifetime: "squadTracker.lifetime",     // old format (no dates). Read once and converted into `ranges`.
  ranges: "squadTracker.statRanges",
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
const ME = "__me__";                              // key used for MY entered stats
let squad = load(KEYS.squad, {});                 // { "Teammate Name": { name, exportedAt, appointments: [...] } }

// Entered stats: { "__me__" or "Teammate Name": [ { id, start, end, appts, pitch, close, retention, gross, nis } ] }
// start / end are "YYYY-MM-DD". An entry with no dates is "All-time before app" (counts only in Lifetime views).
let ranges = load(KEYS.ranges, null);
if (!ranges || typeof ranges !== "object") {
  // First run of this version: turn the old lifetime stats into "All-time before app" entries.
  // The old saved data is left as it was.
  ranges = convertOldLifetime(load(KEYS.lifetime, {}));
  save(KEYS.ranges, ranges);
} else {
  ranges = cleanAllRanges(ranges);
}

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

// Stats from logged appointments only. To include entered stats for a date range, use personStats().
function calcStats(list) {
  const counted = list.filter((a) => COUNTS_TOWARD_CLOSE_RATE(a.outcome));
  const sumAmt = (arr) => arr.reduce((s, a) => s + (Number(a.amount) || 0), 0);
  const sold = list.filter((a) => IS_CLOSED_DEAL(a.outcome));          // every closed deal, canceled or not
  const canceled = list.filter((a) => a.outcome === "Canceled");
  const gross = sumAmt(sold);                                          // all closed deals
  const nis = sumAmt(sold) - sumAmt(canceled);                         // minus canceled documents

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
    total: list.length,
    sold: sold.length,
    closeRate: counted.length ? sold.length / counted.length : null,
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
  lifetime: { title: "Lifetime",      since: () => null },
};

// The dates a view covers, used for entered ranges: a range counts in a view only if it fits completely inside.
// Week = Monday–Sunday, Month = 1st–last day, 3 Months = 90 days ago through the end of this month, Lifetime = everything.
function periodWindow(p) {
  if (p === "lifetime") return null;
  const now = new Date();
  const from = PERIODS[p].since();
  let to;
  if (p === "week") { to = new Date(from); to.setDate(to.getDate() + 6); }
  else to = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return { from: ymd(from), to: ymd(to) };
}

/* ---------- Combining logged appointments with entered stats ---------- */

// Is this logged appointment on a date covered by one of these entered ranges?
function coveredByRange(rs, a) {
  const d = String(a.datetime || "").slice(0, 10);
  return !!d && rs.some((r) => r.start && d >= r.start && d <= r.end);
}

// Logged appointments → one "part" of a total
function loggedPart(list) {
  const s = calcStats(list);
  const pitched = list.filter((a) => COUNTS_TOWARD_CLOSE_RATE(a.outcome)).length;
  return {
    appts: list.length, sold: s.sold, canceled: s.canceled, gross: s.gross, nis: s.nis,
    close: s.closeRate, pitch: list.length ? pitched / list.length : null, retention: retentionOf(list),
  };
}

// One entered range → one "part". Sold = appts × close rate; canceled = sold × (1 − retention).
function rangePart(r) {
  const appts = r.appts || 0;
  const close = r.close === null ? null : r.close / 100;
  const retention = r.retention === null ? null : r.retention / 100;
  const sold = close === null ? 0 : Math.round(appts * close);
  return {
    appts, sold, canceled: retention === null ? 0 : Math.round(sold * (1 - retention)),
    gross: r.gross || 0, nis: r.nis || 0,
    close, pitch: r.pitch === null ? null : r.pitch / 100, retention, entered: true,
  };
}

// Add parts together. Counts and dollars add up; rates are averages weighted by appts ran.
function combineParts(parts) {
  const sum = (k) => parts.reduce((t, x) => t + (x[k] || 0), 0);
  const wavg = (k) => {
    const known = parts.filter((x) => x[k] !== null && x[k] !== undefined);
    if (!known.length) return null;
    const w = known.reduce((t, x) => t + x.appts, 0);
    return w ? known.reduce((t, x) => t + x[k] * x.appts, 0) / w : known.reduce((t, x) => t + x[k], 0) / known.length;
  };
  return {
    total: sum("appts"), sold: sum("sold"), canceled: sum("canceled"), gross: sum("gross"), nis: sum("nis"),
    closeRate: wavg("close"), pitchRate: wavg("pitch"), retention: wavg("retention"),
    hasEntered: parts.some((x) => x.entered),
  };
}

// Everything for one person in one view: logged appointments + entered ranges.
// Logged appointments on dates covered by an entered range that counts in this view are left out of the
// totals (the range wins, so nothing is counted twice). If the range is left out of this view, they count
// as normal. Step scores and weakest step come only from logged appointments (all of them).
function personStats(key, appts, p) {
  const rs = ranges[key] || [];
  const win = periodWindow(p);
  const inView = inPeriod(appts || [], p);
  const entered = [], leftOut = [];
  rs.forEach((r) => {
    if (!win) { entered.push(r); return; }
    if (!r.start) return;                                  // "All-time before app" only counts in Lifetime
    if (r.start >= win.from && r.end <= win.to) entered.push(r);
    else if (r.start <= win.to && r.end >= win.from) leftOut.push(r);   // only partly inside this view
  });
  const logged = inView.filter((a) => !coveredByRange(entered, a));
  const scores = calcStats(inView);
  const parts = [loggedPart(logged), ...entered.map(rangePart)];
  return { ...combineParts(parts), stepAvgs: scores.stepAvgs, weakest: scores.weakest,
    parts, entered, leftOut, ignored: inView.length - logged.length };
}

// Small notes under a number: which entered stats it includes, and which were left out of this view
function enteredNotesHTML(st, whose) {
  const w = whose ? esc(whose) + " " : "";
  let h = "";
  if (st.entered.length) h += `<div class="entered-note">Includes ${w}entered stats: ${st.entered.map((r) => esc(rangeLabel(r))).join(", ")}</div>`;
  if (st.leftOut.length) h += `<div class="entered-note">Not counted here (only partly inside this view): ${w}${st.leftOut.map((r) => esc(rangeLabel(r))).join(", ")}</div>`;
  if (st.ignored) h += `<div class="entered-note">${st.ignored} logged appointment${st.ignored === 1 ? " is" : "s are"} inside entered date ranges, so the entered totals are used for those dates.</div>`;
  return h;
}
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
  $("tracked-title").textContent = PERIODS[period].title;
  $("step-avg-title").textContent = "My average score per step · " + PERIODS[period].title.toLowerCase();
  const s = personStats(ME, appointments, period);   // logged appointments + my entered stats

  // Stat tiles (a * means the number includes entered stats)
  const star = s.hasEntered ? `<span class="entered-mark" title="Includes entered stats">*</span>` : "";
  const tile = (num, label) => `<div class="stat"><div class="num">${num}</div><div class="label">${label}${star}</div></div>`;
  $("my-stats").innerHTML =
    tile(s.total, "Appointments") +
    tile(s.sold, "Sold") +
    tile(fmtPct(s.closeRate), "Close rate") +
    tile(s.canceled, "Canceled") +
    tile(formatMoney(s.gross) || "$0", "Gross sales") +
    tile(formatMoney(s.nis) || "$0", "NIS") +
    tile(fmtPct(s.pitchRate), "Pitch rate") +
    tile(fmtPct(s.retention), "Retention");
  $("my-stats-note").innerHTML = (s.hasEntered ? `<div class="entered-note">* Includes entered stats. Sold and canceled for entered ranges are worked out from appts × close rate and retention.</div>` : "") +
    enteredNotesHTML(s);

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
  const myRanges = ranges[ME] || [];
  if (!appointments.length && !myRanges.length) { toast("You don't have any appointments or entered stats to share yet"); return; }

  // Older versions of the app only read `lifetime`, so the all-time entry goes there too
  const allTime = myRanges.find((r) => !r.start);
  const data = {
    app: "squad-tracker",      // used to check the file when importing
    version: 2,
    name: myName,
    exportedAt: new Date().toISOString(),
    stepNames: STEPS,
    appointments,
    ranges: myRanges,
    lifetime: allTime ? Object.fromEntries(RANGE_FIELDS.map((f) => [f.key, allTime[f.key]])) : null,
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
      // Their entered stats replace any we had for them (newer app: `ranges`; older app: `lifetime`, no dates)
      let theirs = [];
      if (Array.isArray(data.ranges)) theirs = cleanRangeList(data.ranges);
      else if (data.lifetime) { const r = lifetimeToRange(data.lifetime); if (r) theirs = [r]; }
      if (theirs.length) ranges[name] = theirs;
      imported.push(name);
    } catch (err) {
      failed.push(file.name);
    }
  }

  save(KEYS.squad, squad);
  save(KEYS.ranges, ranges);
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
  // Everyone in the summary: me first (if I have data), then teammates (imported or with entered stats)
  const people = [];
  if (appointments.length || (ranges[ME] || []).length) people.push({ key: ME, label: (myName || "Me") + " (me)", appointments });
  teammateNames().forEach((n) => people.push({ key: n, label: n, appointments: (squad[n] && squad[n].appointments) || [] }));

  // Summary (lifetime: logged appointments + entered stats)
  if (!people.length) {
    $("squad-summary").innerHTML = `<div class="empty">No data yet. Add your own appointments or import a teammate's file.</div>`;
  } else {
    const rows = people.map((p) => ({ label: p.label, s: personStats(p.key, p.appointments, "lifetime") }));
    const teamScores = calcStats(people.flatMap((p) => p.appointments));
    const team = { ...combineParts(rows.flatMap((r) => r.s.parts)), stepAvgs: teamScores.stepAvgs, weakest: teamScores.weakest };

    // One block per person: name / appts / close on top, step scores in two rows of 5, then weakest step
    const personHTML = (label, s, cls = "") => `
      <div class="sum-person ${cls}">
        <div class="sum-head">
          <span class="sum-name">${esc(label)}</span>
          <span class="sum-nums">${s.total} appts · ${fmtPct(s.closeRate)} close${s.hasEntered ? `<span class="entered-mark" title="Includes entered stats">*</span>` : ""}</span>
        </div>
        <div class="sum-steps">
          ${s.stepAvgs.map((v, i) => `<div class="sum-step" title="${esc(STEPS[i])}"><span class="sum-step-n">S${i + 1}</span><b class="${scoreClass(v)}">${fmtScore(v)}</b></div>`).join("")}
        </div>
        <div class="sum-weak">Weakest step: ${s.weakest === null ? "–" : `<span class="low"><b>${s.weakest + 1}</b></span> ${esc(STEPS[s.weakest])}`}</div>
      </div>`;

    $("squad-summary").innerHTML = `
      ${rows.map((r) => personHTML(r.label, r.s)).join("")}
      ${people.length > 1 ? personHTML("Team average", team, "team") : ""}
      ${rows.some((r) => r.s.hasEntered) ? `<div class="entered-note" style="margin-bottom:8px">* Appts and close rate include entered stats. Step scores come only from logged appointments.</div>` : ""}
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

  renderRanges();
  if (typeof renderInsights === "function") renderInsights();
  renderSquadList();
  renderStandings();   // standings + goals use the same people, so refresh them too
  renderGoals();
}

/* ---------- Entered stats for date ranges (history from before the app) ---------- */

// Everyone who isn't me: imported teammates + anyone with entered stats
function teammateNames() {
  const set = new Set(Object.keys(squad));
  Object.keys(ranges).forEach((n) => { if (n !== ME && (ranges[n] || []).length) set.add(n); });
  return [...set].sort((a, b) => a.localeCompare(b));
}
function personLabel(key) { return key === ME ? (myName || "Me") + " (me)" : key; }
function personPossessive(key) { return key === ME ? "your" : key + "'s"; }

// A typed or uploaded name → the key it's saved under ("me" or my own name = me; same teammate ignoring capitals)
function matchPerson(name) {
  const n = String(name || "").trim();
  const low = n.toLowerCase();
  if (low === "me" || (myName && low === myName.toLowerCase())) return ME;
  const all = new Set([...Object.keys(squad), ...Object.keys(ranges)]);
  all.delete(ME);
  return [...all].find((k) => k.toLowerCase() === low) || n;
}

// ---- Dates ----
function isYmd(s) { return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s); }
function ymd(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function ymdToDate(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
function rangeLabel(r) {
  if (!r.start) return "All-time before app";
  const a = ymdToDate(r.start), b = ymdToDate(r.end);
  const f = (d, yr) => d.toLocaleDateString([], { month: "short", day: "numeric", ...(yr ? { year: "numeric" } : {}) });
  return `${f(a, a.getFullYear() !== b.getFullYear())} – ${f(b, true)}`;
}
function sortRanges(list) {
  return [...list].sort((a, b) => (!a.start ? -1 : !b.start ? 1 : a.start.localeCompare(b.start)));
}

// ---- Cleaning / converting saved data ----

// Old lifetime stats (one set of numbers per person, no dates). Also handles the very old appts/sold/revenue format.
function cleanLifetime(l) {
  if (!l) return null;
  if (l.sold !== undefined && l.close === undefined) {
    l = { appts: l.appts, close: l.appts ? (l.sold / l.appts) * 100 : null, gross: l.revenue };
  }
  const out = {};
  let any = false;
  RANGE_FIELDS.forEach((f) => {
    const v = l[f.key];
    if (v === null || v === undefined || v === "" || isNaN(Number(v))) { out[f.key] = null; return; }
    out[f.key] = Math.max(0, Number(v));
    any = true;
  });
  return any ? out : null;
}
// Old lifetime stats → an "All-time before app" entry
function lifetimeToRange(l) {
  const cl = cleanLifetime(l);
  if (!cl) return null;
  const r = { id: newId(), start: "", end: "" };
  RANGE_FIELDS.forEach((f) => { r[f.key] = cl[f.key]; });
  return r;
}
function convertOldLifetime(old) {
  const out = {};
  Object.keys(old || {}).forEach((k) => { const r = lifetimeToRange(old[k]); if (r) out[k] = [r]; });
  return out;
}
// Keep only valid fields of one entry; null if it's unusable
function cleanRange(r) {
  if (!r || typeof r !== "object") return null;
  const start = isYmd(r.start) ? r.start : "", end = isYmd(r.end) ? r.end : "";
  if (!!start !== !!end || (start && start > end)) return null;
  const out = { id: String(r.id || newId()), start, end };
  let any = false;
  RANGE_FIELDS.forEach((f) => {
    const v = r[f.key];
    const n = Number(v);
    if (v === null || v === undefined || v === "" || !isFinite(n) || n < 0 || (f.type === "pct" && n > 100)) { out[f.key] = null; return; }
    out[f.key] = n;
    any = true;
  });
  return any ? out : null;
}
function cleanRangeList(list) { return Array.isArray(list) ? list.map(cleanRange).filter(Boolean) : []; }
function cleanAllRanges(obj) {
  const out = {};
  Object.keys(obj || {}).forEach((k) => { const l = cleanRangeList(obj[k]); if (l.length) out[k] = l; });
  return out;
}

function fmtField(f, v) {
  if (v === null || v === undefined) return "–";
  if (f.type === "pct") return (Math.round(v * 10) / 10) + "%";
  if (f.type === "money") return formatMoney(v) || "$0";
  return Math.round(v).toLocaleString();
}
function rangeSummary(r) {
  return RANGE_FIELDS.filter((f) => r[f.key] !== null).map((f) => `${f.label}: ${fmtField(f, r[f.key])}`).join(" · ");
}

// ---- Checks ----

// Why this entry can't be saved for this person (or null if it's fine).
// `ignoreId` = the entry being edited; `extra` = more entries to check against (rows earlier in an uploaded file).
function rangeProblem(key, r, ignoreId, extra) {
  if (!!r.start !== !!r.end) return "Enter both a start and an end date, or leave both blank for an all-time entry.";
  if (r.start && r.start > r.end) return "The end date is before the start date.";
  const others = [...(ranges[key] || []), ...((extra && extra[key]) || [])].filter((x) => x.id !== ignoreId);
  if (!r.start) {
    return others.some((x) => !x.start)
      ? `${key === ME ? "You already have" : key + " already has"} an "All-time before app" entry. Edit that one instead.` : null;
  }
  const hit = others.find((x) => x.start && x.start <= r.end && r.start <= x.end);
  return hit
    ? `These dates overlap ${personPossessive(key)} ${rangeLabel(hit)} entry. Ranges for the same person can't overlap. Change the dates, or edit that entry instead.`
    : null;
}

// How many logged appointments this person has inside the entry's dates
function loggedInRange(key, r) {
  if (!r.start) return 0;
  const list = key === ME ? appointments : (squad[key] && squad[key].appointments) || [];
  return list.filter((a) => { const d = String(a.datetime || "").slice(0, 10); return d && d >= r.start && d <= r.end; }).length;
}
function loggedWarning(n) {
  return `You have ${n} logged appointment${n === 1 ? "" : "s"} in this range. ${n === 1 ? "It" : "These"} will be ignored for these dates and the entered totals used instead.`;
}

// ---- The form ----
let editingRange = null;   // { key, id } while editing an entry

$("life-fields").innerHTML = RANGE_FIELDS.map((f) => `
  <label class="field">
    ${esc(f.label)}${f.type === "pct" ? " (%)" : f.type === "money" ? " ($)" : ""}
    <input type="number" id="life-${f.key}" inputmode="decimal" min="0" step="any" placeholder="${f.type === "pct" ? "e.g. 35" : "0"}">
  </label>`).join("");

function fillRangeForm(r) {
  $("range-start").value = r ? r.start : "";
  $("range-end").value = r ? r.end : "";
  RANGE_FIELDS.forEach((f) => { $("life-" + f.key).value = r && r[f.key] !== null ? r[f.key] : ""; });
  $("life-msg").textContent = "";
}

function renderRanges() {
  const who = $("life-who");
  const current = editingRange ? editingRange.key : who.value;
  const names = teammateNames();
  who.innerHTML = `<option value="${ME}">Me${myName ? " (" + esc(myName) + ")" : ""}</option>` +
    names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("") +
    `<option value="__new__">+ Add someone new</option>`;
  who.value = [ME, "__new__", ...names].includes(current) ? current : ME;
  who.disabled = !!editingRange;
  $("life-name-wrap").classList.toggle("hidden", who.value !== "__new__");
  $("life-save").textContent = editingRange ? "Update entry" : "Save entry";
  $("life-cancel").classList.toggle("hidden", !editingRange);

  const keys = Object.keys(ranges).filter((k) => (ranges[k] || []).length)
    .sort((a, b) => (a === ME ? -1 : b === ME ? 1 : a.localeCompare(b)));
  $("life-list").innerHTML = keys.length ? keys.map((k) => `
    <div class="range-person">
      <div class="range-person-name">${esc(personLabel(k))}</div>
      ${sortRanges(ranges[k]).map((r) => `
        <div class="person-row${editingRange && editingRange.id === r.id ? " editing" : ""}">
          <div>
            <b>${esc(rangeLabel(r))}</b>
            <div class="muted">${esc(rangeSummary(r))}</div>
          </div>
          <div class="row-btns">
            <button class="small-btn neutral" data-range-edit="${esc(r.id)}" data-key="${esc(k)}">Edit</button>
            <button class="small-btn" data-range-del="${esc(r.id)}" data-key="${esc(k)}">Delete</button>
          </div>
        </div>`).join("")}
    </div>`).join("") : `<p class="muted" style="margin:12px 0 0">No entered stats yet.</p>`;
}

function stopEditingRange() {
  editingRange = null;
  fillRangeForm(null);
  renderRanges();
}

$("life-who").addEventListener("change", () => {
  $("life-name-wrap").classList.toggle("hidden", $("life-who").value !== "__new__");
});
$("life-cancel").addEventListener("click", stopEditingRange);

$("life-save").addEventListener("click", () => {
  const msg = (t) => { $("life-msg").textContent = t; };
  let key = editingRange ? editingRange.key : $("life-who").value;
  if (key === "__new__") {
    const typed = $("life-name").value.trim();
    if (!typed) { msg("Enter the teammate's name."); $("life-name").focus(); return; }
    key = matchPerson(typed);
  }
  const entry = { id: editingRange ? editingRange.id : newId(), start: $("range-start").value, end: $("range-end").value };
  for (const f of RANGE_FIELDS) {
    const raw = $("life-" + f.key).value;
    if (raw !== "" && (!isFinite(Number(raw)) || Number(raw) < 0)) { msg(`${f.label} must be a number.`); return; }
    if (f.type === "pct" && Number(raw) > 100) { msg(`${f.label} can't be over 100%.`); return; }
    entry[f.key] = raw;
  }
  const problem = rangeProblem(key, entry, entry.id);
  if (problem) { msg(problem); return; }
  const r = cleanRange(entry);
  if (!r) { msg("Enter at least one number."); return; }
  const n = loggedInRange(key, r);
  if (n && !confirm(loggedWarning(n) + "\n\nSave anyway?")) return;

  const list = (ranges[key] || []).filter((x) => x.id !== r.id);
  ranges[key] = [...list, r];
  save(KEYS.ranges, ranges);
  const wasEditing = !!editingRange;
  editingRange = null;
  fillRangeForm(null);
  $("life-name").value = "";
  renderAll();
  $("life-who").value = key;
  toast(wasEditing ? "Entry updated ✓" : "Entry saved ✓");
});

$("life-list").addEventListener("click", (e) => {
  const ed = e.target.closest("[data-range-edit]");
  const del = e.target.closest("[data-range-del]");
  if (ed) {
    const r = (ranges[ed.dataset.key] || []).find((x) => x.id === ed.dataset.rangeEdit);
    if (!r) return;
    editingRange = { key: ed.dataset.key, id: r.id };
    fillRangeForm(r);
    renderRanges();
    $("life-who").scrollIntoView({ behavior: "smooth", block: "center" });
  } else if (del) {
    const key = del.dataset.key;
    const r = (ranges[key] || []).find((x) => x.id === del.dataset.rangeDel);
    if (!r || !confirm(`Delete ${personPossessive(key)} ${rangeLabel(r)} entry?`)) return;
    ranges[key] = ranges[key].filter((x) => x.id !== r.id);
    if (!ranges[key].length) delete ranges[key];
    save(KEYS.ranges, ranges);
    if (editingRange && editingRange.id === r.id) { editingRange = null; fillRangeForm(null); }
    renderAll();
  }
});

// ---- Upload from a CSV file ----
const CSV_COLUMNS = ["name", "start_date", "end_date", ...RANGE_FIELDS.map((f) => f.csv)];
$("csv-cols").textContent = CSV_COLUMNS.join(", ");

// Split CSV text into rows of cells (handles "quoted, cells" and "" inside quotes)
function parseCSV(text) {
  text = String(text).replace(/^﻿/, "");
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}
// "2026-12-01" or "12/1/2026" → "2026-12-01". "" stays "" (blank). Anything else → null.
function parseDateCell(s) {
  s = String(s || "").trim();
  if (!s) return "";
  let y, m, d, mt;
  if ((mt = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [y, m, d] = [+mt[1], +mt[2], +mt[3]];
  else if ((mt = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/))) [m, d, y] = [+mt[1], +mt[2], mt[3].length === 2 ? 2000 + +mt[3] : +mt[3]];
  else return null;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? ymd(dt) : null;
}
// "$1,200", "35%", " 40 " → number. Blank → null. Not a number → NaN.
function parseNumCell(s) {
  s = String(s || "").replace(/[$,%\s]/g, "");
  if (!s) return null;
  return /^\d*\.?\d+$/.test(s) ? Number(s) : NaN;
}

let csvPending = null;   // rows waiting for "Import"

function buildCsvPreview(text) {
  const rows = parseCSV(text).filter((r) => r.some((c) => c.trim() !== ""));
  if (!rows.length) return { error: "The file is empty." };
  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, "_"));
  const idx = {};
  CSV_COLUMNS.forEach((c) => { idx[c] = header.indexOf(c); });
  const missing = CSV_COLUMNS.filter((c) => idx[c] < 0);
  if (idx.name < 0 || idx.start_date < 0 || idx.end_date < 0) {
    return { error: `Couldn't find the column${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}. The first row must be the column names. Download the template to see the layout.` };
  }
  const good = [], bad = [], extra = {};
  rows.slice(1).forEach((cells, n) => {
    const rowNo = n + 2;   // row 1 is the header
    const cell = (c) => (idx[c] >= 0 ? String(cells[idx[c]] ?? "").trim() : "");
    const skip = (why) => bad.push({ rowNo, name: cell("name"), why });
    const name = cell("name");
    if (!name) return skip("no name");
    const key = matchPerson(name);
    const start = parseDateCell(cell("start_date")), end = parseDateCell(cell("end_date"));
    if (start === null) return skip(`start date "${cell("start_date")}" isn't a date (use YYYY-MM-DD or MM/DD/YYYY)`);
    if (end === null) return skip(`end date "${cell("end_date")}" isn't a date (use YYYY-MM-DD or MM/DD/YYYY)`);
    const r = { id: newId(), start, end };
    for (const f of RANGE_FIELDS) {
      const v = parseNumCell(cell(f.csv));
      if (Number.isNaN(v)) return skip(`${f.label} "${cell(f.csv)}" isn't a number`);
      if (f.type === "pct" && v > 100) return skip(`${f.label} is over 100%`);
      r[f.key] = v;
    }
    if (RANGE_FIELDS.every((f) => r[f.key] === null)) return skip("no numbers filled in");
    const problem = rangeProblem(key, r, null, extra);
    if (problem) return skip(problem);
    (extra[key] = extra[key] || []).push(r);
    good.push({ rowNo, key, r, logged: loggedInRange(key, r) });
  });
  return { good, bad, missing };
}

function renderCsvPreview(p) {
  if (!p) { $("csv-preview").innerHTML = ""; return; }
  if (p.error) { $("csv-preview").innerHTML = `<div class="csv-preview"><p class="form-msg" style="margin:0">${esc(p.error)}</p></div>`; return; }
  const people = [...new Set(p.good.map((g) => g.key))];
  const logged = p.good.reduce((t, g) => t + g.logged, 0);
  $("csv-preview").innerHTML = `
    <div class="csv-preview">
      <b>${p.good.length} row${p.good.length === 1 ? "" : "s"} ready for ${people.length} ${people.length === 1 ? "person" : "people"}</b>${people.length ? ": " + people.map((k) => esc(personLabel(k))).join(", ") : ""}
      ${p.missing.length ? `<p class="muted" style="margin:6px 0 0">Columns not in the file (left blank): ${esc(p.missing.join(", "))}</p>` : ""}
      ${p.good.map((g) => `
        <div class="person-row">
          <div>
            <b>${esc(personLabel(g.key))} · ${esc(rangeLabel(g.r))}</b>
            <div class="muted">${esc(rangeSummary(g.r))}</div>
            ${g.logged ? `<div class="entered-note warn">${esc(loggedWarning(g.logged))}</div>` : ""}
          </div>
        </div>`).join("")}
      ${p.bad.length ? `
        <p style="margin:12px 0 4px"><b>Skipped ${p.bad.length} row${p.bad.length === 1 ? "" : "s"}</b></p>
        ${p.bad.map((b) => `<div class="muted">Row ${b.rowNo}${b.name ? " (" + esc(b.name) + ")" : ""}: ${esc(b.why)}</div>`).join("")}` : ""}
      ${logged ? `<p class="entered-note warn" style="margin-top:10px">${logged} logged appointment${logged === 1 ? "" : "s"} fall inside these ranges and will be ignored for those dates.</p>` : ""}
      <div class="two-col" style="margin-top:12px">
        <button class="btn" id="csv-import-btn"${p.good.length ? "" : " disabled"}>Import ${p.good.length} row${p.good.length === 1 ? "" : "s"}</button>
        <button class="btn secondary" id="csv-cancel-btn">Cancel</button>
      </div>
    </div>`;
}

$("csv-upload-btn").addEventListener("click", () => $("csv-input").click());
$("csv-input").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    csvPending = buildCsvPreview(await file.text());
  } catch (err) {
    csvPending = { error: "Couldn't read that file. Save it from Excel as CSV and try again." };
  }
  renderCsvPreview(csvPending);
});
$("csv-preview").addEventListener("click", (e) => {
  if (e.target.closest("#csv-cancel-btn")) { csvPending = null; renderCsvPreview(null); return; }
  if (!e.target.closest("#csv-import-btn") || !csvPending || !csvPending.good) return;
  csvPending.good.forEach((g) => { ranges[g.key] = [...(ranges[g.key] || []), g.r]; });
  save(KEYS.ranges, ranges);
  const n = csvPending.good.length;
  csvPending = null;
  renderCsvPreview(null);
  renderAll();
  toast(`Imported ${n} entr${n === 1 ? "y" : "ies"} ✓`);
});

$("csv-template-btn").addEventListener("click", () => {
  const q = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const example = ["Jordan Smith", "2026-11-01", "2026-11-30", ...RANGE_FIELDS.map((f) => f.example)];
  const csv = CSV_COLUMNS.join(",") + "\r\n" + example.map(q).join(",") + "\r\n";
  saveFile(csv, "squad-stats-template.csv", "text/csv", "Stats upload template");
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
  const hasRanges = (ranges[name] || []).length;
  if (!confirm(`Remove ${name}'s results${hasRanges ? " and entered stats" : ""} from this device?`)) return;
  delete squad[name];
  delete ranges[name];
  save(KEYS.squad, squad);
  save(KEYS.ranges, ranges);
  renderAll();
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
    myName, appointments, squad, ranges, period,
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
    squad = data.squad || {};
    // Newer backups have `ranges`; older ones have `lifetime` (no dates) → convert
    ranges = data.ranges ? cleanAllRanges(data.ranges) : convertOldLifetime(data.lifetime);
    if (PERIODS[data.period]) period = data.period;
    save(KEYS.appointments, appointments); save(KEYS.myName, myName); save(KEYS.squad, squad);
    save(KEYS.ranges, ranges); save("squadTracker.period", period);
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

// Everyone in the squad: me + teammates (imported, or with entered stats)
function squadPeople() {
  const people = [{ key: ME, label: myName || "Me", me: true, appointments }];
  teammateNames().forEach((n) => people.push({ key: n, label: n, me: false, appointments: (squad[n] && squad[n].appointments) || [] }));
  return people;
}

// Gross, NIS and retention for one person in a period (logged appointments + entered stats)
function standingFor(person, p) {
  const st = personStats(person.key, person.appointments, p);
  return { gross: st.gross, nis: st.nis, ret: st.retention, st };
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
  const leftOut = rows.filter((r) => r.s.st.leftOut.length)
    .map((r) => `${r.p.me ? "your" : esc(r.p.label) + "'s"} ${r.s.st.leftOut.map((x) => esc(rangeLabel(x))).join(", ")}`);
  $("st-note").innerHTML = leftOut.length
    ? `<div class="entered-note">Entered stats not counted here (only partly inside this view): ${leftOut.join("; ")}</div>` : "";
  if (rows.length === 1 && !rows[0].s.gross && !teammateNames().length) {
    $("st-grid").innerHTML = `<div class="empty">No sales yet. Log appointments, and import teammates' files on the Squad tab to see everyone here.</div>`;
    return;
  }
  $("st-grid").innerHTML = `<div class="ring-grid">${rows.map((r, i) => `
    <div class="ring-card">
      <div class="who"><span class="rank">#${i + 1}</span>${esc(r.p.label)}${r.p.me ? " (me)" : ""}</div>
      ${ringSVG(r.s.gross, r.s.nis, r.s.ret)}
      ${r.s.st.hasEntered ? `<div class="entered-note">includes entered stats</div>` : ""}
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
    const st = personStats(p.key, p.appointments, "month");   // logged + entered stats for this month
    const nis = st.nis;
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
      ${st.hasEntered ? `<div class="entered-note">includes entered stats</div>` : ""}
      ${st.leftOut.length ? `<div class="entered-note">Not counted (only partly this month): ${st.leftOut.map((x) => esc(rangeLabel(x))).join(", ")}</div>` : ""}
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
