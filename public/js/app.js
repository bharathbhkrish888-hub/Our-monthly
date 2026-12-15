import { APP_NAME, TOGETHER_SINCE } from "./config.js";

const qs = new URLSearchParams(location.search);
const DEMO = qs.has("demo");
const B = await import(DEMO ? "./backend-demo.js" : "./backend-firebase.js");

// ---------- dates ----------
const NOW = qs.get("today") ? new Date(qs.get("today") + "T12:00:00") : new Date();
const pad = (n) => String(n).padStart(2, "0");
const dstr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const TODAY = dstr(NOW);
const YM = TODAY.slice(0, 7);
const prevYM = (ym) => { let [y, m] = ym.split("-").map(Number); m--; if (!m) { m = 12; y--; } return `${y}-${pad(m)}`; };
const monthName = (ym) => new Date(ym + "-01T12:00:00").toLocaleString("en-IN", { month: "long", year: "numeric" });
const dayName = (d) => d.toLocaleString("en-IN", { day: "numeric", month: "short" });
const daysInMonth = (ym) => { const [y, m] = ym.split("-").map(Number); return new Date(y, m, 0).getDate(); };
const shortDate = (s) => (s ? new Date(s + "T12:00:00").toLocaleString("en-IN", { day: "numeric", month: "short" }) : "");
const ordinal = (n) => n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");

// ---------- storage + theme ----------
const lsGet = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const lsDel = (k) => { try { localStorage.removeItem(k); } catch {} };
function applyTheme() {
  const t = lsGet("bp-theme", "") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#0F0F14" : "#FFF9F2");
}
applyTheme();

// ---------- together counter (always counted in India time) ----------
function istParts(date) {
  const t = new Date(date.getTime() + 330 * 60000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), min: t.getUTCMinutes() };
}
function together() {
  const a = TOGETHER_SINCE, b = istParts(new Date());
  let min = b.min - a.min, h = b.h - a.h, d = b.d - a.d, m = b.m - a.m, y = b.y - a.y;
  if (min < 0) { min += 60; h--; }
  if (h < 0) { h += 24; d--; }
  if (d < 0) { const pm = b.m - 1 || 12, py = pm === 12 ? b.y - 1 : b.y; d += new Date(Date.UTC(py, pm, 0)).getUTCDate(); m--; }
  if (m < 0) { m += 12; y--; }
  const parts = [];
  if (y) parts.push(`${y} yr${y === 1 ? "" : "s"}`);
  parts.push(`${m} mo`, `${d}d`, `${h}h`);
  return parts.join(" · ");
}
const SINCE_TEXT = new Date(Date.UTC(TOGETHER_SINCE.y, TOGETHER_SINCE.m - 1, TOGETHER_SINCE.d)).toLocaleString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// ---------- PIN lock (this phone only) ----------
async function hashPin(pin) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("bp19:" + pin));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const pinSet = () => !!lsGet("bp-pin", "");
let unlocked = (() => { try { return sessionStorage.getItem("bp-unlocked") === "1"; } catch { return false; } })();

// ---------- state ----------
const S = {
  ready: false, user: null, cid: null, couple: null,
  view: "home", months: {}, goals: [], notes: [], memories: [], bucket: [], entries: {}, photos: [], memTab: "snaps",
  draft: { liked: "", change: "", improve: "", affected: "", mood: "🥰" }, step: 0,
  celebrate: null, toast: "", pushMsg: "", expanded: null, err: "",
  compose: null, viewer: null, busy: false, seen: null,
  lock: pinSet() && !unlocked ? { mode: "unlock", buf: "", first: "", shake: false } : null,
  ideaIdx: Number(lsGet("bp-idea", "0")) || 0, dreamCat: "Travel", newEmoji: "💬"
};
let unsubs = [];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nl = (s) => esc(s).replace(/\n/g, "<br>");

const me = () => S.user?.uid;
const partnerId = () => S.couple?.members?.find((u) => u !== me());
const first = (n) => String(n || "").trim().split(/\s+/)[0];
const myName = () => first(S.couple?.names?.[me()] || S.user?.name || "You");
const pName = () => first(S.couple?.names?.[partnerId()] || "your love");
const paired = () => (S.couple?.members?.length || 0) === 2;
const reviewDay = () => S.couple?.reviewDay || 19;
const complete = (m) => !!m && paired() && S.couple.members.every((u) => m["s_" + u]);
const iSubmitted = (ym) => !!S.months[ym]?.["s_" + me()];
const pSubmitted = (ym) => !!S.months[ym]?.["s_" + partnerId()];

function cycle() {
  const rd = reviewDay();
  if (NOW.getDate() >= rd) return { ym: YM, open: true };
  const p = prevYM(YM), pd = S.months[p];
  if (pd && Object.keys(pd).some((k) => k.startsWith("s_")) && !complete(pd)) return { ym: p, open: true, late: true };
  return { ym: YM, open: false };
}
function nextReviewDate() {
  const rd = reviewDay();
  let d = new Date(NOW.getFullYear(), NOW.getMonth(), rd, 12);
  if (NOW.getDate() > rd) d = new Date(NOW.getFullYear(), NOW.getMonth() + 1, rd, 12);
  return d;
}
const daysLeft = () => Math.round((nextReviewDate() - new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate(), 12)) / 864e5);

const plant = (ratio) => (ratio >= 0.8 ? "🌸" : ratio >= 0.5 ? "🪴" : ratio >= 0.2 ? "🌿" : "🌱");
const plantText = (ratio) => (ratio >= 0.8 ? "Your little plant is blooming!" : ratio >= 0.5 ? "Your plant is growing nicely" : ratio >= 0.2 ? "A little sprout, keep going" : "Just planted. Tick today to grow it");
function goalStats(g, ym) {
  const days = (g.ticks || []).filter((t) => t.startsWith(ym)).length;
  const elapsed = ym === YM ? NOW.getDate() : daysInMonth(ym);
  return { days, ratio: elapsed ? days / elapsed : 0 };
}
const snapshot = (ym) => S.goals.map((g) => ({ emoji: g.emoji, title: g.title, days: goalStats(g, ym).days }));
function streak() {
  const days = new Set(S.goals.flatMap((g) => g.ticks || []));
  const d = new Date(NOW); let n = 0;
  if (!days.has(dstr(d))) d.setDate(d.getDate() - 1);
  while (days.has(dstr(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

// ---------- icons + Tom ----------
const I = {
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  cam: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  flame: '<path d="M12 2c1 4-2 6-2 10a4 4 0 0 0 8 0c0-3-2-5-2-8-1 2-3 2-4-2z"/>',
  heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  send: '<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5V21h16"/>',
  spark: '<path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="3"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  shuffle: '<path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>'
};
const ico = (n, cls = "ico") => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;
const petName = () => String(S.couple?.petName || "Tom").trim().slice(0, 14) || "Tom";
// The pet: a soft round sprout-buddy. Poses: greet, wave, cover (hides eyes), party, peek (shy)
function tom(pose = "greet", cls = "tom") {
  const body = `<path d="M48 27 C48 19 45 14 39 12 C38 19 41 25 48 27Z" fill="#4CC9A0"/><path d="M48 27 C48 19 52 14 58 13 C59 20 55 26 48 27Z" fill="#7BDDB9"/><path d="M48 28 L48 33" stroke="#4CC9A0" stroke-width="3" stroke-linecap="round"/>`;
  const base = `<ellipse cx="36" cy="85" rx="9" ry="5" fill="#F2B91A"/><ellipse cx="60" cy="85" rx="9" ry="5" fill="#F2B91A"/><ellipse cx="48" cy="58" rx="31" ry="27" fill="#FFD23F"/><ellipse cx="48" cy="67" rx="18" ry="13" fill="#FFF0B3"/><ellipse cx="38" cy="43" rx="9" ry="4.5" fill="#fff" opacity=".35" transform="rotate(-20 38 43)"/>`;
  const arms = `<ellipse cx="17" cy="62" rx="6" ry="9" fill="#F7C42B" transform="rotate(18 17 62)"/><ellipse cx="79" cy="62" rx="6" ry="9" fill="#F7C42B" transform="rotate(-18 79 62)"/>`;
  const cheeks = `<circle cx="28" cy="62" r="5" fill="#FF9FB5" opacity=".75"/><circle cx="68" cy="62" r="5" fill="#FF9FB5" opacity=".75"/>`;
  const eyes = `<g class="eyes"><ellipse cx="37" cy="54" rx="5.2" ry="6.4" fill="#1B1B2F"/><ellipse cx="59" cy="54" rx="5.2" ry="6.4" fill="#1B1B2F"/><circle cx="38.8" cy="51.6" r="2.1" fill="#fff"/><circle cx="60.8" cy="51.6" r="2.1" fill="#fff"/><circle cx="35.6" cy="56.8" r="1" fill="#fff"/><circle cx="57.6" cy="56.8" r="1" fill="#fff"/></g>`;
  const smile = `<path d="M43 62 Q45.5 66.5 48 63 Q50.5 66.5 53 62" stroke="#1B1B2F" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
  const happyEyes = `<path d="M31 55 q6 -7 12 0" stroke="#1B1B2F" stroke-width="3" stroke-linecap="round" fill="none"/><path d="M53 55 q6 -7 12 0" stroke="#1B1B2F" stroke-width="3" stroke-linecap="round" fill="none"/>`;
  const pose_ = {
    greet: [body, arms, eyes, smile],
    wave: [body, `<ellipse cx="17" cy="62" rx="6" ry="9" fill="#F7C42B" transform="rotate(18 17 62)"/><g class="armwave"><ellipse cx="82" cy="46" rx="6" ry="10" fill="#F7C42B" transform="rotate(-28 82 46)"/></g>`, eyes, smile],
    cover: [body, `<path d="M43 63 Q48 67 53 63" stroke="#1B1B2F" stroke-width="2.4" stroke-linecap="round" fill="none"/>`, `<ellipse cx="35" cy="53" rx="11" ry="8" fill="#F7C42B" stroke="#E5AE12" stroke-width="2"/><ellipse cx="61" cy="53" rx="11" ry="8" fill="#F7C42B" stroke="#E5AE12" stroke-width="2"/>`],
    party: [`<path d="M48 31 L38 12 L58 12Z" fill="#B8A9FF" transform="rotate(-8 48 31)"/><circle cx="46" cy="11" r="3.5" fill="#FFC2D4" transform="rotate(-8 48 31)"/><path d="M42 24 L54 22" stroke="#fff" stroke-width="2" opacity=".7"/>`, arms, happyEyes, `<path d="M41 61 Q48 72 55 61Z" fill="#FF6B6B" stroke="#1B1B2F" stroke-width="2" stroke-linejoin="round"/><rect x="6" y="20" width="5" height="5" fill="#A8D8FF" transform="rotate(20 8 22)"/><rect x="86" y="30" width="5" height="5" fill="#FFB38A" transform="rotate(-20 88 32)"/><circle cx="90" cy="12" r="3" fill="#FFC2D4"/><circle cx="8" cy="46" r="3" fill="#B5EAD7"/>`],
    peek: [body, arms, happyEyes, smile]
  }[pose] || [];
  const [top, ...rest] = pose_;
  return `<svg class="${cls}" viewBox="0 0 96 96" fill="none" aria-hidden="true">${top}${base}${cheeks}${rest.join("")}</svg>`;
}
const logo = () => `<img class="logo" src="/icons/logo.png" alt="BP19">`;

// ---------- photos (compressed on the phone, stored inside Firestore: free plan) ----------
function loadImg(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); res(im); };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error("bad image")); };
    im.src = url;
  });
}
function shrink(im, maxDim, maxChars) {
  let scale = Math.min(1, maxDim / Math.max(im.naturalWidth, im.naturalHeight));
  for (let tries = 0; tries < 8; tries++) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(im.naturalWidth * scale)); c.height = Math.max(1, Math.round(im.naturalHeight * scale));
    c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
    for (let q = 0.8; q >= 0.4; q -= 0.1) { const u = c.toDataURL("image/jpeg", q); if (u.length <= maxChars) return u; }
    scale *= 0.8;
  }
  throw new Error("image too large");
}
const compressFull = async (f) => shrink(await loadImg(f), 1000, 240000);
async function compressBoth(f) { const im = await loadImg(f); return { full: shrink(im, 1000, 240000), thumb: shrink(im, 360, 32000) }; }

const mkInput = (capture) => { const i = document.createElement("input"); i.type = "file"; i.accept = "image/*"; if (capture) i.capture = capture; i.hidden = true; document.body.appendChild(i); return i; };
const camIn = mkInput("environment"), galIn = mkInput(""), phIn = mkInput("");
camIn.addEventListener("change", () => pickForCompose(camIn));
galIn.addEventListener("change", () => pickForCompose(galIn));
async function pickForCompose(inp) {
  const f = inp.files?.[0]; inp.value = ""; if (!f) return;
  try { S.busy = true; render(); const { full, thumb } = await compressBoth(f); S.compose = { full, thumb, caption: "" }; } catch { toast("Couldn't read that photo"); }
  S.busy = false; render();
}
phIn.addEventListener("change", async () => {
  const f = phIn.files?.[0]; phIn.value = ""; if (!f || S.photos.length >= 3) return;
  document.activeElement?.blur?.();
  try { S.busy = true; render(); S.photos.push(await compressFull(f)); savePhotos(cycle().ym); } catch { toast("Couldn't read that photo"); }
  S.busy = false; render();
});
const phKey = (ym) => `om-ph-${S.cid}-${ym}`;
const savePhotos = (ym) => { try { localStorage.setItem(phKey(ym), JSON.stringify(S.photos)); } catch {} };

// ---------- draft ----------
const draftKey = (ym) => `om-draft-${S.cid}-${ym}`;
function loadDraft(ym) {
  try { const d = JSON.parse(localStorage.getItem(draftKey(ym)) || "null"); if (d) S.draft = { liked: "", change: "", improve: "", affected: "", mood: "🥰", ...d }; } catch {}
  try { S.photos = JSON.parse(localStorage.getItem(phKey(ym)) || "[]"); } catch { S.photos = []; }
}
function saveDraft(ym) { try { localStorage.setItem(draftKey(ym), JSON.stringify(S.draft)); } catch {} }

// ---------- boot ----------
const root = document.getElementById("app");
await B.init();
B.onAuth(async (u) => {
  unsubs.forEach((f) => f && f()); unsubs = [];
  Object.assign(S, { user: u, cid: null, couple: null, months: {}, goals: [], notes: [], memories: [], bucket: [], entries: {} });
  if (!u) { S.ready = true; return render(); }
  try {
    await B.saveUser(u);
    const ud = await B.getUserDoc(u.uid);
    if (ud?.coupleId) attach(ud.coupleId);
    // Phone tokens rotate now and then: quietly refresh this phone's token if reminders were turned on before
    if (!DEMO && lsGet("bp-push", "") === "1") B.enablePush(u.uid).catch(() => {});
  } catch (e) { S.err = e.message; }
  S.ready = true; render();
});

function attach(cid) {
  S.cid = cid;
  const prevDone = {}, prevP = {};
  let tracked = false;
  unsubs.push(B.subscribeCouple(cid, (c) => { S.couple = c; loadDraft(cycle().ym); loadEntries(); render(); }));
  unsubs.push(B.subscribeMonths(cid, (m) => {
    S.months = m;
    const pid = partnerId();
    let sealedMsg = "";
    for (const [ym, doc] of Object.entries(m)) {
      if (prevDone[ym] === false && complete(doc)) { S.celebrate = ym; S.view = "checkin"; }
      prevDone[ym] = complete(doc);
      if (pid) {
        const ps = !!doc["s_" + pid], was = prevP[ym] ?? (tracked ? false : undefined);
        if (was === false && ps && !complete(doc)) sealedMsg = `${pName()} sealed their check-in 💌`;
        prevP[ym] = ps;
      }
    }
    if (pid) tracked = true;
    loadEntries(); render();
    if (sealedMsg) toast(sealedMsg);
  }));
  unsubs.push(B.subscribeGoals(cid, me(), (g) => { S.goals = g; render(); }));
  unsubs.push(B.subscribeNotes(cid, (n) => { S.notes = n; render(); }));
  unsubs.push(B.subscribeMemories(cid, (m) => { S.memories = m; cleanup(); if (S.viewer?.id && !S.memories.some((x) => x.id === S.viewer.id)) S.viewer = null; render(); }));
  unsubs.push(B.subscribeBucket(cid, (b) => { S.bucket = b; render(); }));
}
const HOUR = 36e5, TTL = 24 * HOUR;
const seenKey = () => `om-seenids-${S.cid}`;
const seenSet = () => { if (!S.seen || S.seen.cid !== S.cid) { let a = []; try { a = JSON.parse(lsGet(seenKey(), "[]")); } catch {} S.seen = { cid: S.cid, set: new Set(a) }; } return S.seen.set; };
const markSeen = (id) => { const st = seenSet(); if (st.has(id)) return; st.add(id); lsSet(seenKey(), JSON.stringify([...st].slice(-300))); };
const expired = (m) => !m.saved && Date.now() - m.at > TTL;
const live = () => S.memories.filter((m) => !expired(m));
const isNew = (m) => m.from !== me() && !seenSet().has(m.id);
const unseen = () => live().some(isNew);
const hoursLeft = (m) => Math.max(1, Math.ceil((m.at + TTL - Date.now()) / HOUR));
const gone = new Set();
function cleanup() {
  for (const m of S.memories) {
    if (m.from === me() && expired(m) && !gone.has(m.id)) { gone.add(m.id); B.deleteMemory(S.cid, m.id).catch((e) => { gone.delete(m.id); console.error(e); }); }
  }
}
setInterval(() => {
  document.querySelectorAll("[data-together]").forEach((el) => (el.textContent = together()));
  if (S.cid && S.user) { cleanup(); const ae = document.activeElement; if (!(ae && ["TEXTAREA", "INPUT"].includes(ae.tagName)) && !S.viewer && !S.compose && !S.lock) render(); }
}, 60000);

let loading = false;
async function loadEntries() {
  if (loading || !S.couple) return; loading = true;
  try {
    const pid = partnerId();
    for (const [ym, m] of Object.entries(S.months)) {
      S.entries[ym] ??= {};
      if (m["s_" + me()] && !S.entries[ym].me) S.entries[ym].me = await B.getEntry(S.cid, ym, me());
      if (pid && complete(m) && !S.entries[ym].partner) S.entries[ym].partner = await B.getEntry(S.cid, ym, pid);
    }
  } catch (e) { console.error(e); } finally { loading = false; render(); }
}

// ---------- render ----------
let pending = false;
function render() {
  const ae = document.activeElement;
  const keepChat = ae && ae.id === "ntext" && S.view === "chat" ? ae.value : null;
  if (keepChat === null && ae && root.contains(ae) && ["TEXTAREA", "INPUT"].includes(ae.tagName) && !S.lock) { pending = true; return; }
  pending = false;
  root.innerHTML = view() + (DEMO && S.user && !S.lock ? demoPanel() : "");
  if (keepChat !== null) { const el = document.getElementById("ntext"); if (el) { el.value = keepChat; el.focus(); } }
  if (S.view === "chat" && !S.lock) { const l = document.getElementById("chatend"); l?.scrollIntoView({ block: "end" }); }
}
document.addEventListener("focusout", () => { if (pending) setTimeout(render, 80); });
function toast(msg) { S.toast = msg; render(); setTimeout(() => { S.toast = ""; render(); }, 2600); }

const MAIN = ["home", "checkin", "snaps", "chat", "more"];
function view() {
  if (S.lock) return lockView();
  if (!S.ready) return `<div class="center">${tom("peek", "tom lg bounce")}<p class="muted">Loading…</p></div>`;
  if (!S.user) return loginView();
  if (!S.cid || !S.couple) return pairView();
  if (!paired()) return inviteView();
  const views = { home: homeView, checkin: checkinView, snaps: snapsView, chat: chatView, more: moreView, goals: goalsView, bucket: bucketView, dates: datesView, history: historyView, settings: settingsView };
  const body = (views[S.view] || homeView)();
  const navOn = (v) => (S.view === v || (v === "more" && !MAIN.includes(S.view)) || (v === "checkin" && S.view === "history") ? "on" : "");
  return `<main class="page">${body}</main>
  <nav class="nav" aria-label="Main navigation">
    <button class="${navOn("home")}" data-act="nav" data-v="home" aria-label="Home">${ico("home")}</button>
    <button class="${navOn("checkin")}" data-act="nav" data-v="checkin" aria-label="Check-in">${ico("cal")}</button>
    <button class="${navOn("snaps")}" data-act="nav" data-v="snaps" aria-label="Snaps">${ico("cam")}${unseen() ? `<i class="badge"></i>` : ""}</button>
    <button class="${navOn("chat")}" data-act="nav" data-v="chat" aria-label="Chat">${ico("chat")}</button>
    <button class="${navOn("more")}" data-act="nav" data-v="more" aria-label="More">${ico("grid")}</button>
  </nav>
  ${S.compose ? composeView() : ""}${S.viewer ? viewerView() : ""}${S.busy ? `<div class="toast">One moment…</div>` : ""}${S.toast ? `<div class="toast">${esc(S.toast)}</div>` : ""}`;
}
const titlebar = (title, sub, back = "more", right = "") => `<header class="titlebar">${back ? `<button class="back" data-act="nav" data-v="${back}" aria-label="Back">${ico("back")}</button>` : ""}<div class="grow"><h1 class="h1">${title}</h1>${sub ? `<div class="lbl muted">${sub}</div>` : ""}</div>${right}</header>`;

// ---------- lock ----------
function lockView() {
  const L = S.lock, title = L.mode === "set" ? "Choose a 4-digit code" : L.mode === "confirm" ? "Type it once more" : "Enter your code";
  const sub = L.mode === "unlock" ? (S.couple ? `Private space for ${esc(myName())} &amp; ${esc(pName())}` : "Private space for just the two of you") : "This code locks BP19 on this phone only";
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", L.mode === "unlock" ? "" : "×", "0", "⌫"];
  return `<div class="lock">${tom("wave", "tom lg")}<div class="h1">BP19</div><div class="h2">${title}</div><p class="muted small" style="margin:0">${sub}</p>
  <div class="dots ${L.shake ? "shake" : ""}">${[0, 1, 2, 3].map((i) => `<i class="${i < L.buf.length ? "on" : ""}"></i>`).join("")}</div>
  <div class="pad">${keys.map((k) => (k ? `<button data-act="pin" data-k="${k}" aria-label="${k === "⌫" ? "Delete" : k === "×" ? "Cancel" : k}">${k}</button>` : `<button class="blank" aria-hidden="true"></button>`)).join("")}</div></div>`;
}

// ---------- onboarding ----------
function loginView() {
  return `<div class="center"><img src="/icons/logo.png" alt="BP19" style="width:120px;height:120px;border-radius:32px;box-shadow:var(--shadow)"><h1 class="h1">${APP_NAME}</h1>
  <p class="muted">A tiny private place for just the two of you.<br>Snaps, chat, dreams and one honest check-in a month.</p>
  <button class="btn" data-act="signin">Continue with Google</button>${S.err ? `<p class="err">${esc(S.err)}</p>` : ""}${DEMO ? '<p class="muted small">demo mode</p>' : ""}</div>`;
}
function pairView() {
  return `<div class="center">${tom("greet", "tom lg")}<h1 class="h1">Hi ${esc(first(S.user.name))}!</h1>
  <p class="muted">Let's connect the two of you. One person creates your space, the other joins with the code.</p>
  <button class="btn" data-act="create">Create our space</button>
  <div class="muted small">or join your partner</div>
  <input id="code" class="in" style="max-width:340px" placeholder="Partner's code" maxlength="9" autocapitalize="characters" autocomplete="off">
  <button class="btn ghost" data-act="join">Join</button>${S.err ? `<p class="err">${esc(S.err)}</p>` : ""}
  <button class="link" data-act="logout">Sign out</button></div>`;
}
function inviteView() {
  const code = S.cid.replace(/(.{4})(.{4})/, "$1-$2");
  return `<div class="center">${tom("wave", "tom lg bounce")}<h1 class="h1">Almost there!</h1>
  <p class="muted">Send this code to your partner. They open BP19, sign in with Google and choose Join.</p>
  <div class="code">${code}</div>
  <button class="btn" data-act="share">Share the code</button><button class="btn ghost" data-act="copycode">Copy code</button>
  <p class="muted small">Waiting for them to join…</p><button class="link" data-act="logout">Sign out</button></div>`;
}

// ---------- home ----------
function statusChips(ym) {
  const c = (ok, label) => `<span class="chip ${ok ? "ok" : ""}">${ico(ok ? "check" : "clock", "ico sm")}${label}</span>`;
  return `<div class="chips">${c(iSubmitted(ym), iSubmitted(ym) ? "You sealed" : "You: not yet")}${c(pSubmitted(ym), pSubmitted(ym) ? `${esc(pName())} sealed` : `Waiting for ${esc(pName())}`)}</div>`;
}
function homeView() {
  const c = cycle(), left = daysLeft(), done = complete(S.months[c.ym]);
  const dateLine = NOW.toLocaleString("en-IN", { weekday: "long", month: "short", day: "numeric" });
  const iOSHint = /iphone|ipad/i.test(navigator.userAgent) && !navigator.standalone && !DEMO
    ? `<div class="card small"><div>📱 On iPhone: tap <b>Share → Add to Home Screen</b>, then open BP19 from your home screen to get reminders.</div></div>` : "";
  const big = c.open ? (done ? `<span class="h2">Both sealed 💞</span>` : `<span class="display">Today</span><span class="h2">is check-in day</span>`)
    : `<span class="display">${left}</span><span class="h2">${left === 1 ? "day left" : "days left"}</span>`;
  const lastNote = S.notes.find((n) => n.from !== me());
  const dreamsDone = S.bucket.filter((b) => b.done).length;
  const cta = c.open && !iSubmitted(c.ym) ? `Write ${dayName(nextReviewDate())} check-in` : done ? "Read our check-in" : c.open ? "See check-in" : "Start my draft";
  return `${iOSHint}
  <header class="top"><div class="who">${logo()}<div style="min-width:0"><div class="lbl muted">${esc(dateLine)}</div><h1 class="h1">Hi, ${esc(myName())} &amp; ${esc(pName())}</h1></div></div>${tom("greet")}</header>
  <div class="together">${ico("heart", "ico sm")}<span class="muted">Together</span><b data-together>${together()}</b></div>
  <section class="card t-lav"><div class="lbl sub">Monthly check-in · The ${ordinal(reviewDay())}${c.late ? " · still open" : ""}</div>
    <div class="row" style="align-items:baseline;gap:8px">${big}</div>${statusChips(c.ym)}</section>
  <h2 class="h2">Your space</h2>
  <div class="bento">
    <button class="tile-card peach" data-act="nav" data-v="goals"><div class="bubble-ico">${ico("flame")}</div><div><div class="h2">Goals</div><div class="lbl" style="opacity:.8">${streak()}-day streak</div></div></button>
    <button class="tile-card sky" data-act="nav" data-v="snaps">${unseen() ? `<i class="dot"></i>` : ""}<div class="bubble-ico">${ico("cam")}</div><div><div class="h2">Snaps</div><div class="lbl" style="opacity:.8">${live().filter(isNew).length ? `${live().filter(isNew).length} new from ${esc(pName())}` : "Send a snap"}</div></div></button>
    <button class="tile-card blush" data-act="nav" data-v="chat"><div class="bubble-ico">${ico("chat")}</div><div><div class="h2">Chat</div><div class="lbl" style="opacity:.8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${lastNote ? `"${esc(lastNote.text)}"` : "Say hi"}</div></div></button>
    <button class="tile-card mint" data-act="nav" data-v="bucket"><div class="bubble-ico">${ico("heart")}</div><div><div class="h2">Bucket list</div><div class="lbl" style="opacity:.8">${dreamsDone} of ${S.bucket.length} dreams</div></div></button>
  </div>
  <button class="btn" data-act="nav" data-v="checkin">${cta}</button>`;
}

// ---------- check-in ----------
const STEPS = [
  { k: "liked", t: "What I loved this month", ph: () => `Things ${esc(pName())} did that made me smile…` },
  { k: "change", t: "What I'd like to change", ph: () => "Something that bothered me, said gently…" },
  { k: "improve", t: "What I'll improve", ph: () => "My side of it, what I'll handle differently…" },
  { k: "affected", t: "What affected me", ph: () => "Anything outside us that weighed on me this month…" },
  { k: "mood", t: "This month's mood" },
  { k: "photos", t: "Moments from the month" }
];
function entryCard(title, e, tint) {
  if (!e) return "";
  return `<section class="card ${tint} entry"><div class="row between"><h3 class="h2">${title}</h3><span style="font-size:26px">${esc(e.mood || "")}</span></div>
  <div class="q">💗 What I loved</div><p>${nl(e.liked)}</p>
  <div class="q">🌧️ What I'd like to change</div><p>${nl(e.change)}</p>
  <div class="q">🌱 What I'll improve</div><p>${nl(e.improve)}</p>
  ${e.affected ? `<div class="q">🫶 What affected me</div><p>${nl(e.affected)}</p>` : ""}
  ${e.tracker?.length ? `<div class="q">✅ Goals I worked on</div><div class="chips">${e.tracker.map((t) => `<span class="chip">${esc(t.emoji)} ${esc(t.title)} <b>${t.days}d</b></span>`).join("")}</div>` : ""}
  ${e.photos?.length ? `<div class="q">📷 Moments</div><div class="phs">${e.photos.map((p) => `<div class="ph"><img src="${p}" data-act="zoomimg" alt=""></div>`).join("")}</div>` : ""}</section>`;
}
function checkinView() {
  const c = cycle(), ym = c.ym, mine = S.entries[ym]?.me, theirs = S.entries[ym]?.partner;
  const pastBtn = `<button class="btn ghost" data-act="nav" data-v="history">${ico("book")} Past months</button>`;
  if (complete(S.months[ym])) {
    return `${titlebar(monthName(ym), "Unlocked for both of you", "")}${S.celebrate === ym ? `<div class="confetti">🎉💞✨🎊💗</div>` : ""}
    <div class="row">${tom("party")}<p class="muted" style="margin:0">You both sealed. Here's what each of you wrote 💞</p></div>
    ${entryCard(`From ${esc(pName())}`, theirs, "t-blush")}${entryCard("From me", mine, "t-sky")}${!theirs ? `<p class="muted">Opening…</p>` : ""}${pastBtn}`;
  }
  if (iSubmitted(ym)) {
    return `${titlebar(monthName(ym), "Sealed", "")}<section class="card t-lav" style="align-items:center;text-align:center">${tom("cover", "tom lg")}<h3 class="h2" style="margin:0">Sealed &amp; waiting</h3>
    <p style="margin:0">You can read each other's entries once you've both sealed. ${esc(pName())} can't see yours yet.</p>${statusChips(ym)}</section>
    ${mine ? `<details class="card"><summary class="b">Peek at what I wrote</summary>${entryCard("My entry", mine, "")}</details>` : ""}${pastBtn}`;
  }
  const open = c.open, st = STEPS[S.step], last = S.step === STEPS.length - 1;
  let body;
  if (st.k === "mood") body = `<div class="moods">${["🥰", "😊", "😌", "🥹", "😔", "😤"].map((m) => `<button class="mood ${S.draft.mood === m ? "on" : ""}" data-act="mood" data-m="${m}">${m}</button>`).join("")}</div>`;
  else if (st.k === "photos") body = `<div class="lbl muted">Photos (${S.photos.length}/3, optional)</div><div class="phs">${S.photos.map((ph, i) => `<div class="ph"><img src="${ph}" alt=""><button class="x" data-act="rmphoto" data-i="${i}" aria-label="Remove">✕</button></div>`).join("")}${S.photos.length < 3 ? `<button class="add" data-act="addphoto" aria-label="Add photo">${ico("plus")}</button>` : ""}</div>`;
  else body = `<textarea class="in" data-f="${st.k}" rows="6" placeholder="${st.ph()}">${esc(S.draft[st.k])}</textarea>`;
  const nextNames = STEPS.slice(S.step + 1, S.step + 4).map((s) => s.t.replace(/^What I('d like to| I'll|'ll)? ?/, "")).join(" · ");
  return `${titlebar(monthName(ym), `${dayName(open ? NOW : nextReviewDate())} · Step ${S.step + 1} of ${STEPS.length}`, "")}
  <div class="steps">${STEPS.map((_, i) => `<i class="${i <= S.step ? "on" : ""}"></i>`).join("")}</div>
  <div class="row">${tom("cover")}<p class="small muted" style="margin:0">${esc(petName())} is covering their eyes. Your entry stays private until you both seal.</p></div>
  ${!open ? `<div class="card small"><div>✍️ Check-in opens on <b>${dayName(nextReviewDate())}</b>. Your draft saves on this phone until then.</div></div>` : ""}
  <section class="card"><div class="h2">${st.t}</div>${body}</section>
  <div class="row">${S.step > 0 ? `<button class="btn ghost sm" data-act="step" data-d="-1">Back</button>` : ""}
  ${last ? `<button class="btn" data-act="submit" ${open ? "" : "disabled"}>${open ? "Seal my entry" : "Opens on " + dayName(nextReviewDate())}</button>` : `<button class="btn" data-act="step" data-d="1">Next</button>`}</div>
  ${last ? `<p class="small muted" style="text-align:center;margin:0">Once sealed, your entry cannot be edited.</p>` : nextNames ? `<p class="small muted" style="text-align:center;margin:0">Next: ${esc(nextNames)}</p>` : ""}
  ${pastBtn}`;
}

// ---------- goals ----------
function goalsView() {
  const emojis = ["💬", "📵", "🤗", "⏰", "🥗", "🧘", "📚", "💪", "🙏", "🌷"];
  const sk = streak(), avg = S.goals.length ? S.goals.reduce((a, g) => a + goalStats(g, YM).ratio, 0) / S.goals.length : 0;
  return `${titlebar("My goals", `Little things I'm doing for ${esc(pName())}`)}
  <section class="card t-peach"><div class="row between"><div><div class="lbl sub">Streak</div><div class="row" style="align-items:baseline;gap:6px"><span class="display">${sk}</span><span class="h2">days</span></div></div><span style="font-size:56px">${plant(avg)}</span></div><div class="b">${plantText(avg)}</div></section>
  <h2 class="h2">Today's habits</h2>
  ${S.goals.map((g) => { const s = goalStats(g, YM), done = (g.ticks || []).includes(TODAY);
    return `<section class="card"><div class="habit"><span class="em">${esc(g.emoji)}</span><div class="grow"><div class="b">${esc(g.title)}</div><div class="small muted">${s.days} day${s.days === 1 ? "" : "s"} this month</div></div>
    <button class="tick ${done ? "on" : ""}" data-act="tick" data-g="${g.id}" data-on="${done ? 0 : 1}">${done ? "Done ✓" : "Tick"}</button></div>
    <div class="bar"><i style="width:${Math.round(Math.min(1, s.ratio) * 100)}%"></i></div><button class="link small" style="align-self:flex-start" data-act="delgoal" data-g="${g.id}">remove</button></section>`; }).join("") || `<div class="card empty">${tom("peek")}<div>No goals yet. Add your first one below.</div></div>`}
  <section class="card"><div class="h2">Add daily goal</div><div class="moods">${emojis.map((e) => `<button class="mood ${S.newEmoji === e ? "on" : ""}" data-act="emoji" data-e="${e}">${e}</button>`).join("")}</div>
  <input id="gtitle" class="in" maxlength="60" placeholder="e.g. 15-min phone-free walk"><button class="btn" data-act="addgoal">Add daily goal</button></section>
  <p class="small muted">${esc(pName())} sees your month of ticks on check-in day.</p>`;
}

// ---------- snaps ----------
const RX = ["❤️", "😂", "😮", "🥺", "🔥"];
const rxText = (m) => Object.entries(m.reactions || {}).map(([u, e]) => `${e} ${u === me() ? "You" : esc(pName())}`).join("  ·  ");
function tile(m) {
  const mine = m.from === me(), rx = Object.values(m.reactions || {}).join("");
  return `<button class="snap" data-act="openmem" data-id="${m.id}"><img src="${m.thumb}" alt="">${isNew(m) ? `<span class="new">New</span>` : ""}
  <div class="lab"><span>${mine ? "You" : esc(pName())}${rx ? " " + rx : ""}</span><span>${m.saved ? "Saved" : hoursLeft(m) + "h left"}</span></div></button>`;
}
function snapsView() {
  const T = S.memTab === "saved" ? "saved" : "snaps";
  const list = live().filter((m) => (T === "saved" ? m.saved : !m.saved));
  return `${titlebar("Snaps", "Unsaved snaps vanish after 24 hours", "")}
  <div class="seg"><button class="${T === "snaps" ? "on" : ""}" data-act="memtab" data-t="snaps">Recent</button><button class="${T === "saved" ? "on" : ""}" data-act="memtab" data-t="saved">Saved</button></div>
  ${list.length ? `<div class="grid">${list.map(tile).join("")}</div>` : `<div class="card empty">${tom("peek")}<div>${T === "saved" ? "Nothing saved yet. Open a snap and tap Save to keep it forever." : "Nothing here yet. Send the first snap!"}</div></div>`}
  <div class="row"><button class="btn" data-act="camera">${ico("cam")} Send a snap</button><button class="btn ghost sm" style="height:56px" data-act="gallery">Gallery</button></div>`;
}
function composeView() {
  return `<div class="overlay"><img src="${S.compose.full}" alt=""><div class="bar2"><button class="pillbtn" data-act="cancelcompose">✕ Cancel</button></div>
  <div class="foot"><input id="cap" class="in capin" maxlength="120" placeholder="Add a caption…" value="${esc(S.compose.caption)}">
  <button class="btn" data-act="sendsnap">Send to ${esc(pName())} ${ico("send", "ico sm")}</button></div></div>`;
}
function viewerView() {
  const v = S.viewer, m = v.id ? S.memories.find((x) => x.id === v.id) : null;
  if (!m) return `<div class="overlay"><img src="${v.src}" alt=""><div class="bar2"><button class="pillbtn" data-act="closeviewer">✕ Close</button></div></div>`;
  const mineRx = m.reactions?.[me()], own = m.from === me();
  return `<div class="overlay"><img src="${v.src}" alt=""><div class="bar2"><button class="pillbtn" data-act="closeviewer">✕ Close</button>
  <span style="display:flex;gap:8px">${m.saved ? `<span class="pillbtn on" style="display:inline-flex;align-items:center">Saved</span>` : `<button class="pillbtn" data-act="savemem" data-id="${m.id}">Save</button>`}${own ? `<button class="pillbtn" data-act="delmem" data-id="${m.id}" aria-label="Delete">${ico("trash", "ico sm")}</button>` : ""}</span></div>
  <div class="foot">${m.caption ? `<div class="cap">${esc(m.caption)}</div>` : ""}${rxText(m) ? `<div class="small">${rxText(m)}</div>` : ""}
  <div class="rxrow">${RX.map((e) => `<button class="rxb ${mineRx === e ? "on" : ""}" data-act="react" data-id="${m.id}" data-e="${e}">${e}</button>`).join("")}</div>
  <div class="small" style="opacity:.75">${m.saved ? "Saved forever" : hoursLeft(m) + "h left · tap Save to keep"}</div></div></div>`;
}

// ---------- chat ----------
function chatView() {
  const list = [...S.notes].sort((a, b) => a.at - b.at);
  let lastDay = "";
  const items = list.map((n) => {
    const d = new Date(n.at), day = d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    const sep = day !== lastDay ? `<div class="daysep">${day === new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short" }) ? "Today" : day}</div>` : "";
    lastDay = day;
    return `${sep}<div class="msg ${n.from === me() ? "me" : "them"}"><p>${nl(n.text)}</p><div class="t">${d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</div></div>`;
  }).join("");
  return `${titlebar(esc(pName()), "Just us two", "")}
  <div class="chatlist">${items || `<div class="card empty">${tom("peek")}<div>No messages yet. Say something sweet.</div></div>`}<div id="chatend"></div></div>
  <div class="composer"><input id="ntext" class="in" maxlength="500" placeholder="Message ${esc(pName())}…" enterkeyhint="send" autocomplete="off"><button class="send" data-act="sendnote" aria-label="Send">${ico("send")}</button></div>`;
}

// ---------- more ----------
function moreView() {
  const chev = `<span style="display:inline-flex;transform:rotate(180deg)">${ico("back", "ico sm")}</span>`;
  const item = (v, icon, color, title, sub) => `<button class="menu-item" data-act="nav" data-v="${v}"><span class="mi" style="background:var(--${color})">${ico(icon)}</span><span class="grow">${title}<div class="small muted" style="font-weight:600">${sub}</div></span>${chev}</button>`;
  return `${titlebar("More", "", "")}
  <div class="list">${item("goals", "flame", "peach", "My goals", `${streak()}-day streak`)}${item("bucket", "heart", "mint", "Bucket list", `${S.bucket.filter((b) => b.done).length} of ${S.bucket.length} dreams`)}
  ${item("dates", "spark", "lavender", "Date ideas", "Pick one for us")}${item("history", "book", "sky", "Past months", "Our check-ins")}${item("settings", "gear", "blush", "Settings", "Lock, theme, reminders")}</div>`;
}

// ---------- bucket list ----------
const CATS = ["Travel", "Home", "Food", "Adventure", "Learn", "Someday"];
function bucketView() {
  const done = S.bucket.filter((b) => b.done).length;
  const by = (u) => (u === me() ? "You" : esc(pName()));
  const items = [...S.bucket].sort((a, b) => (a.done === b.done ? a.at - b.at : a.done ? -1 : 1));
  const all = S.bucket.length > 0 && done === S.bucket.length;
  return `${titlebar("Bucket list", `${done} of ${S.bucket.length} dreams completed`)}
  <div class="row">${tom(all ? "party" : "greet")}<p class="b" style="margin:0">${all ? "Every dream ticked! Add a new one." : S.bucket.length ? `${esc(petName())} is keeping our dreams safe. Tick one when it comes true.` : `${esc(petName())} will keep every dream safe for us.`}</p></div>
  ${items.map((b) => `<section class="card ${b.done ? "t-mint" : ""}"><div class="dream ${b.done ? "done" : ""}"><button class="check ${b.done ? "on" : ""}" data-act="dream" data-id="${b.id}" data-on="${b.done ? 0 : 1}" aria-label="Done">${b.done ? ico("check", "ico sm") : ""}</button>
  <div class="grow"><div class="b title">${esc(b.title)}</div><div class="small muted">${b.done ? `Done · ${shortDate(b.doneOn)}` : `${esc(b.cat || "Someday")} · Added by ${by(b.by)}`}</div></div>
  ${b.done ? "❤️" : `<button class="link small" data-act="deldream" data-id="${b.id}">remove</button>`}</div></section>`).join("") || `<div class="card empty">${tom("peek")}<div>No dreams yet. What do you want to do together?</div></div>`}
  <section class="card"><div class="h2">Add a dream</div><input id="dtitle" class="in" maxlength="80" placeholder="e.g. Watch sunrise from Nandi Hills">
  <div class="chips">${CATS.map((c) => `<button class="chip ${S.dreamCat === c ? "on" : ""}" data-act="dcat" data-c="${c}">${c}</button>`).join("")}</div>
  <button class="btn" data-act="adddream">Add dream</button></section>`;
}

// ---------- date ideas ----------
const IDEAS = [
  { id: "book", tag: "Cozy", cost: "Under ₹800 · 2 hours", t: "Pick a book for each other", d: "Split up for 20 minutes in a bookstore and surprise each other over hot chocolate." },
  { id: "sunrise", tag: "Outdoors", cost: "Free · early morning", t: "Catch a sunrise together", d: "Find the closest hill or terrace, bring a flask of coffee and watch the sky change." },
  { id: "cook", tag: "Home", cost: "Under ₹500 · evening", t: "Cook a dish neither of you has made", d: "Pick a cuisine you've never cooked, shop together, and laugh through the mess." },
  { id: "street", tag: "Food", cost: "Under ₹600 · 2 hours", t: "Street food crawl", d: "Pick one area and try one thing from five different stalls. Rate them all." },
  { id: "letters", tag: "Cozy", cost: "Free · 1 hour", t: "Write letters to open next year", d: "Write to each other about this year, seal them, and open them on 19 March." },
  { id: "museum", tag: "Explore", cost: "Under ₹400 · half day", t: "Museum or gallery hour", d: "Each picks a favourite piece and explains why it reminds them of the other." },
  { id: "pottery", tag: "Learn", cost: "₹1,500-2,500 · 2 hours", t: "Try a pottery class", d: "Make a mug for each other. Keep them, however wonky." },
  { id: "picnic", tag: "Outdoors", cost: "Under ₹700 · afternoon", t: "Park picnic, no phones", d: "Pack homemade snacks, a sheet and a card game. Phones stay in the bag." },
  { id: "movie", tag: "Home", cost: "Free · evening", t: "Childhood movie swap", d: "Each picks a movie you loved as a kid. Popcorn and blankets mandatory." },
  { id: "photo", tag: "Explore", cost: "Free · 2 hours", t: "Photo walk challenge", d: "Pick 5 themes (yellow, old, tiny, love, funny) and find each in your city." },
  { id: "dance", tag: "Learn", cost: "Free · 1 hour", t: "Learn a dance from YouTube", d: "Pick a couple's dance tutorial and record your final attempt for the snaps." },
  { id: "stars", tag: "Outdoors", cost: "Free · night", t: "Stargazing on the terrace", d: "Use a free star app, bring a blanket and find three constellations together." },
  { id: "cafe", tag: "Food", cost: "Under ₹800 · 2 hours", t: "New café, old questions", d: "Try a café you've never been to and ask each other 10 questions from your first date." },
  { id: "plant", tag: "Home", cost: "Under ₹400 · 1 hour", t: "Adopt a plant together", d: "Pick one, name it, and make it the official BP19 plant." },
  { id: "drive", tag: "Explore", cost: "Fuel · half day", t: "Unplanned drive", d: "Take turns choosing left or right at each junction for an hour. Eat wherever you end up." },
  { id: "spa", tag: "Cozy", cost: "Under ₹600 · evening", t: "At-home spa night", d: "Face masks, foot soak, a playlist and no screens for two hours." }
];
function datesView() {
  const n = IDEAS.length, i = ((S.ideaIdx % n) + n) % n, idea = IDEAS[i], doneOn = S.couple?.datesDone?.[idea.id];
  const doneCount = Object.keys(S.couple?.datesDone || {}).length;
  return `${titlebar("Date ideas", `${i + 1} of ${n} · ${doneCount} done together`)}
  <section class="card t-lav idea"><div class="row between"><span class="chip">${esc(idea.tag)}</span><span class="lbl">${esc(idea.cost)}</span></div>
  <div class="big">${esc(idea.t)}</div><p style="margin:0">${esc(idea.d)}</p>
  ${doneOn ? `<span class="chip ok" style="align-self:flex-start">${ico("check", "ico sm")} Done · ${shortDate(doneOn)}</span>` : ""}
  <div class="row"><button class="iconbtn" data-act="idea" data-d="-1" aria-label="Previous">${ico("back")}</button><span class="grow"></span>
  <button class="btn ghost sm" data-act="ideadone" data-id="${idea.id}" data-on="${doneOn ? 0 : 1}">${doneOn ? "Undo" : "We did this"}</button>
  <button class="iconbtn" data-act="idea" data-d="1" aria-label="Next" style="transform:rotate(180deg)">${ico("back")}</button></div></section>
  <button class="btn" data-act="ideapick">${ico("shuffle")} Pick one for us</button>`;
}

// ---------- history ----------
function historyView() {
  const list = Object.keys(S.months).filter((ym) => complete(S.months[ym])).sort().reverse();
  return `${titlebar("Past months", "Every check-in you've shared", "checkin")}${list.length ? list.map((ym) => `<section class="card"><button class="acc" data-act="expand" data-ym="${ym}"><span class="h2">${monthName(ym)}</span><span>${S.expanded === ym ? "▲" : "▼"}</span></button>
  ${S.expanded === ym ? `${entryCard(`From ${esc(pName())}`, S.entries[ym]?.partner, "t-blush")}${entryCard("From me", S.entries[ym]?.me, "t-sky")}` : ""}</section>`).join("") : `<div class="card empty">${tom("peek")}<div>Your shared months will be saved here after your first check-in together.</div></div>`}`;
}

// ---------- settings ----------
function settingsView() {
  const code = S.cid.replace(/(.{4})(.{4})/, "$1-$2"), theme = document.documentElement.dataset.theme;
  return `${titlebar("Settings", "")}
  <section class="card t-blush" style="align-items:center;text-align:center">${logo()}<div class="h2">${esc(myName())} &amp; ${esc(pName())}</div>
  <div class="lbl">Together since ${SINCE_TEXT} · BP19</div><div class="together" style="align-self:center;margin:0">${ico("heart", "ico sm")}<b data-together>${together()}</b></div></section>
  <section class="card"><div class="setrow"><div class="grow"><div class="b">App lock (PIN)</div><div class="small muted">Require a 4-digit code on open, this phone only</div></div><button class="switch ${pinSet() ? "on" : ""}" data-act="pinswitch" aria-label="App lock"></button></div></section>
  <section class="card"><div class="setrow"><div class="grow"><div class="b">Monthly reminders</div><div class="small muted">Gentle ping the day before and on the ${ordinal(reviewDay())}, and when ${esc(pName())} seals</div></div><button class="btn ghost sm" data-act="push">${lsGet("bp-push", "") === "1" ? "On ✓" : "Turn on"}</button></div>${S.pushMsg ? `<p class="small muted" style="margin:0">${esc(S.pushMsg)}</p>` : ""}</section>
  <section class="card"><div class="b">Our pet's name</div><div class="setrow">${tom("greet")}<input id="petname" class="in grow" maxlength="14" value="${esc(petName())}" placeholder="Tom" autocomplete="off"><button class="btn ghost sm" data-act="savepet">Save</button></div></section>
  <section class="card"><div class="b">Theme</div><div class="seg"><button class="${theme === "light" ? "on" : ""}" data-act="theme" data-t="light">Light</button><button class="${theme === "dark" ? "on" : ""}" data-act="theme" data-t="dark">Black</button></div></section>
  <section class="card"><div class="setrow"><div class="grow"><div class="b">Check-in day</div><div class="small muted">Monthly reflection day</div></div>
  <select id="rday" class="in" style="width:96px">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${i + 1 === reviewDay() ? "selected" : ""}>${ordinal(i + 1)}</option>`).join("")}</select></div></section>
  <p class="small muted" style="margin:0">Couple code: <b>${code}</b></p>
  <button class="btn ghost" data-act="logout">Sign out</button>`;
}

function demoPanel() {
  return `<div class="demo"><b>demo</b><button data-act="d-join">partner joins</button><button data-act="d-submit">partner submits</button><button data-act="d-note">partner note</button><button data-act="d-snap">partner snap</button><button data-act="d-reset">reset</button></div>`;
}

// ---------- events ----------
async function pinKey(k) {
  const L = S.lock; if (!L) return;
  if (k === "×") { S.lock = null; return render(); }
  if (k === "⌫") { L.buf = L.buf.slice(0, -1); return render(); }
  if (L.buf.length >= 4) return;
  L.buf += k; L.shake = false; render();
  if (L.buf.length < 4) return;
  if (L.mode === "unlock") {
    if ((await hashPin(L.buf)) === lsGet("bp-pin", "")) { unlocked = true; try { sessionStorage.setItem("bp-unlocked", "1"); } catch {} S.lock = null; render(); }
    else { L.buf = ""; L.shake = true; render(); }
  } else if (L.mode === "set") { L.first = L.buf; L.buf = ""; L.mode = "confirm"; render(); }
  else if (L.mode === "confirm") {
    if (L.buf === L.first) { lsSet("bp-pin", await hashPin(L.buf)); unlocked = true; try { sessionStorage.setItem("bp-unlocked", "1"); } catch {} S.lock = null; toast("App lock is on 🔒"); }
    else { S.lock = { mode: "set", buf: "", first: "", shake: true }; render(); }
  }
}
const act = {
  nav: (t) => { S.view = t.dataset.v; if (S.view !== "checkin") S.celebrate = null; render(); window.scrollTo(0, 0); },
  signin: async () => { try { S.err = ""; await B.signIn(); } catch (e) { S.err = e.message; render(); } },
  logout: async () => { await B.logout(); },
  create: async () => { try { S.err = ""; const cid = await B.createCouple(S.user); attach(cid); } catch (e) { S.err = e.message; render(); } },
  join: async () => {
    const v = document.getElementById("code")?.value || ""; if (v.replace(/[^A-Za-z0-9]/g, "").length !== 8) { S.err = "Please enter the 8-character code."; return render(); }
    try { S.err = ""; const cid = await B.joinCouple(S.user, v); attach(cid); } catch (e) { S.err = "Couldn't join with that code. Check it and try again."; console.error(e); render(); }
  },
  copycode: async () => { await navigator.clipboard?.writeText(S.cid.replace(/(.{4})(.{4})/, "$1-$2")); toast("Code copied 💗"); },
  share: async () => {
    const code = S.cid.replace(/(.{4})(.{4})/, "$1-$2"), text = `Join me on ${APP_NAME} 💌 Open ${location.origin} and use code ${code}`;
    if (navigator.share) { try { await navigator.share({ text }); } catch {} } else { await navigator.clipboard?.writeText(text); toast("Invite copied 💗"); }
  },
  savepet: async () => { const v = (document.getElementById("petname")?.value || "").trim().slice(0, 14); if (!v) return toast("Give your pet a name"); try { await B.updateCouple(S.cid, { petName: v }); toast(`Say hi to ${v} 💛`); } catch (e) { console.error(e); toast("Couldn't save the name"); } },
  pin: (t) => pinKey(t.dataset.k),
  pinswitch: () => {
    if (pinSet()) { if (confirm("Turn off the app lock on this phone?")) { lsDel("bp-pin"); toast("App lock is off"); render(); } }
    else { S.lock = { mode: "set", buf: "", first: "", shake: false }; render(); }
  },
  theme: (t) => { lsSet("bp-theme", t.dataset.t); applyTheme(); render(); },
  step: (t) => { document.activeElement?.blur?.(); S.step = Math.max(0, Math.min(STEPS.length - 1, S.step + Number(t.dataset.d))); render(); window.scrollTo(0, 0); },
  mood: (t) => { S.draft.mood = t.dataset.m; saveDraft(cycle().ym); render(); },
  emoji: (t) => { S.newEmoji = t.dataset.e; render(); },
  addphoto: () => phIn.click(),
  rmphoto: (t) => { S.photos.splice(Number(t.dataset.i), 1); savePhotos(cycle().ym); render(); },
  submit: async () => {
    const c = cycle(); if (!c.open) return;
    const d = { ...S.draft };
    if (![d.liked, d.change, d.improve, d.affected].some((x) => (x || "").trim().length > 1)) return toast("Write something first 💭");
    if (!confirm(`Seal your ${monthName(c.ym)} entry?\n\nYou won't be able to edit it. ${pName()} will only see it once you've both sealed.`)) return;
    try {
      const data = { liked: d.liked.trim(), change: d.change.trim(), improve: d.improve.trim(), affected: (d.affected || "").trim(), mood: d.mood, tracker: snapshot(c.ym) };
      if (S.photos.length) data.photos = [...S.photos];
      S.busy = true; render();
      await B.submitEntry(S.cid, c.ym, me(), data);
      try { localStorage.removeItem(draftKey(c.ym)); localStorage.removeItem(phKey(c.ym)); } catch {}
      S.photos = []; S.step = 0; S.entries[c.ym] = {}; S.busy = false; await loadEntries(); toast("Sealed 💌");
    } catch (e) { console.error(e); S.busy = false; toast("Couldn't save. Please try again."); }
  },
  tick: async (t) => { try { await B.setTick(S.cid, t.dataset.g, TODAY, t.dataset.on === "1"); } catch (e) { toast("Couldn't update"); } },
  addgoal: async () => {
    const el = document.getElementById("gtitle"), v = el.value.trim(); if (!v) return toast("Give your goal a name");
    await B.addGoal(S.cid, me(), { title: v, emoji: S.newEmoji || "💬" }); el.value = ""; toast("Goal added 🌱");
  },
  delgoal: async (t) => { if (confirm("Remove this goal?")) await B.deleteGoal(S.cid, t.dataset.g); },
  memtab: (t) => { S.memTab = t.dataset.t; render(); },
  sendnote: async () => { const el = document.getElementById("ntext"), v = el?.value.trim(); if (!v) return; el.value = ""; try { await B.addNote(S.cid, me(), v); } catch (e) { console.error(e); toast("Couldn't send"); } el.focus(); },
  camera: () => camIn.click(),
  gallery: () => galIn.click(),
  cancelcompose: () => { S.compose = null; render(); },
  sendsnap: async () => {
    const c = S.compose; if (!c) return; const cap = document.getElementById("cap"); if (cap) c.caption = cap.value;
    try { S.busy = true; render(); await B.addMemory(S.cid, me(), { caption: c.caption.trim(), thumb: c.thumb, full: c.full }); S.compose = null; S.view = "snaps"; S.memTab = "snaps"; S.busy = false; toast("Snap sent 📸"); }
    catch (e) { console.error(e); S.busy = false; toast("Couldn't send. Please try again."); }
  },
  openmem: async (t) => {
    const m = S.memories.find((x) => x.id === t.dataset.id); if (!m) return;
    markSeen(m.id); S.viewer = { id: m.id, src: m.thumb }; render();
    try { const full = await B.getFull(S.cid, m.id); if (full && S.viewer?.id === m.id) { S.viewer.src = full; render(); } } catch (e) { console.error(e); }
  },
  react: async (t) => {
    const m = S.memories.find((x) => x.id === t.dataset.id); if (!m) return;
    const cur = m.reactions?.[me()], next = cur === t.dataset.e ? null : t.dataset.e;
    try { await B.setReaction(S.cid, m.id, me(), next); } catch (e) { console.error(e); toast("Couldn't react"); }
  },
  savemem: async (t) => { try { await B.saveMemory(S.cid, t.dataset.id); toast("Saved 💾"); } catch (e) { console.error(e); toast("Couldn't save"); } },
  zoomimg: (t) => { S.viewer = { src: t.src }; render(); },
  closeviewer: () => { S.viewer = null; render(); },
  delmem: async (t) => { if (!confirm("Delete this snap for both of you?")) return; try { gone.add(t.dataset.id); await B.deleteMemory(S.cid, t.dataset.id); S.viewer = null; render(); } catch { toast("Couldn't delete"); } },
  expand: (t) => { S.expanded = S.expanded === t.dataset.ym ? null : t.dataset.ym; render(); },
  dcat: (t) => { S.dreamCat = t.dataset.c; const v = document.getElementById("dtitle")?.value || ""; render(); const el = document.getElementById("dtitle"); if (el) el.value = v; },
  adddream: async () => {
    const el = document.getElementById("dtitle"), v = el.value.trim(); if (!v) return toast("Name your dream first ✨");
    try { await B.addDream(S.cid, me(), { title: v, cat: S.dreamCat }); el.value = ""; toast("Dream added ✨"); } catch (e) { console.error(e); toast("Couldn't add"); }
  },
  dream: async (t) => { try { await B.setDreamDone(S.cid, t.dataset.id, t.dataset.on === "1", TODAY); if (t.dataset.on === "1") toast("Dream come true 🎉"); } catch (e) { console.error(e); toast("Couldn't update"); } },
  deldream: async (t) => { if (confirm("Remove this dream?")) { try { await B.deleteDream(S.cid, t.dataset.id); } catch { toast("Couldn't remove"); } } },
  idea: (t) => { S.ideaIdx += Number(t.dataset.d); lsSet("bp-idea", String(S.ideaIdx)); render(); },
  ideapick: () => {
    const done = S.couple?.datesDone || {}, pool = IDEAS.map((x, i) => i).filter((i) => !done[IDEAS[i].id]);
    const from = pool.length ? pool : IDEAS.map((x, i) => i); S.ideaIdx = from[Math.floor(Math.random() * from.length)]; lsSet("bp-idea", String(S.ideaIdx)); render();
  },
  ideadone: async (t) => { try { if (t.dataset.on === "1") { await B.markDateDone(S.cid, t.dataset.id, TODAY); toast("Added to your story 💞"); } else await B.unmarkDateDone(S.cid, t.dataset.id); } catch (e) { console.error(e); toast("Couldn't update"); } },
  push: async () => {
    const r = await B.enablePush(me());
    if (r.ok) lsSet("bp-push", "1");
    S.pushMsg = r.ok ? "Reminders are on for this phone ✅" : { "ios-install": "On iPhone, first tap Share → Add to Home Screen, open BP19 from there, then tap this again.", denied: "Notifications are blocked. Allow them in your phone settings for this app.", unsupported: "This browser doesn't support reminders." }[r.reason] || "Couldn't turn on reminders.";
    render();
  },
  "d-join": () => { B.demo.joinPartner(); }, "d-submit": () => B.demo.partnerSubmit(cycle().ym), "d-note": () => B.demo.partnerNote(), "d-snap": () => B.demo.partnerMemory(), "d-reset": () => B.demo.reset()
};
document.addEventListener("click", (e) => { const t = e.target.closest("[data-act]"); if (t && act[t.dataset.act]) { e.preventDefault(); act[t.dataset.act](t); } });
document.addEventListener("input", (e) => {
  const f = e.target.dataset?.f; if (f) { S.draft[f] = e.target.value; saveDraft(cycle().ym); }
  if (e.target.id === "cap" && S.compose) S.compose.caption = e.target.value;
});
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "ntext") { e.preventDefault(); act.sendnote(); } });
document.addEventListener("change", async (e) => {
  if (e.target.id === "rday") { try { await B.updateCouple(S.cid, { reviewDay: Number(e.target.value) }); toast("Check-in day updated 📅"); } catch { toast("Couldn't update"); } }
});
document.addEventListener("visibilitychange", () => {
  // Lock again when the app comes back after 5+ minutes in the background
  if (document.hidden) { lsSet("bp-hidden-at", String(Date.now())); return; }
  const at = Number(lsGet("bp-hidden-at", "0"));
  if (pinSet() && !S.lock && at && Date.now() - at > 5 * 60000) { unlocked = false; try { sessionStorage.removeItem("bp-unlocked"); } catch {} S.lock = { mode: "unlock", buf: "", first: "", shake: false }; render(); }
});
render();
