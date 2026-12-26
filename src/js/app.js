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
const money = (n) =>
  "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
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
  toast(message, canUndo ? before : null);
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

function render() {
  const spent = expenses.filter((e) => !isPay(e)),
    bal = balance();
  $("total").textContent = money(sum(spent));
  $("monthTotal").textContent = money(
    sum(spent.filter((e) => month(e.date) === month(today()))),
  );
  $("count").textContent = spent.length;
  $("settlement").textContent = !bal
    ? "All settled ♡"
    : `${bal > 0 ? "N owes A" : "A owes N"} ${money(Math.abs(bal))}`;
  $("settlement").classList.toggle("even", !bal);
  $("settlementNote").textContent = bal
    ? "From split expenses, after any payments."
    : "No one owes anything right now.";
  $("payBtn").hidden = !bal;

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

  const cats = {},
    period = spent.filter(inMonth),
    periodTotal = sum(period);
  period.forEach(
    (e) => (cats[e.category] = (cats[e.category] || 0) + e.amount),
  );
  $("breakdown").innerHTML = period.length
    ? `<div class="period"><span>${safe(sel.selectedOptions[0].textContent)}</span><span>${money(periodTotal)}</span></div>` +
      Object.entries(cats)
        .sort((a, b) => b[1] - a[1])
        .map(
          ([name, amt]) =>
            `<div class="cat"><span>${safe(name)}</span><span class="bar"><i style="width:${(amt / periodTotal) * 100}%"></i></span><span class="amt">${money(amt)}</span></div>`,
        )
        .join("")
    : '<p class="sub">Add an expense to see it by category.</p>';

  const rows = expenses
    .filter(
      (e) =>
        inMonth(e) &&
        (activeFilter === "ALL" ||
          (activeFilter === "PAY" ? isPay(e) : e.kind === activeFilter)),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
  $("history").innerHTML = rows.length
    ? rows.map(row).join("")
    : `<div class="empty"><div class="ico">🧾</div>${expenses.length ? "Nothing in this view yet." : "Your shared story starts with the first expense."}</div>`;

  let last = null;
  try {
    last = localStorage.getItem(BACKUP_KEY);
  } catch {}
  $("lastBackup").textContent = last
    ? `Last backup: ${showDate(last, { day: "numeric", month: "short", year: "numeric" })}.`
    : "No backup yet.";
}
function row(e) {
  const pay = isPay(e),
    note = describe(e),
    title = note || (pay ? LABELS[e.kind] : e.category);
  const meta = [
    title !== LABELS[e.kind] && LABELS[e.kind],
    !pay && title !== e.category && e.category,
    showDate(e.date, { day: "numeric", month: "short", year: "numeric" }),
  ]
    .filter(Boolean)
    .join(" · ");
  return `<div class="expense${pay ? " payment" : ""}"><div class="exp-ico" aria-hidden="true">${pay ? "🤝" : e.kind.endsWith("TREAT") ? "🎁" : "🧾"}</div>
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
  $("entryDialog").close();
  commit(
    old ? expenses.map((x) => (x.id === e.id ? e : x)) : [...expenses, e],
    `${pay ? "Payment" : "Expense"} ${old ? "updated" : "saved"}`,
  );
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
  const { edit, delete: del } = ev.target.dataset;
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
$("filters").onclick = (ev) => {
  if (!ev.target.dataset.filter) return;
  activeFilter = ev.target.dataset.filter;
  document
    .querySelectorAll(".filter")
    .forEach((b) => b.classList.toggle("active", b === ev.target));
  render();
};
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
  if (undoList) commit(undoList, "Undone");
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
