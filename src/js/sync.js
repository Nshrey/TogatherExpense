// Account + sync. The app always works from the copy in this browser; this file
// sends changes to Supabase and brings back changes made on other devices.
// Loaded after app.js, and uses its expenses, clean(), render(), toast() and $().
const PENDING_KEY = "together_pending", // ids changed here but not sent yet
  OWNER_KEY = "together_owner", // account this browser's copy belongs to
  SNAPSHOT_KEY = "together_before_sync"; // untouched copy from before the first sync
const COLUMNS = "id,kind,amount,description,category,date,created";
const PAGE = 500;

const db =
  window.supabase && /^https:/.test(SUPABASE_URL)
    ? supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { detectSessionInUrl: false },
      })
    : null;

let user = null,
  syncing = false,
  syncAgain = false,
  syncError = "",
  lastSync = null;
let pending = readPending();

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function readPending() {
  // If the saved entries were unreadable, a missing entry must not look like a deletion.
  if (loadFailed) return {};
  try {
    return JSON.parse(read(PENDING_KEY)) || {};
  } catch {
    return {};
  }
}
const pendingCount = () => Object.keys(pending).length;

// Called by commit() in app.js. Re turns the new pending list for a change.
function markChanged(before, next) {
  if (!read(OWNER_KEY)) return pending; // before the first sync, everything here gets checked anyway
  const old = new Map(before.map((e) => [e.id, JSON.stringify(e)])),
    now = new Map(next.map((e) => [e.id, JSON.stringify(e)]));
  const marked = { ...pending };
  for (const id of new Set([...old.keys(), ...now.keys()]))
    if (old.get(id) !== now.get(id)) marked[id] = newId();
  return marked;
}

function check({ data, error }) {
  if (error) throw error;
  return data;
}

async function pull() {
  const rows = [];
  for (;;) {
    const page = check(
      await db
        .from("entries")
        .select(COLUMNS)
        .order("id")
        .range(rows.length, rows.length + PAGE - 1),
    );
    rows.push(...page);
    if (page.length < PAGE) return clean(rows);
  }
}
async function push(userId) {
  const sent = { ...pending },
    here = new Map(expenses.map((e) => [e.id, e])),
    ids = Object.keys(sent);
  const puts = ids
    .filter((id) => here.has(id))
    .map((id) => ({ ...here.get(id), user_id: userId }));
  const gone = ids.filter((id) => !here.has(id));
  for (let i = 0; i < puts.length; i += PAGE)
    check(
      await db
        .from("entries")
        .upsert(puts.slice(i, i + PAGE), { onConflict: "user_id,id" }),
    );
  for (let i = 0; i < gone.length; i += 50)
    check(
      await db
        .from("entries")
        .delete()
        .in("id", gone.slice(i, i + 50)),
    );
  // Anything edited again while we were sending stays pending.
  const left = { ...pending };
  for (const id of ids) if (left[id] === sent[id]) delete left[id];
  store(expenses, left);
}

const fingerprint = (list) =>
  list
    .map((e) => JSON.stringify(e))
    .sort()
    .join();

async function sync() {
  if (!db || !user) return;
  if (syncing) {
    syncAgain = true;
    return;
  }
  syncing = true;
  syncAgain = false;
  syncError = "";
  showStatus();
  const userId = user.id;
  try {
    if (read(OWNER_KEY) !== userId) await firstSync(userId);
    if (pendingCount()) await push(userId);
    const cloud = await pull();
    if (!user || user.id !== userId) return;
    // The account wins, except for entries still waiting to be sent from here.
    const merged = [
      ...cloud.filter((e) => !(e.id in pending)),
      ...expenses.filter((e) => e.id in pending),
    ];
    lastSync = new Date();
    // Redraw only if something changed, so regular checks don't interrupt anyone.
    if (fingerprint(merged) !== fingerprint(expenses)) {
      store(merged, pending);
      render();
    }
  } catch (err) {
    console.error("Sync failed", err);
    syncError = !navigator.onLine
      ? "You're offline."
      : /fetch|network/i.test(err.message)
        ? "Couldn't reach your account."
        : `Couldn't sync: ${err.message}.`;
  } finally {
    syncing = false;
    showStatus();
    if (syncAgain) sync();
  }
}
// First time this browser meets this account: move over whatever is only here.
async function firstSync(userId) {
  const cloud = new Set((await pull()).map((e) => e.id)),
    otherAccount = read(OWNER_KEY);
  if (expenses.length)
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(expenses));
  if (otherAccount) {
    store([], {});
  }
  const moving = expenses.filter((e) => !cloud.has(e.id));
  store(expenses, Object.fromEntries(moving.map((e) => [e.id, newId()])));
  localStorage.setItem(OWNER_KEY, userId);
  if (moving.length)
    toast(
      `Moving ${moving.length} ${moving.length === 1 ? "entry" : "entries"} to your account`,
    );
}

function showStatus() {
  const n = pendingCount(),
    waiting = n
      ? `${n} ${n === 1 ? "change" : "changes"} waiting to sync.`
      : "";
  const btn = $("accountBtn");
  btn.hidden = !db;
  btn.textContent = !user
    ? "Sign in"
    : syncing && (n || !lastSync) ? "Syncing…"
      : !navigator.onLine
        ? "Offline"
        : syncError
          ? "Not synced"
          : "Synced ✓";
  btn.title = user ? "Sync now" : "";
  $("signOutBtn").hidden = !user;
  $("syncNote").textContent = !user
    ? `Saved only in this browser. ${waiting}`
    : syncError || !navigator.onLine
      ? `${syncError || "You're offline."} Your entries are safe in this browser. ${waiting}`
      : `Saved to ${user.email}. ${waiting}`;
  $("clearNote").textContent = read(OWNER_KEY)
    ? "This also removes them from your account and your other devices."
    : "";
}

$("accountBtn").onclick = () => {
  if (user) return sync();
  $("loginError").textContent = "";
  $("loginDialog").showModal();
};
$("loginForm").onsubmit = async (ev) => {
  ev.preventDefault();
  $("loginSubmit").disabled = true;
  $("loginError").textContent = "";
  const { error } = await db.auth.signInWithPassword({
    email: $("loginEmail").value.trim(),
    password: $("loginPassword").value,
  });
  $("loginSubmit").disabled = false;
  if (error) {
    $("loginError").textContent =
      error.code === "invalid_credentials"
        ? "That email and password don't match."
        : error.code === "email_not_confirmed"
          ? "This user isn't confirmed yet. Confirm it in Supabase under Authentication, Users."
          : "Couldn't sign in. " + error.message;
    return;
  }
  $("loginPassword").value = "";
  $("loginDialog").close();
};
$("signOutBtn").onclick = async () => {
  if (syncing || pendingCount())
    return toast("Some changes haven't synced yet. Try again once they have.");
  if (
    !confirm(
      "Sign out? Your entries stay in your account and are removed from this browser.",
    )
  )
    return;
  const { error } = await db.auth.signOut({ scope: "local" });
  if (error)
    return toast("Couldn't sign out. Check your connection and try again.");
  store([], {});
  lastSync = null;
  [OWNER_KEY, SNAPSHOT_KEY].forEach((k) => localStorage.removeItem(k));
  render();
  showStatus();
  toast("Signed out");
};

if (db) {
  db.auth.onAuthStateChange((event, session) => {
    const before = user?.id;
    user = session?.user || null;
    showStatus();
    // Supabase asks that its own calls are not made directly inside this callback.
    if (user && user.id !== before) setTimeout(sync, 0);
  });
  addEventListener("online", sync);
  addEventListener("offline", showStatus);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) sync();
  });
  // Pick up the other person's changes while the app is open.
  setInterval(() => {
    if (!document.hidden || pendingCount()) sync();
  }, 20000);
}
showStatus();
