const KEY = "together_expenses_v1",
  BACKUP_KEY = "together_last_backup";
const EXPENSE_KINDS = {
  A_SPLIT: "Paid by A · split equally",
  N_SPLIT: "Paid by N · split equally",
  A_TREAT: "A's treat",
  N_TREAT: "N's treat",
};
const PAY_KINDS = { A_PAY: "A paid N", N_PAY: "N paid A" };
const LABELS = { ...EXPENSE_KINDS, ...PAY_KINDS };
// How each kind moves the balance. Positive balance = N owes A.
const EFFECT = {
  A_SPLIT: 0.5,
  N_SPLIT: -0.5,
  A_TREAT: 0,
  N_TREAT: 0,
  A_PAY: 1,
  N_PAY: -1,
};

const $ = (id) => document.getElementById(id);
const money = (n) => {
  const value = Math.round(Number(n || 0) * 100) / 100;
  return (
    "₹" +
    value.toLocaleString("en-IN", {
      minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
      maximumFractionDigits: 2,
    })
  );
};
const safe = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );
const month = (d) => String(d).slice(0, 7);
const isPay = (e) => e.kind in PAY_KINDS;
const sum = (list) => list.reduce((s, e) => s + e.amount, 0);
const showDate = (d, opts) =>
  new Date(d + "T12:00:00").toLocaleDateString("en-IN", opts);
// Local calendar date. toISOString() would give the UTC date, which is yesterday until 5:30 am in India.
const today = () => {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
};
// The first version saved the kind label as the description when it was left blank.
const describe = (e) =>
  Object.values(LABELS).includes(e.description) ? "" : e.description || "";

let loadFailed = false;
let expenses = load(),
  editingId = null,
  activeFilter = "ALL",
  undoList = null,
  toastTimer;

function clean(list) {
  if (!Array.isArray(list)) throw new Error("not a list");
  return list.map((e) => {
    const amount = Number(e && e.amount);
    if (
      !e ||
      !Object.hasOwn(LABELS, e.kind) ||
      !(amount > 0) ||
      !isFinite(amount) ||
      !/^\d{4}-\d\d-\d\d$/.test(e.date) ||
      isNaN(new Date(e.date))
    )
      throw new Error("bad entry");
    return {
      id: String(e.id || newId()),
      kind: e.kind,
      amount,
      description: String(e.description || ""),
      category: String(e.category || "Other"),
      date: e.date,
      created: Number(e.created) || 0,
    };
  });
}
function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
    return clean(JSON.parse(raw || "[]"));
  } catch {
    loadFailed = true;
    // Never overwrite data we could not read: keep a copy aside.
    try {
      if (raw) localStorage.setItem(KEY + "_unreadable", raw);
    } catch {}
    setTimeout(
      () =>
        toast("Saved data couldn't be read. A copy was kept in this browser."),
      0,
    );
    return [];
  }
}
function newId() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : Date.now() + "-" + Math.random().toString(36).slice(2);
}

// Saves entries and the not-yet-synced list together, or neither.
function store(next, nextPending) {
  const old = localStorage.getItem(KEY);
  localStorage.setItem(KEY, JSON.stringify(next));
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(nextPending));
  } catch (err) {
    if (old === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, old);
    throw err;
  }
  expenses = next;
  pending = nextPending;
}
function commit(next, message, canUndo) {
  const before = expenses;
  try {
    store(next, markChanged(before, next));
  } catch {
    toast("Couldn't save. This browser is blocking storage or is full.");
    return false;
  }
  render();
  toast(message, canUndo ? { before, after: next } : null);
  showStatus();
  sync();
  return true;
}
function toast(text, before = null) {
  undoList = before;
  $("toastText").textContent = text;
  $("undoBtn").hidden = !before;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(
    () => ($("toast").hidden = true),
    before ? 8000 : 2600,
  );
}

const balance = () =>
  Math.round(
    expenses.reduce((s, e) => s + e.amount * EFFECT[e.kind], 0) * 100,
  ) / 100;

const categoryStyle = {
  "Food & drinks": ["#6e9e83", "🍴"],
  Travel: ["#638aab", "🚆"],
  Shopping: ["#c18b96", "🛍"],
  Groceries: ["#a2ad69", "🛒"],
  "Dates & outings": ["#a995c4", "♡"],
  Home: ["#cb9a66", "⌂"],
  Other: ["#88948b", "▤"],
};
const categoryLook = (name) =>
  Object.hasOwn(categoryStyle, name) ? categoryStyle[name] : categoryStyle.Other;
const compactMoney = (value) =>
  "₹" + Number(value).toLocaleString("en-IN", {
    notation: "compact",
    maximumFractionDigits: 1,
  });

function renderBreakdown(period, periodName) {
  const cats = new Map();
  const total = sum(period);
  period.forEach((e) => cats.set(e.category, (cats.get(e.category) || 0) + e.amount));
  const entries = [...cats].sort((a, b) => b[1] - a[1]);
  if (!entries.length) {
    $("breakdown").innerHTML = '<div class="empty-chart"><div class="donut" aria-hidden="true"><div class="donut-center">◔</div></div><strong>No expenses in this period</strong><p class="sub">Add an expense to see the category breakdown.</p></div>';
    return;
  }
  let offset = 0;
  const gradient = entries.map(([name, amount]) => {
    const start = offset;
    offset += amount / total * 100;
    return `${categoryLook(name)[0]} ${start.toFixed(4)}% ${offset.toFixed(4)}%`;
  }).join(", ");
  $("breakdown").innerHTML = `
    <div class="breakdown-content">
      <div class="donut" style="background:conic-gradient(${gradient})" role="img" aria-label="${safe(periodName)} expenses total ${money(total)}, by category">
        <div class="donut-center"><strong>${money(total)}</strong><small>Total spent</small></div>
      </div>
      <div class="category-list">${entries.map(([name, amount]) => {
        const color = categoryLook(name)[0];
        const pct = amount / total * 100;
        return `<div class="cat"><span class="dot" style="background:${color}" aria-hidden="true"></span><span class="cat-name">${safe(name)} <span class="cat-percent">${Math.round(pct)}%</span></span><span class="amt">${money(amount)}</span><span class="bar" aria-hidden="true"><i style="width:${pct}%;background:${color}"></i></span></div>`;
      }).join("")}</div>
    </div>`;
}
function renderTrend(spent, period, periodName) {
  const now = new Date();
  const months = Array.from({ length: 6 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1, 12);
    const key = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
    return { key, label: date.toLocaleDateString("en-IN", { month: "short" }), full: date.toLocaleDateString("en-IN", { month: "long", year: "numeric" }), amount: 0 };
  });
  const byMonth = new Map(months.map((m) => [m.key, m]));
  spent.forEach((e) => {
    const m = byMonth.get(month(e.date));
    if (m) m.amount += e.amount;
  });
  const highest = Math.max(...months.map((m) => m.amount), 1);
  const total = months.reduce((n, m) => n + m.amount, 0);
  $("trend").innerHTML = `
    <div class="trend-summary"><strong>${money(total)}</strong><span>6-month total</span></div>
    <div class="trend-bars" role="group" aria-label="Monthly spending totals">${months.map((m, i) => `
      <div class="trend-cell" role="img" title="${safe(m.full)}: ${money(m.amount)}" aria-label="${safe(m.full)}: ${money(m.amount)}">
        <span class="trend-value" aria-hidden="true">${compactMoney(m.amount)}</span><div class="bar-track" aria-hidden="true"><div class="trend-bar${i === 5 ? " current" : ""}" style="--height:${(m.amount / highest * 100).toFixed(2)}%"></div></div>
        <small class="${i === 5 ? "current" : ""}" aria-hidden="true">${safe(m.label)}</small>
      </div>`).join("")}
    </div>`;
  const a = sum(period.filter((e) => e.kind.startsWith("A_")));
  const n = sum(period.filter((e) => e.kind.startsWith("N_")));
  $("contribution").innerHTML = `<div class="contribution-label"><span>Who paid for expenses?</span><span class="sub">${safe(periodName)}</span></div>
    <div class="split-track" aria-hidden="true">${a + n > 0 ? `<i class="split-a" style="width:${a / (a + n) * 100}%"></i><i class="split-n" style="width:${n / (a + n) * 100}%"></i>` : ""}</div>
    <div class="split-legend"><span>A paid <b>${money(a)}</b></span><span>N paid <b>${money(n)}</b></span></div>`;
}

function render() {
  const spent = expenses.filter((e) => !isPay(e)),
    bal = balance();
  $("total").textContent = money(sum(spent));
  $("monthTotal").textContent = money(
    sum(spent.filter((e) => month(e.date) === month(today()))),
  );
  $("count").textContent = spent.length;
  $("settlement").textContent = !bal
    ? "All settled"
    : `${bal > 0 ? "N owes A" : "A owes N"} ${money(Math.abs(bal))}`;
  $("settlement").classList.toggle("even", !bal);
  $("settlementNote").textContent = bal
    ? "From split expenses, after any payments."
    : "No outstanding balance between you.";
  $("payBtn").hidden = !bal;
  document.querySelector(".settle").classList.toggle("has-balance", !!bal);
  $("settlementState").textContent = bal ? "↗" : "✓";
  const from = bal > 0 ? "N" : "A";
  const to = bal > 0 ? "A" : "N";
  for (const [id, initial] of [["fromAvatar", from], ["toAvatar", to]]) {
    $(id).textContent = initial;
    $(id).className = "avatar avatar-" + initial.toLowerCase();
  }
  $("transferLine").textContent = bal ? "→" : "♡";
  const sel = $("monthFilter"),
    old = sel.value,
    months = [...new Set(expenses.map((e) => month(e.date)))].sort().reverse();
  sel.innerHTML =
    '<option value="all">All time</option>' +
    months
      .map(
        (m) =>
          `<option value="${m}">${showDate(m + "-01", { month: "long", year: "numeric" })}</option>`,
      )
      .join("");
  sel.value = months.includes(old) ? old : "all";
  const inMonth = (e) => sel.value === "all" || month(e.date) === sel.value;
  // The same month choice, repeated beside the transaction search.
  $("historyMonth").innerHTML = sel.innerHTML;
  $("historyMonth").value = sel.value;
  const periodName = sel.selectedOptions[0].textContent;
  const period = spent.filter(inMonth);
  renderBreakdown(period, periodName);
  renderTrend(spent, period, periodName);
  renderHistory();

  let last = null;
  try {
    last = localStorage.getItem(BACKUP_KEY);
  } catch {}
  $("lastBackup").textContent = last
    ? `Last backup: ${showDate(last, { day: "numeric", month: "short", year: "numeric" })}.`
    : "No backup yet.";
}
function renderHistory() {
  const selectedMonth = $("monthFilter").value;
  const query = $("historySearch").value.trim().toLocaleLowerCase();
  const order = $("sortOrder").value;
  const rows = expenses.filter((e) =>
    (selectedMonth === "all" || month(e.date) === selectedMonth) &&
    (activeFilter === "ALL" || (activeFilter === "PAY" ? isPay(e) : e.kind === activeFilter)) &&
    (!query || [describe(e), e.category, LABELS[e.kind], e.date, money(e.amount), String(e.amount)].join(" ").toLocaleLowerCase().includes(query))
  );
  const latest = (a, b) => b.date.localeCompare(a.date) || b.created - a.created;
  rows.sort((a, b) => order === "highest" ? b.amount - a.amount || latest(a, b) : order === "lowest" ? a.amount - b.amount || latest(a, b) : order === "oldest" ? latest(b, a) : latest(a, b));
  $("historySummary").textContent = `${rows.length} ${rows.length === 1 ? "transaction" : "transactions"} · ${$("monthFilter").selectedOptions[0]?.textContent || "All time"}`;
  if (!rows.length) {
    $("history").innerHTML = `<div class="empty"><span class="ico" aria-hidden="true">▤</span><strong>${expenses.length ? "No matching transactions" : "Your shared story starts here"}</strong><p>${expenses.length ? "Try another search, period or type." : "Add your first expense to get started."}</p><button class="secondary" type="button" ${expenses.length ? "data-reset" : "data-add"}>${expenses.length ? "Clear filters" : "Add an expense"}</button></div>`;
    return;
  }
  let prev = null;
  const group = ["newest","oldest"].includes(order);
  $("history").innerHTML = rows.map((e) => {
    let heading = "";
    if (group && e.date !== prev) {
      heading = `<div class="date-group">${e.date === today() ? "Today · " : ""}${safe(showDate(e.date, {weekday:"short", day:"numeric", month:"short", year:"numeric"}))}</div>`;
      prev = e.date;
    }
    return heading + row(e);
  }).join("");
}
function row(e) {
  const pay = isPay(e);
  const note = describe(e);
  const title = note || (pay ? LABELS[e.kind] : e.category);
  const grouped = ["newest","oldest"].includes($("sortOrder").value);
  const meta = [
    title !== LABELS[e.kind] && LABELS[e.kind],
    !pay && title !== e.category && e.category,
    !grouped && showDate(e.date, { day: "numeric", month: "short", year: "numeric" }),
  ].filter(Boolean).join(" · ");
  const icon = pay ? "↔" : e.kind.endsWith("TREAT") ? "♡" : categoryLook(e.category)[1];
  return `<div class="expense${pay ? " payment" : ""}"><div class="exp-ico" aria-hidden="true">${icon}</div>
    <div class="exp-main"><b>${safe(title)}</b><small>${safe(meta)}</small></div><div class="exp-amt">${money(e.amount)}</div>
    <div class="exp-actions"><button data-edit="${safe(e.id)}" aria-label="Edit ${safe(title)}">Edit</button><button data-delete="${safe(e.id)}" aria-label="Delete ${safe(title)}">Delete</button></div></div>`;
}
function openEntry(kind, entry = null) {
  const pay = kind in PAY_KINDS;
  editingId = entry ? entry.id : null;
  $("modalTitle").textContent = pay
    ? entry
      ? "Edit payment"
      : "Record a payment"
    : entry
      ? "Edit expense"
      : "Add an expense";
  $("kindLegend").textContent = pay ? "Who paid whom?" : "How was it paid?";
  $("kindChoices").innerHTML = Object.entries(
    pay
      ? PAY_KINDS
      : {
          A_SPLIT: "A paid, split",
          N_SPLIT: "N paid, split",
          A_TREAT: "A's treat",
          N_TREAT: "N's treat",
        },
  )
    .map(
      ([k, text]) =>
        `<label class="choice"><input type="radio" name="kind" value="${k}"${k === kind ? " checked" : ""}>${text}</label>`,
    )
    .join("");
  $("descLabel").textContent = pay ? "Note (optional)" : "What was it for?";
  $("description").placeholder = pay
    ? "UPI, cash..."
    : "Dinner, groceries, movie...";
  $("categoryField").hidden = pay;
  $("saveBtn").textContent = pay ? "Save payment" : "Save expense";
  $("amount").value = entry ? entry.amount : pay ? Math.abs(balance()) : "";
  $("description").value = entry ? describe(entry) : "";
  $("category").value = entry && !pay ? entry.category : "Food & drinks";
  if (!$("category").value) $("category").value = "Other";
  $("expenseDate").value = entry ? entry.date : today();
  $("entryError").textContent = "";
  $("entryDialog").showModal();
  $("amount").focus();
}

$("entryForm").onsubmit = (ev) => {
  ev.preventDefault();
  const old = expenses.find((x) => x.id === editingId),
    kind = ev.target.elements.kind.value,
    pay = kind in PAY_KINDS;
  const e = {
    id: old ? old.id : newId(),
    kind,
    amount: Number($("amount").value),
    description: $("description").value.trim(),
    category: pay ? "Payment" : $("category").value,
    date: $("expenseDate").value,
    created: old ? old.created : Date.now(),
  };
  if (!(e.amount > 0) || !Number.isFinite(e.amount)) {
    $("entryError").textContent = "Enter a valid amount greater than zero.";
    return;
  }
  if (commit(
    old ? expenses.map((x) => (x.id === e.id ? e : x)) : [...expenses, e],
    `${pay ? "Payment" : "Expense"} ${old ? "updated" : "saved"}`,
    true,
  )) {
    $("entryDialog").close();
  } else {
    $("entryError").textContent = "Couldn't save this entry. Please check browser storage and try again.";
  }
};

function backup() {
  const url = URL.createObjectURL(
      new Blob([JSON.stringify(expenses, null, 2)], {
        type: "application/json",
      }),
    ),
    a = document.createElement("a");
  a.href = url;
  a.download = `together-backup-${today()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  try {
    localStorage.setItem(BACKUP_KEY, today());
  } catch {}
  render();
  toast("Backup downloaded");
}
$("restoreFile").onchange = async (ev) => {
  const file = ev.target.files[0];
  if (!file) return;
  let list;
  try {
    list = clean(JSON.parse(await file.text()));
  } catch {
    toast("That file isn't a together. backup. Nothing was changed.");
    return;
  } finally {
    ev.target.value = "";
  }
  if (
    expenses.length &&
    !confirm(
      `Replace the ${expenses.length} entries here with ${list.length} from this backup?`,
    )
  )
    return;
  commit(list, `Restored ${list.length} entries`, true);
};

$("history").onclick = (ev) => {
  const button = ev.target.closest("button");
  if (!button) return;
  const { edit, delete: del } = button.dataset;
  if (button.hasAttribute("data-add")) return openEntry("A_SPLIT");
  if (button.hasAttribute("data-reset")) {
    $("historySearch").value = "";
    $("monthFilter").value = "all";
    setFilter("ALL");
    render();
    return;
  }
  if (edit) {
    const e = expenses.find((x) => x.id === edit);
    if (e) openEntry(e.kind, e);
  }
  if (del)
    commit(
      expenses.filter((x) => x.id !== del),
      "Entry deleted",
      true,
    );
};
function setFilter(value) {
  activeFilter = value;
  document.querySelectorAll(".filter").forEach((button) => {
    const selected = button.dataset.filter === value;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}
$("filters").onclick = (ev) => {
  const button = ev.target.closest("[data-filter]");
  if (!button) return;
  setFilter(button.dataset.filter);
  renderHistory();
};
$("historySearch").oninput = renderHistory;
$("sortOrder").onchange = renderHistory;
$("historyMonth").onchange = () => {
  $("monthFilter").value = $("historyMonth").value;
  render();
};
$("newExpenseBtn").onclick = $("historyAddBtn").onclick = $("navAddBtn").onclick = () => openEntry("A_SPLIT");
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const dark = theme === "dark";
  $("themeIcon").textContent = dark ? "☀" : "☾";
  $("themeBtn").setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  $("themeBtn").title = $("themeBtn").getAttribute("aria-label");
  document.querySelector('meta[name="theme-color"]').content = dark ? "#151c19" : "#f7f5f0";
}
applyTheme(document.documentElement.dataset.theme || "light");
$("themeBtn").onclick = () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(theme);
  try { localStorage.setItem("together_theme", theme); } catch {}
};
$("todayLabel").textContent = showDate(today(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });
// Highlight the menu item for the section on screen.
const navLinks = [...document.querySelectorAll("a.nav-link")];
function setNav() {
  const atEnd = scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
  const reached = navLinks.filter((link) => document.querySelector(link.hash).getBoundingClientRect().top <= innerHeight * 0.35);
  const current = atEnd ? navLinks.at(-1) : reached.at(-1) || navLinks[0];
  navLinks.forEach((link) => {
    link.classList.toggle("active", link === current);
    if (link === current) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  });
}
addEventListener("scroll", setNav, { passive: true });
addEventListener("resize", setNav);
setNav();
document
  .querySelectorAll(".type")
  .forEach((b) => (b.onclick = () => openEntry(b.dataset.kind)));
document
  .querySelectorAll("[data-close]")
  .forEach((b) => (b.onclick = () => b.closest("dialog").close()));
$("payBtn").onclick = () => openEntry(balance() > 0 ? "N_PAY" : "A_PAY");
$("monthFilter").onchange = render;
$("exportBtn").onclick = $("clearBackup").onclick = backup;
$("restoreBtn").onclick = () => $("restoreFile").click();
$("clearBtn").onclick = () => $("clearDialog").showModal();
$("confirmClear").onclick = () => {
  $("clearDialog").close();
  commit([], "Everything cleared", true);
};
$("undoBtn").onclick = () => {
  if (!undoList) return;
  // Reverse only what that action changed, so entries that arrived from the other phone stay.
  const was = new Map(undoList.before.map((e) => [e.id, JSON.stringify(e)]));
  const became = new Map(undoList.after.map((e) => [e.id, JSON.stringify(e)]));
  const touched = (e) => was.get(e.id) !== became.get(e.id);
  commit([...expenses.filter((e) => !touched(e)), ...undoList.before.filter(touched)], "Undone");
};
// Keep two open tabs in step, so one can't overwrite the other's entries.
addEventListener("storage", (ev) => {
  if (![KEY, PENDING_KEY, null].includes(ev.key)) return;
  expenses = load();
  pending = readPending();
  undoList = null;
  $("undoBtn").hidden = true;
  render();
  showStatus();
});
render();
