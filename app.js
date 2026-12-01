// 90-Day Workout Log app: auth, autosaving log, check-ins, leaderboard.
(function () {
  const { PH, PC, BW, HAB, EX, FOOD, plan, figs, howTo } = window.PLAN;
  const cfg = window.APP_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (d, o) => d.toLocaleDateString("en-US", o || { weekday: "short", month: "short", day: "numeric" });
  const parseDate = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d); };
  const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || !window.supabase) { $("setup").hidden = false; return; }
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

  // ---------- state ----------
  let me = null;            // auth user
  let prof = null;          // profiles row
  let days = {};            // day -> {data, done}
  let weeks = {};           // week -> {weight, waist}
  let cur = 1, tab = (["log", "board", "how", "me"].includes(new URLSearchParams(location.search).get("tab")) ? new URLSearchParams(location.search).get("tab") : "log"), openHow = {}, lbMode = "week", lbRows = null, lbErr = "";
  let saveState = "saved";  // saved | saving | offline | error

  const start = () => parseDate(prof.start_date);
  const todayN = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return Math.min(90, Math.max(1, Math.round((t - start()) / 864e5) + 1)); };
  const P = (n) => plan(n, start());
  const TOTAL = Array.from({ length: 90 }, (_, i) => i + 1).filter((n) => n % 7 !== 0).length;

  // ---------- autosave ----------
  // Every edit goes into a local "dirty" queue (also kept in localStorage so a
  // reload or lost signal never drops it), then is upserted after a short pause.
  const dirty = { days: new Set(), weeks: new Set(), profile: false };
  let timer = null, flushing = false, retryTimer = null;
  const LKEY = () => "wl90-pending-" + me.id;

  function persistLocal() {
    try {
      const pend = { days: {}, weeks: {}, profile: dirty.profile ? prof : null };
      dirty.days.forEach((n) => pend.days[n] = days[n]);
      dirty.weeks.forEach((w) => pend.weeks[w] = weeks[w]);
      localStorage.setItem(LKEY(), JSON.stringify(pend));
    } catch (e) {}
  }
  function markDirty(kind, key) {
    if (kind === "day") dirty.days.add(key);
    else if (kind === "week") dirty.weeks.add(key);
    else dirty.profile = true;
    persistLocal();
    setSave("saving");
    clearTimeout(timer);
    timer = setTimeout(flush, 600);
  }
  async function flush() {
    clearTimeout(timer);
    if (flushing) { timer = setTimeout(flush, 300); return; }
    if (!dirty.days.size && !dirty.weeks.size && !dirty.profile) { setSave("saved"); return; }
    flushing = true;
    const dayKeys = [...dirty.days], weekKeys = [...dirty.weeks], doProfile = dirty.profile;
    dirty.days.clear(); dirty.weeks.clear(); dirty.profile = false;
    try {
      if (doProfile) {
        const { error } = await sb.from("profiles").update({ display_name: prof.display_name, unit: prof.unit, share_weight: prof.share_weight, start_date: prof.start_date, protein_target: prof.protein_target || null }).eq("id", me.id);
        if (error) throw error;
      }
      if (dayKeys.length) {
        const rows = dayKeys.map((n) => ({ user_id: me.id, day: n, data: days[n].data || {}, done: !!days[n].done }));
        const { data, error } = await sb.from("day_logs").upsert(rows).select("day,points");
        if (error) throw error;
        (data || []).forEach((r) => { if (days[r.day]) days[r.day].points = r.points; });
      }
      if (weekKeys.length) {
        const rows = weekKeys.map((w) => ({ user_id: me.id, week: w, weight: num(weeks[w].weight), waist: num(weeks[w].waist) }));
        const { error } = await sb.from("checkins").upsert(rows);
        if (error) throw error;
      }
      flushing = false;
      persistLocal();
      if (dirty.days.size || dirty.weeks.size || dirty.profile) { timer = setTimeout(flush, 300); }
      else { setSave("saved"); lbRows = null; renderTop(); }
    } catch (e) {
      // Put everything back and try again shortly.
      dayKeys.forEach((n) => dirty.days.add(n)); weekKeys.forEach((w) => dirty.weeks.add(w)); if (doProfile) dirty.profile = true;
      flushing = false;
      persistLocal();
      setSave(navigator.onLine === false ? "offline" : "error");
      clearTimeout(retryTimer); retryTimer = setTimeout(flush, 5000);
    }
  }
  const num = (v) => { const x = parseFloat(v); return isNaN(x) ? null : x; };
  function setSave(s) {
    saveState = s;
    const el = $("savestate"); if (!el) return;
    const t = { saved: "✓ Saved", saving: "Saving…", offline: "Offline · will save when you're back", error: "Couldn't save · retrying" }[s];
    el.textContent = t; el.dataset.s = s;
  }
  window.addEventListener("online", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  window.addEventListener("pagehide", flush);
  window.addEventListener("beforeunload", (e) => { if (dirty.days.size || dirty.weeks.size || dirty.profile) { flush(); e.preventDefault(); e.returnValue = ""; } });

  // ---------- progress for a day ----------
  function items(n) {
    const p = P(n), d = (days[n] && days[n].data) || {}, out = [];
    (p.lifts || []).forEach((l) => {
      const s = (d.sets && d.sets[l.e]) || [];
      const filled = Array.from({ length: l.n }, (_, j) => s[j] && String(s[j].r || "").trim() !== "").filter(Boolean).length;
      out.push({ key: l.e, label: l.e, done: !!(d.ex && d.ex[l.e]) || filled >= l.n, filled, of: l.n });
    });
    if (p.cardio) out.push({ key: "__cardio", label: p.kind === "strength" ? "Finisher" : "Cardio", done: !!(d.ex && d.ex.__cardio) || !!(d.cardio && String(d.cardio.min || "").trim()) });
    return out;
  }
  function syncDone(n) {
    // A day is done when every exercise and the cardio are ticked.
    const it = items(n); if (!it.length) return false;
    const all = it.every((i) => i.done), d = days[n];
    if (all && !d.done) { d.done = true; d.justDone = true; return true; }
    if (!all && d.done && !d.manual) { d.done = false; return true; }
    return false;
  }

  // ---------- auth ----------
  let mode = "in";
  document.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", () => {
    mode = b.dataset.mode;
    document.querySelectorAll(".seg button").forEach((x) => x.setAttribute("aria-selected", x === b));
    $("namefield").hidden = mode !== "up";
    $("authbtn").textContent = mode === "up" ? "Create account" : "Log in";
    $("apass").autocomplete = mode === "up" ? "new-password" : "current-password";
    msg("");
  }));
  function msg(t, err) { const m = $("authmsg"); m.textContent = t; m.className = "msg" + (err ? " err" : ""); }
  $("authform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("aemail").value.trim(), pass = $("apass").value, name = $("aname").value.trim();
    if (mode === "up" && !name) return msg("Add your name for the leaderboard.", true);
    if (!email || pass.length < 6) return msg("Enter your email and a password of at least 6 characters.", true);
    $("authbtn").disabled = true; msg(mode === "up" ? "Creating your account…" : "Logging in…");
    try {
      if (mode === "up") {
        const { data, error } = await sb.auth.signUp({ email, password: pass, options: { data: { display_name: name }, emailRedirectTo: location.origin + location.pathname } });
        if (error) throw error;
        if (!data.session) msg("Check your email to confirm your account, then log in here.");
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password: pass });
        if (error) throw error;
      }
    } catch (err) { msg(err.message || "Something went wrong. Try again.", true); }
    $("authbtn").disabled = false;
  });

  // Forgot password: email a reset link that comes back to this page.
  $("forgot").addEventListener("click", async () => {
    const email = $("aemail").value.trim();
    if (!email) { msg("Type your email above, then tap Forgot password again.", true); $("aemail").focus(); return; }
    $("forgot").disabled = true; msg("Sending a reset link…");
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    $("forgot").disabled = false;
    if (error) msg(error.message || "Couldn't send the email. Try again in a minute.", true);
    else msg("Check your email for a link to reset your password. It can take a minute; check spam too.");
  });
  let recovering = /type=recovery/.test(location.hash);
  function showReset() {
    recovering = true;
    $("app").hidden = true; $("auth").hidden = false;
    $("authform").hidden = true; document.querySelector(".seg").hidden = true; $("resetform").hidden = false;
    $("newpass").focus();
  }
  if (recovering) showReset();
  $("resetform").addEventListener("submit", async (e) => {
    e.preventDefault();
    const a = $("newpass").value, b = $("newpass2").value, m = $("resetmsg");
    if (a.length < 6) { m.textContent = "Use at least 6 characters."; m.className = "msg err"; return; }
    if (a !== b) { m.textContent = "The two passwords don't match."; m.className = "msg err"; return; }
    $("resetbtn").disabled = true; m.textContent = "Saving…"; m.className = "msg";
    const { error } = await sb.auth.updateUser({ password: a });
    $("resetbtn").disabled = false;
    if (error) { m.textContent = error.message || "Couldn't save. The link may have expired; request a new one."; m.className = "msg err"; return; }
    recovering = false;
    history.replaceState(null, "", location.pathname);
    $("resetform").hidden = true; $("authform").hidden = false; document.querySelector(".seg").hidden = false;
    const { data } = await sb.auth.getSession();
    if (data.session) { me = data.session.user; boot(); } else msg("Password updated. Log in with your new password.");
  });

  sb.auth.onAuthStateChange((_ev, session) => {
    if (_ev === "PASSWORD_RECOVERY") { showReset(); return; }
    if (recovering) return;
    const u = session && session.user;
    if (u && (!me || me.id !== u.id)) { me = u; boot(); }
    if (!u && me) { me = null; showAuth(); }
  });
  sb.auth.getSession().then(({ data }) => { if (!data.session) showAuth(); });

  function showAuth() { $("app").hidden = true; $("auth").hidden = false; }

  async function boot() {
    $("auth").hidden = true; $("app").hidden = false;
    $("main").innerHTML = `<p class="sub">Loading your log…</p>`;
    try {
      let { data: p, error } = await sb.from("profiles").select("*").eq("id", me.id).maybeSingle();
      if (error) throw error;
      if (!p) {
        const name = (me.user_metadata && me.user_metadata.display_name) || (me.email || "Me").split("@")[0];
        const r = await sb.from("profiles").insert({ id: me.id, display_name: name.slice(0, 30), start_date: isoDate(new Date()) }).select().single();
        if (r.error) throw r.error; p = r.data;
      }
      prof = Object.assign({ unit: "kg", share_weight: false }, p);
      const [dl, ck] = await Promise.all([
        sb.from("day_logs").select("day,data,done,points").eq("user_id", me.id),
        sb.from("checkins").select("week,weight,waist").eq("user_id", me.id)
      ]);
      if (dl.error) throw dl.error; if (ck.error) throw ck.error;
      days = {}; weeks = {};
      dl.data.forEach((r) => days[r.day] = { data: r.data || {}, done: r.done, points: r.points, manual: !!(r.data && r.data.manual) });
      ck.data.forEach((r) => weeks[r.week] = { weight: r.weight ?? "", waist: r.waist ?? "" });
      // Re-apply anything that was typed but not yet saved last time.
      try {
        const pend = JSON.parse(localStorage.getItem(LKEY()) || "null");
        if (pend) {
          Object.entries(pend.days || {}).forEach(([n, v]) => { if (v) { days[n] = v; dirty.days.add(+n); } });
          Object.entries(pend.weeks || {}).forEach(([w, v]) => { if (v) { weeks[w] = v; dirty.weeks.add(+w); } });
          if (pend.profile) { prof = Object.assign(prof, pend.profile); dirty.profile = true; }
        }
      } catch (e) {}
      cur = todayN(); lastToday = cur;
      render(); window.scrollTo(0, 0);
      if (dirty.days.size || dirty.weeks.size || dirty.profile) flush(); else setSave("saved");
    } catch (e) {
      $("main").innerHTML = `<div class="card"><p>Couldn't load your log: ${esc(e.message || e)}</p><button class="ghost" id="retry">Try again</button></div>`;
      $("retry").onclick = boot;
    }
  }

  // ---------- levels, badges, toasts ----------
  const LEVELS = [[0, "Rookie"], [40, "Starter"], [100, "Grinder"], [200, "Iron"], [350, "Steel"], [550, "Titanium"], [800, "Beast"], [1100, "Machine"], [1500, "Legend"], [2000, "Mythic"]];
  function level(pts) {
    let i = 0; while (i + 1 < LEVELS.length && pts >= LEVELS[i + 1][0]) i++;
    const lo = LEVELS[i][0], hi = LEVELS[i + 1] ? LEVELS[i + 1][0] : lo;
    return { n: i + 1, title: LEVELS[i][1], lo, hi, frac: hi > lo ? (pts - lo) / (hi - lo) : 1, toNext: Math.max(0, hi - pts), next: LEVELS[i + 1] && LEVELS[i + 1][1] };
  }
  const doneList = () => Object.keys(days).filter((n) => days[n].done && +n % 7 !== 0).map(Number);
  function fullWeeks() { let c = 0; for (let w = 0; w < 13; w++) { let k = 0; for (let d = 1; d <= 6; d++) { const n = w * 7 + d; if (days[n] && days[n].done) k++; } if (k === 6) c++; } return c; }
  function totalPts() { return Object.values(days).reduce((a, d) => a + (d.points || 0), 0) + 15 * fullWeeks(); }
  function bestStreak() { const set = new Set(doneList()); let b = 0, c = 0; for (let n = 1; n <= 90; n++) { if (n % 7 === 0) continue; if (set.has(n)) { c++; b = Math.max(b, c); } else c = 0; } return b; }
  const IC = {
    flame: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3c1 3 4 4.5 4 8.5a4 4 0 0 1-8 0c0-1.5.6-2.6 1.4-3.4.2 1.4 1 2.4 2.1 2.4-.5-3-.5-5.5.5-7.5z"/><path d="M6.5 14.5a6 6 0 1 0 11 0"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l3 6 6 .9-4.5 4.3 1 6.3L12 16.6 6.5 19.5l1-6.3L3 8.9 9 8z"/></svg>',
    trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3a3 3 0 0 1-3 4M7 5H4a3 3 0 0 0 3 4"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8M15 7h6v6"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/></svg>',
    leaf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19c0-9 6-14 15-14 0 9-5 15-14 15"/><path d="M5 19l7-7"/></svg>',
    flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
    crown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/></svg>'
  };
  function badgeList() {
    const dl = doneList(), pts = totalPts(), bs = bestStreak();
    const anySet = Object.values(days).some((d) => d.data && d.data.sets && Object.values(d.data.sets).some((a) => (a || []).some((x) => x && x.r)));
    const anyPR = Object.values(days).some((d) => d.data && d.data.pr && Object.keys(d.data.pr).length);
    const plank60 = Object.values(days).some((d) => ((d.data && d.data.sets && d.data.sets["Forearm plank"]) || []).some((x) => x && +x.r >= 60));
    const allHab = Object.values(days).some((d) => d.data && d.data.hab && HAB.every(([k]) => d.data.hab[k]));
    return [
      { id: "first", name: "First rep", desc: "Log your first set", ic: "check", c: "#2fd17a", got: anySet },
      { id: "day1", name: "Day one", desc: "Finish a training day", ic: "flag", c: "#ff5a1f", got: dl.length >= 1 },
      { id: "s3", name: "On fire", desc: "3-day streak", ic: "flame", c: "#ff7a1a", got: bs >= 3 },
      { id: "s7", name: "Unstoppable", desc: "6-day streak (a full week)", ic: "flame", c: "#ff2d55", got: bs >= 6 },
      { id: "wk", name: "Full week", desc: "All 6 training days in a week", ic: "star", c: "#ffc53d", got: fullWeeks() >= 1 },
      { id: "pr", name: "PR crusher", desc: "Beat a personal record", ic: "up", c: "#4d8dff", got: anyPR },
      { id: "plank", name: "Iron core", desc: "Hold a 60s plank", ic: "clock", c: "#2fd17a", got: plank60 },
      { id: "hab", name: "Clean day", desc: "All 4 habits in one day", ic: "leaf", c: "#2fd17a", got: allHab },
      { id: "p100", name: "Century", desc: "Earn 100 points", ic: "bolt", c: "#ffc53d", got: pts >= 100 },
      { id: "p500", name: "Heavy hitter", desc: "Earn 500 points", ic: "bolt", c: "#ff5a1f", got: pts >= 500 },
      { id: "half", name: "Halfway", desc: "Reach day 45 with 30 sessions", ic: "trophy", c: "#4d8dff", got: dl.length >= 30 },
      { id: "done90", name: "90 Club", desc: "Finish 70 sessions", ic: "crown", c: "#ffc53d", got: dl.length >= 70 }
    ];
  }
  let seenBadges = null, lastLevel = null;
  function checkUnlocks() {
    if (!me) return;
    const key = "wl90-badges-" + me.id, got = badgeList().filter((b) => b.got).map((b) => b.id);
    if (seenBadges === null) { try { seenBadges = new Set(JSON.parse(localStorage.getItem(key) || "null") || got); } catch (e) { seenBadges = new Set(got); } }
    got.forEach((id) => { if (!seenBadges.has(id)) { seenBadges.add(id); const b = badgeList().find((x) => x.id === id); toast("Badge unlocked: " + b.name, b.desc, b.ic, b.c); celebrate(); } });
    try { localStorage.setItem(key, JSON.stringify([...seenBadges])); } catch (e) {}
    const lv = level(totalPts()).n;
    if (lastLevel !== null && lv > lastLevel) { const L = level(totalPts()); toast(`Level ${L.n}: ${L.title}!`, "You levelled up. Keep stacking points.", "star", "#ffc53d"); celebrate(); }
    lastLevel = lv;
  }
  function toast(title, text, ic, color) {
    const box = $("toasts"); if (!box) return;
    const el = document.createElement("div"); el.className = "toast";
    el.innerHTML = `<div class="ti" style="--c:${color || "var(--hot)"};color:#0b0c0e">${IC[ic] || IC.star}</div><div><b>${esc(title)}</b><span>${esc(text)}</span></div>`;
    box.appendChild(el); buzz([30, 40, 30]);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 320); }, 3200);
  }
  // Personal record: best weight x reps (or best reps/seconds for bodyweight) beats every earlier day.
  function setScore(ex, x) { if (!x) return 0; const r = parseFloat(x.r) || 0, w = parseFloat(x.w) || 0; return BW.has(ex) ? r : (w > 0 ? w * (1 + r / 30) : 0); }
  function checkPR(ex, i) {
    const d = days[cur] && days[cur].data; if (!d || !d.sets || !d.sets[ex]) return;
    const x = d.sets[ex][i], sc = setScore(ex, x); if (!sc) return;
    let best = 0; for (let k = 1; k < cur; k++) { const a = days[k] && days[k].data && days[k].data.sets && days[k].data.sets[ex]; (a || []).forEach((y) => { best = Math.max(best, setScore(ex, y)); }); }
    if (best > 0 && sc > best && !(d.pr && d.pr[ex])) {
      d.pr = d.pr || {}; d.pr[ex] = true; markDirty("day", cur);
      toast("New PR! " + ex, BW.has(ex) ? `${x.r} ${/plank/i.test(ex) ? "seconds" : "reps"}, your best yet` : `${x.w} ${prof.unit} × ${x.r}, your best yet`, "up", "#4d8dff"); celebrate();
    }
  }
  const QUOTES = ["Small sets, every day. That's the whole secret.", "You don't have to feel like it. Just start the warm-up.", "Beat last time by one rep. That's a win.", "Consistency beats intensity. Show up.", "Your future self is watching. Make it proud.", "Sweat now, flex in February.", "Rest is training too. Sleep like it matters.", "One more set than yesterday.", "The streak is the reward.", "Protein, water, steps. Then the gym.", "Discipline is remembering what you want.", "Ninety days goes fast. Make them count."];
  const initials = (n) => String(n || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const avColor = (id) => { const c = ["#ff5a1f", "#4d8dff", "#2fd17a", "#ffc53d", "#ff2d55", "#a970ff", "#19c3c3"]; let h = 0; String(id).split("").forEach((ch) => h = (h * 31 + ch.charCodeAt(0)) >>> 0); return c[h % c.length]; };

  // ---------- rendering ----------
  function ringSVG(frac, size, stroke, color) {
    const r = (size - stroke) / 2, C = 2 * Math.PI * r;
    return `<svg viewBox="0 0 ${size} ${size}"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7a1a"/><stop offset="1" stop-color="#ff2d55"/></linearGradient></defs><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="#252930" stroke-width="${stroke}"/><circle class="arc" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color || "url(#rg)"}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - Math.max(0, Math.min(1, frac)))}"/></svg>`;
  }
  function heroHTML() {
    const p = P(cur), it = items(cur), nd = it.filter((i) => i.done).length, D = days[cur] || {};
    const tn = todayN(), pts = totalPts(), L = level(pts), stk = streak(doneList(), tn);
    const frac = p.kind === "rest" ? 1 : it.length ? nd / it.length : 0;
    const center = p.kind === "rest" ? `<b>Rest</b><span>recover</span>` : D.done ? `<b>100%</b><span>day done</span>` : `<b>${nd}/${it.length}</b><span>done</span>`;
    return `<div class="ring">${ringSVG(frac, 132, 14, D.done || p.kind === "rest" ? "#2fd17a" : null)}<div class="rc">${center}</div></div>
      <div class="hstats">
        <div class="hs"><div class="ic hot">${IC.flame}</div><div><b>${stk} day${stk === 1 ? "" : "s"}</b><span>streak</span></div></div>
        <div class="hs"><div class="ic">${IC.bolt}</div><div><b>${D.points || 0}</b><span>points today</span></div></div>
        <div class="hs"><div class="ic">${IC.trophy}</div><div><b>${doneList().length}/${TOTAL}</b><span>sessions</span></div></div>
      </div>
      <div class="xp"><div class="row"><span><b>Lv ${L.n} ${L.title}</b> · ${pts} XP</span><span>${L.next ? `${L.toNext} to ${L.next}` : "Max level"}</span></div><div class="xpbar"><i style="width:${Math.round(L.frac * 100)}%"></i></div></div>
      <p class="quote">${QUOTES[(cur - 1) % QUOTES.length]}</p>`;
  }
  function weekHTML() {
    const tn = todayN(), w0 = Math.floor((cur - 1) / 7) * 7;
    let h = "";
    for (let k = 1; k <= 7; k++) {
      const n = w0 + k; if (n > 90) { h += "<span></span>"; continue; }
      const q = P(n), d = days[n], cls = ["wd"];
      if (q.kind === "rest") cls.push("rest");
      if (d && d.done) cls.push("done"); else if (d && items(n).some((i) => i.done || i.filled)) cls.push("part");
      if (n === cur) cls.push("sel"); if (n === tn) cls.push("today");
      h += `<button class="${cls.join(" ")}" style="--c:${PC[q.phase]}" data-day="${n}" aria-label="Day ${n}, ${fmt(q.date)}"><small>${fmt(q.date, { weekday: "short" }).slice(0, 2)}</small><b>${q.date.getDate()}</b><i></i></button>`;
    }
    return h;
  }
  function boardHTML() {
    const tn = todayN();
    let h = "<span></span>"; for (let w = 1; w <= 13; w++) h += `<span class="wk">${w % 2 ? w : ""}</span>`;
    for (let r = 0; r < 7; r++) {
      const label = fmt(new Date(start().getFullYear(), start().getMonth(), start().getDate() + r), { weekday: "narrow" });
      h += `<span class="dl">${label}</span>`;
      for (let w = 0; w < 13; w++) {
        const n = w * 7 + r + 1;
        if (n > 90) { h += "<span></span>"; continue; }
        const q = P(n), d = days[n], cls = ["cell"];
        if (q.kind === "rest") cls.push("rest");
        const it = d ? items(n) : [];
        if (d && d.done) cls.push("done"); else if (it.some((i) => i.done || i.filled)) cls.push("part");
        if (n === tn) cls.push("today"); if (n === cur) cls.push("sel");
        h += `<button class="${cls.join(" ")}" style="--c:${PC[q.phase]}" data-day="${n}" aria-label="Day ${n}, ${fmt(q.date)}, ${q.title}${d && d.done ? ", done" : ""}"></button>`;
      }
    }
    return h;
  }
  let boardOpen = false;
  function renderTop() {
    if (!prof) return;
    const tn = todayN(), L = level(totalPts());
    $("abtitle").innerHTML = `<b>Day ${tn} of 90</b><span>Phase ${P(tn).phase} · ${PH[P(tn).phase]}</span>`;
    $("lvlchip").innerHTML = `${IC.star.replace("<svg", '<svg width="14" height="14"')}Lv ${L.n}`;
    $("avatar").textContent = initials(prof.display_name);
    const hero = $("hero"); if (hero) hero.innerHTML = heroHTML();
    const wk = $("week"); if (wk) wk.innerHTML = weekHTML();
    const bd = $("board"); if (bd) bd.innerHTML = boardHTML();
    const bs = $("b90count"); if (bs) bs.textContent = `${doneList().length} of ${TOTAL} sessions`;
    checkUnlocks();
  }
  function streak(doneDays, tn) {
    const set = new Set(doneDays); let s = 0;
    for (let n = tn; n >= 1; n--) { if (n % 7 === 0) continue; if (set.has(n)) s++; else if (n !== tn) break; }
    return s;
  }

  function renderLog() {
    const p = P(cur); days[cur] = days[cur] || { data: {}, done: false };
    const D = days[cur], d = D.data, it = items(cur), nd = it.filter((i) => i.done).length;
    const tn = todayN();
    let h = `<div data-install-slot></div><section class="hero" id="hero">${heroHTML()}</section><div class="week" id="week">${weekHTML()}</div>`;
    h += `<details class="b90"${boardOpen ? " open" : ""}><summary>90-day board <span id="b90count">${doneList().length} of ${TOTAL} sessions</span></summary><div class="board" id="board" aria-label="90-day progress board">${boardHTML()}</div><div class="legend"><span><i style="background:var(--p1)"></i>Rebuild 1–30</span><span><i style="background:var(--p2)"></i>Build 31–60</span><span><i style="background:var(--p3)"></i>Push 61–90</span></div></details>`;
    h += `<div class="dayhead"><div><div class="dlabel">Day ${cur} · ${fmt(p.date)}${cur === tn ? " · Today" : ""}</div><h2>${p.title}</h2><span class="chip ph${p.phase}">Phase ${p.phase} · ${PH[p.phase]}</span></div><div class="navs"><button class="nav" data-go="-1" ${cur <= 1 ? "disabled" : ""} aria-label="Previous day">‹</button><button class="nav" data-go="1" ${cur >= 90 ? "disabled" : ""} aria-label="Next day">›</button></div></div>`;
    if (p.kind === "rest") return h + `<div class="card"><p style="margin:0">Rest and recover. Light stretching or a short walk is fine. Tomorrow starts a new week.</p></div>` + fuelCard(d);
    // Day progress strip: one mark per exercise.
    h += `<div class="prog card${D.done ? " alldone" : ""}"><div class="ex"><b>${D.done ? "Day complete! +10 points" : `${nd} of ${it.length} done`}</b><span class="tgt">${D.points || 0} pts today</span></div><div class="marks">${it.map((i) => `<span class="mk${i.done ? " on" : ""}" title="${esc(i.label)}"><i>${i.done ? "✓" : ""}</i><small>${esc(short(i.label))}</small></span>`).join("")}</div></div>`;
    if (p.kind === "strength") h += `<p class="note" style="margin:0 0 12px">Warm up 5–10 min first. Rest 60–90 seconds between sets. Beat last time by one rep or a little weight.</p>`;
    if (p.kind !== "strength") h += cardioCard(p, d, it);
    (p.lifts || []).forEach((l) => {
      const bw = BW.has(l.e), sec = /s$/.test(l.r), sv = (d.sets && d.sets[l.e]) || [], prev = lastFor(l.e, cur), item = it.find((i) => i.key === l.e);
      const pv = prev ? prev.filter((x) => x && (x.w || x.r)).map((x) => (bw ? "" : (x.w || "–") + "×") + (x.r || "–")).join(", ") : "";
      h += `<div class="card excard${item.done ? " isdone" : ""}"><div class="ex"><h3>${l.e}</h3><button class="tick${item.done ? " on" : ""}" data-tick="${esc(l.e)}" aria-pressed="${item.done}" aria-label="Mark ${esc(l.e)} done">${item.done ? "✓ Done" : "Mark done"}</button></div>`;
      h += `<div class="last">${l.n} × ${l.r} · ${prev ? "Last time: " + esc(pv) + (bw ? (sec ? " sec" : " reps") : ` (${esc(prof.unit)} × reps)`) : "First time logging this one"}</div>`;
      const tgt = sec ? (() => { const m = l.r.match(/\d+/g).map(Number); return p.phase >= 2 ? Math.max(...m) : m[0]; })() : 0;
      h += `<div class="sets${bw ? " bw" : ""}${sec ? " timed" : ""}"><span class="h">Set</span>${bw ? "" : `<span class="h">Weight (${esc(prof.unit)})</span>`}<span class="h">${sec ? "Seconds" : "Reps"}</span>${sec ? `<span class="h">Timer</span>` : ""}`;
      for (let j = 0; j < l.n; j++) {
        const v = sv[j] || {}, pr = (prev && prev[j]) || {}, ok = String(v.r || "").trim() !== "";
        h += `<span class="n${ok ? " ok" : ""}">${ok ? "✓" : j + 1}</span>`;
        if (!bw) h += `<input data-f="s" data-x="${esc(l.e)}" data-i="${j}" data-k="w" inputmode="decimal" value="${esc(v.w)}" placeholder="${esc(pr.w || "")}" aria-label="${esc(l.e)} set ${j + 1} weight">`;
        h += `<input data-f="s" data-x="${esc(l.e)}" data-i="${j}" data-k="r" inputmode="numeric" value="${esc(v.r)}" placeholder="${esc(pr.r || l.r.replace(/\/.*|s$/, ""))}" aria-label="${esc(l.e)} set ${j + 1} ${sec ? "seconds" : "reps"}">`;
        if (sec) h += `<button class="play" data-hold="${esc(l.e)}" data-i="${j}" data-secs="${tgt}" aria-label="Start ${tgt} second timer for set ${j + 1}">▶ ${tgt}s</button>`;
      }
      h += `</div><button class="how" data-how="${esc(l.e)}">${openHow[l.e] ? "Hide how-to" : "How to do it"}</button>${openHow[l.e] ? howTo(l.e) : ""}</div>`;
    });
    if (p.kind === "strength") h += cardioCard(p, d, it);
    h += fuelCard(d);
    h += `<div class="card"><div class="ex" style="margin-bottom:10px"><h3>Daily habits</h3><span class="tgt">+2 pts each</span></div><div class="habits">${HAB.map(([k, t]) => `<button class="hb" data-h="${k}" aria-pressed="${!!(d.hab && d.hab[k])}">${d.hab && d.hab[k] ? "✓ " : ""}${t}</button>`).join("")}</div>`;
    h += `<label class="f" for="notes" style="margin-top:12px">Notes (energy, sleep, anything that felt off)</label><textarea id="notes" data-f="n">${esc(d.notes)}</textarea></div>`;
    h += `<button class="donebtn${D.done ? " is" : ""}" data-done>${D.done ? "✓ Day " + cur + " done" : "Finish day " + cur}</button>`;
    return h;
  }
  const short = (s) => ({ "Goblet squat": "Squat", "Push-ups": "Push-ups", "Dumbbell row": "Row", "Forearm plank": "Plank", "Romanian deadlift": "RDL", "Shoulder press": "Press", "Lat pulldown": "Pulldown", "Dead bug": "Dead bug", "Lying leg raise": "Leg raise" }[s] || s);
  function cardioCard(p, d, it) {
    const c = d.cardio || {}, item = it.find((i) => i.key === "__cardio");
    return `<div class="card excard${item.done ? " isdone" : ""}"><div class="ex"><h3>${p.kind === "strength" ? "Finisher" : "Cardio"}</h3><button class="tick${item.done ? " on" : ""}" data-tick="__cardio" aria-pressed="${item.done}">${item.done ? "✓ Done" : "Mark done"}</button></div><div class="last">${p.cardio}</div>${/fast/.test(p.cardio) ? `<button class="bigplay" data-cardio="intervals"><span>Start guided intervals<small>26 min · beeps when to go fast</small></span></button>` : `<button class="bigplay" data-cardio="stopwatch"><span>Start ${p.kind === "strength" ? "finisher" : "cardio"} timer<small>Stop it and your minutes fill in</small></span></button>`}<div class="row2"><div><label class="f" for="cmin">Minutes</label><input id="cmin" data-f="c" data-k="min" inputmode="numeric" value="${esc(c.min)}"></div><div><label class="f" for="cinc">Incline or level</label><input id="cinc" data-f="c" data-k="inc" inputmode="decimal" value="${esc(c.inc)}"></div></div><button class="how" data-how="Incline walk">${openHow["Incline walk"] ? "Hide how-to" : "How to do it"}</button>${openHow["Incline walk"] ? howTo("Incline walk") : ""}</div>`;
  }
  // ---------- food ----------
  function proteinTarget() {
    if (prof.protein_target) return +prof.protein_target;
    let w = null; for (let k = 13; k >= 1; k--) { const v = parseFloat(weeks[k] && weeks[k].weight); if (!isNaN(v)) { w = v; break; } }
    if (!w) return 120;
    const kg = prof.unit === "lb" ? w * 0.4536 : w;
    return Math.max(90, Math.min(180, Math.round(kg * 1.4 / 5) * 5));
  }
  const mealIdx = (d, slot, si) => (d.meals && d.meals[slot.key] != null ? d.meals[slot.key] : (cur * 3 + si) % slot.opts.length) % slot.opts.length;
  function proteinEaten(d) { return FOOD.reduce((a, slot, si) => a + (d.ate && d.ate[slot.key] ? slot.opts[mealIdx(d, slot, si)].p : 0), 0); }
  const openRec = {};
  function recipeHTML(name) {
    const r = (window.RECIPES || {})[name]; if (!r) return "";
    return `<div class="recipe"><div class="rtime">${IC.clock.replace("<svg", '<svg width="15" height="15"')}${esc(r.t)}</div><div class="rcols"><div><b>You need</b><ul>${r.i.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div><div><b>Steps</b><ol>${r.s.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></div></div></div>`;
  }
  function fuelCard(d) {
    const tgt = proteinTarget(), got = proteinEaten(d), hr = new Date().getHours(), isToday = cur === todayN();
    const nowKey = !isToday ? null : hr < 11 ? "breakfast" : hr < 16 ? "lunch" : hr < 20 ? "pre" : hr < 23 ? "dinner" : "bed";
    let h = `<div class="card fuel"><div class="ex"><h3>Fuel</h3><span class="tgt">${got} / ${tgt} g protein</span></div><div class="pbar"><i style="width:${Math.min(100, Math.round(got / tgt * 100))}%"></i></div><p class="note" style="margin:8px 0 4px">Built around training at 8 pm. Tap <b>Ate it</b> to count the protein; hit your target and the Protein habit ticks itself.</p>`;
    FOOD.forEach((slot, si) => {
      const i = mealIdx(d, slot, si), o = slot.opts[i], ate = !!(d.ate && d.ate[slot.key]);
      h += `<div class="meal${ate ? " ate" : ""}${nowKey === slot.key ? " now" : ""}"><div class="mtop"><span class="mslot">${slot.label}${nowKey === slot.key ? ' <em>Now</em>' : ""}</span><span class="mtime">${slot.time}</span></div><div class="mname">${esc(o.n)}</div><div class="mfoot"><span class="mp">${o.p} g protein</span><span class="mtag">${o.c === "IN" ? "Indian" : "American"}${o.v ? " · veg" : ""}</span><span class="mbtns"><button class="mb" data-mrec="${slot.key}" aria-expanded="${!!openRec[slot.key]}">${openRec[slot.key] ? "Hide" : "Recipe"}</button><button class="mb" data-mswap="${slot.key}" aria-label="Swap ${slot.label}">Swap</button><button class="mb${ate ? " on" : ""}" data-mate="${slot.key}" aria-pressed="${ate}">${ate ? "✓ Ate it" : "Ate it"}</button></span></div>${openRec[slot.key] ? recipeHTML(o.n) : ""}</div>`;
    });
    return h + `<p class="note">Protein amounts are estimates. Fill half your plate with vegetables, keep rice or roti to one portion, and drink water through the day.</p></div>`;
  }
  function lastFor(e, n) {
    for (let k = n - 1; k >= 1; k--) { const s = days[k] && days[k].data && days[k].data.sets && days[k].data.sets[e]; if (s && s.some((x) => x && (x.w || x.r))) return s; }
    return null;
  }

  function renderHow() {
    return `<p class="sub" style="margin:0 0 14px">Side view of the start and finish of each movement. Light weights and clean form first.</p>` +
      Object.keys(EX).map((e) => `<div class="card"><div class="ex"><h3>${e}</h3><span class="tgt">${EX[e].m}</span></div>${howTo(e)}</div>`).join("");
  }

  async function loadBoard() {
    lbErr = "";
    const { data, error } = await sb.rpc("leaderboard");
    if (error) { lbErr = error.message; lbRows = []; } else lbRows = data || [];
    if (tab === "board") $("main").innerHTML = renderBoard();
  }
  function renderBoard() {
    if (!lbRows) { loadBoard(); return `<p class="sub">Loading the leaderboard…</p>`; }
    if (lbErr) return `<div class="card">Couldn't load the leaderboard: ${esc(lbErr)}</div>`;
    const rows = lbRows.map((r) => {
      const s = parseDate(r.start_date), t = new Date(); t.setHours(0, 0, 0, 0);
      const tn = Math.min(90, Math.max(1, Math.round((t - s) / 864e5) + 1));
      return Object.assign({}, r, { streak: streak(r.done_days || [], tn), score: lbMode === "week" ? r.week_points : r.total_points });
    }).sort((a, b) => b.score - a.score || b.sessions - a.sessions || a.display_name.localeCompare(b.display_name));
    let h = `<div class="lbhead"><h2>Leaderboard</h2><div class="seg" style="margin:0;min-width:210px"><button data-lb="week" aria-selected="${lbMode === "week"}">This week</button><button data-lb="all" aria-selected="${lbMode === "all"}">All time</button></div></div>`;
    const myI = rows.findIndex((r) => r.user_id === me.id);
    if (rows.length < 2) h += `<div class="chase">${IC.trophy.replace("<svg", '<svg width="22" height="22"')}<div>You're the only one here so far. <b>Send your friends the link</b> so they can sign up and compete.</div></div>`;
    else if (myI === 0) h += `<div class="chase">${IC.crown.replace("<svg", '<svg width="22" height="22"')}<div><b>You're #1.</b> ${rows[1].score < rows[0].score ? `${rows[0].score - rows[1].score} pts ahead of ${esc(rows[1].display_name)}. Don't slow down.` : "Tied at the top. Log a set to break it."}</div></div>`;
    else if (myI > 0) h += `<div class="chase">${IC.up.replace("<svg", '<svg width="22" height="22"')}<div><b>${rows[myI - 1].score - rows[myI].score + 1} pts</b> to pass ${esc(rows[myI - 1].display_name)} for #${myI}. One more session does it.</div></div>`;
    const top = rows.slice(0, 3);
    if (top.length >= 2) {
      const order = [top[1], top[0], top[2]].filter(Boolean), H = [128, 92, 70], C = ["#ff5a1f", "#4d8dff", "#2fd17a"];
      h += `<div class="podium">${order.map((r) => { const i = rows.indexOf(r); return `<div class="pod" style="--c:${C[i]}"><div class="pav">${esc(initials(r.display_name))}</div><div class="nm">${esc(r.display_name)}</div><div class="pp">${r.score} pts</div><div class="bar" style="height:${H[i]}px">${i + 1}</div></div>`; }).join("")}</div>`;
    }
    h += `<div class="card" style="padding-block:6px"><ol class="lb">${rows.map((r, i) => { const L = level(r.total_points); return `<li class="${r.user_id === me.id ? "me" : ""}"><span class="rank">${i + 1}</span><span class="lav" style="background:${avColor(r.user_id)}">${esc(initials(r.display_name))}</span><div><div class="lbname">${esc(r.display_name)}${r.user_id === me.id ? " (you)" : ""}</div><div class="lbmeta"><b>Lv ${L.n} ${L.title}</b> · ${r.streak} streak · ${r.sessions} sessions${r.weight_pct != null ? ` · ${r.weight_pct > 0 ? "−" : "+"}${Math.abs(r.weight_pct)}%` : ""}</div></div><div class="pts">${r.score}<small>${lbMode === "week" ? "this week" : "points"}</small></div></li>`; }).join("")}</ol></div>`;
    h += `<div class="card"><h3 style="margin-bottom:6px">How points work</h3><ul class="rules"><li>10 for finishing a training day</li><li>1 per set logged (up to 16 a day)</li><li>3 for logging cardio minutes</li><li>2 per daily habit ticked</li><li>15 bonus for every full week (all 6 training days)</li></ul><p class="note">"This week" counts Monday to today. Weight change only shows for friends who switch it on in Me.</p><button class="ghost" data-refresh style="margin-top:8px">Refresh</button></div>`;
    return h;
  }

  function renderMe() {
    const L = level(totalPts()), bl = badgeList(), gotN = bl.filter((b) => b.got).length;
    let h = `<div class="profile"><span class="avatar">${esc(initials(prof.display_name))}</span><div><h2>${esc(prof.display_name)}</h2><div class="sub" style="margin:2px 0 0">Lv ${L.n} ${L.title} · ${totalPts()} XP · best streak ${bestStreak()}</div></div></div>`;
    h += `<div class="card"><div class="xp"><div class="row"><span><b>Level ${L.n} · ${L.title}</b></span><span>${L.next ? `${L.toNext} XP to ${L.next}` : "Max level"}</span></div><div class="xpbar"><i style="width:${Math.round(L.frac * 100)}%"></i></div></div></div>`;
    h += `<div class="card"><div class="ex" style="margin-bottom:12px"><h3>Badges</h3><span class="tgt">${gotN} of ${bl.length}</span></div><div class="badges">${bl.map((b) => `<div class="bdg${b.got ? " got" : ""}" style="--c:${b.c}" title="${esc(b.desc)}"><div class="bi" style="color:${b.got ? b.c : "var(--mut)"}">${IC[b.ic]}</div>${esc(b.name)}</div>`).join("")}</div></div>`;
    h += `<div data-install-slot data-always></div><h2 style="margin:18px 0 6px">Weekly check-in</h2><p class="sub" style="margin:0">Same morning each week, before eating. Waist at the belly button.</p><div class="chart" id="chart"></div>`;
    h += `<div class="card" style="padding-block:6px"><div class="wkrow" style="border:0"><span class="note" style="margin:0">Week</span><span class="note" style="margin:0">Weight (${esc(prof.unit)})</span><span class="note" style="margin:0">Waist (${prof.unit === "kg" ? "cm" : "in"})</span></div>`;
    for (let w = 1; w <= 13; w++) {
      const v = weeks[w] || {}, dt = P((w - 1) * 7 + 1).date;
      h += `<div class="wkrow"><div class="w"><b>Week ${w}</b>${fmt(dt, { month: "short", day: "numeric" })}</div><input data-f="wk" data-i="${w}" data-k="weight" inputmode="decimal" value="${esc(v.weight)}" aria-label="Week ${w} weight"><input data-f="wk" data-i="${w}" data-k="waist" inputmode="decimal" value="${esc(v.waist)}" aria-label="Week ${w} waist"></div>`;
    }
    h += `</div><h2 style="margin:22px 0 10px">Settings</h2><div class="card">`;
    h += `<label class="f" for="pname">Name on the leaderboard</label><input id="pname" data-f="p" data-k="display_name" maxlength="30" value="${esc(prof.display_name)}">`;
    h += `<label class="f" for="pprot" style="margin-top:10px">Daily protein target (g)</label><input id="pprot" data-f="p" data-k="protein_target" inputmode="numeric" placeholder="${proteinTarget()} (auto from your weight)" value="${esc(prof.protein_target || "")}"><p class="note" style="margin-top:4px">Leave blank to use about 1.4 g per kg of your latest check-in weight.</p>`;
    h += `<label class="f" for="pstart" style="margin-top:10px">Day 1 of your 90 days</label><input id="pstart" type="date" data-f="p" data-k="start_date" value="${esc(prof.start_date)}">`;
    h += `<div class="toggle" style="margin-top:12px"><span>Units</span><div class="seg" style="margin:0;min-width:140px"><button data-unit="kg" aria-selected="${prof.unit === "kg"}">kg</button><button data-unit="lb" aria-selected="${prof.unit === "lb"}">lb</button></div></div>`;
    h += `<div class="toggle"><span>Show my weight change % on the leaderboard<br><small class="note">Only the percentage, never your weight.</small></span><button class="sw" data-share role="switch" aria-checked="${!!prof.share_weight}" aria-label="Share weight change"></button></div>`;
    h += `<div class="toggle"><span>Start a rest timer after each set</span><button class="sw" data-autorest role="switch" aria-checked="${autoRest()}" aria-label="Auto rest timer"></button></div>`;
    h += `<p class="note">Signed in as ${esc(me.email)}</p><button class="ghost" data-signout>Log out</button></div>`;
    h += `<div class="card"><b>The plan.</b> Days 1–30 rebuild with light weights and 3 sets. Days 31–60 add weight, 4 sets and intervals. Days 61–90 push heavier with two interval days. You can't burn fat from one spot: your belly and face slim down as overall body fat drops, so food, sleep and steps matter as much as the gym.</div>`;
    return h;
  }
  function drawChart() {
    const el = $("chart"); if (!el) return;
    const W = el.clientWidth, H = el.clientHeight, pts = [];
    for (let w = 1; w <= 13; w++) { const v = parseFloat(weeks[w] && weeks[w].weight); if (!isNaN(v)) pts.push([w, v]); }
    if (pts.length < 2) { el.innerHTML = `<div class="chartempty">Your weight line appears here after two check-ins.</div>`; return; }
    const vs = pts.map((p) => p[1]), lo = Math.min(...vs) - 1, hi = Math.max(...vs) + 1, ml = 12, mr = 70, mt = 20, mb = 24;
    const X = (w) => ml + (w - 1) / 12 * (W - ml - mr), Y = (v) => mt + (hi - v) / (hi - lo) * (H - mt - mb);
    let s = `<line x1="${ml}" x2="${W - mr}" y1="${H - mb}" y2="${H - mb}" stroke="var(--line)"/>`;
    for (let w = 1; w <= 13; w += (W < 520 ? 4 : 2)) s += `<text x="${X(w)}" y="${H - 6}" font-size="13" fill="var(--mut)" text-anchor="middle">W${w}</text>`;
    s += `<polyline fill="none" stroke="var(--red)" stroke-width="3" stroke-linejoin="round" points="${pts.map((p) => X(p[0]) + "," + Y(p[1])).join(" ")}"/>`;
    pts.forEach((p, i) => s += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="${i === pts.length - 1 ? 5 : 3.5}" fill="var(--red)"/>`);
    const l = pts[pts.length - 1];
    s += `<text x="${X(l[0]) + 10}" y="${Y(l[1]) + 5}" font-size="15" font-weight="600" fill="var(--ink)" style="paint-order:stroke;stroke:var(--bg);stroke-width:4px">${esc(l[1])} ${esc(prof.unit)}</text>`;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${s}</svg>`;
  }

  function render() {
    renderTop();
    document.querySelectorAll(".tab").forEach((t) => t.setAttribute("aria-selected", t.dataset.tab === tab));
    $("main").innerHTML = `<div class="savebar"><span id="savestate" data-s="${saveState}"></span></div>` +
      (tab === "log" ? renderLog() : tab === "how" ? renderHow() : tab === "board" ? renderBoard() : renderMe());
    setSave(saveState);
    if (tab === "me") drawChart();
    if (window.renderInstall) window.renderInstall();
    const det = document.querySelector("details.b90"); if (det) det.addEventListener("toggle", () => { boardOpen = det.open; });
    checkUnlocks();
    const c = days[cur];
    if (tab === "log" && c && c.justDone) { c.justDone = false; celebrate(); toast(`Day ${cur} complete!`, "+10 points. That's how it's done.", "check", "#2fd17a"); }
  }
  function celebrate() {
    const el = document.createElement("div"); el.className = "confetti"; el.setAttribute("aria-hidden", "true");
    const cols = ["#2fd17a", "#ffc53d", "#4d8dff", "#ff5a1f", "#ff2d55"];
    el.innerHTML = Array.from({ length: 60 }, (_, i) => `<i style="left:${(i * 37) % 100}%;background:${cols[i % 5]};animation-delay:${(i % 10) * 40}ms"></i>`).join("");
    document.body.appendChild(el); setTimeout(() => el.remove(), 1600);
  }

  // Refresh only the progress strip and set marks while typing, so the input keeps focus.
  function softRefresh() {
    const it = items(cur), D = days[cur], nd = it.filter((i) => i.done).length;
    const prog = document.querySelector(".prog");
    if (prog) {
      prog.classList.toggle("alldone", !!D.done);
      prog.querySelector("b").textContent = D.done ? "Day complete! +10 points" : `${nd} of ${it.length} done`;
      prog.querySelectorAll(".mk").forEach((m, i) => { m.classList.toggle("on", it[i].done); m.querySelector("i").textContent = it[i].done ? "✓" : ""; });
    }
    document.querySelectorAll(".excard").forEach((card) => {
      const t = card.querySelector("[data-tick]"); if (!t) return;
      const item = it.find((i) => i.key === t.dataset.tick); if (!item) return;
      card.classList.toggle("isdone", item.done); t.classList.toggle("on", item.done); t.textContent = item.done ? "✓ Done" : "Mark done"; t.setAttribute("aria-pressed", item.done);
    });
    const btn = document.querySelector("[data-done]");
    if (btn) { btn.classList.toggle("is", !!D.done); btn.textContent = D.done ? "✓ Day " + cur + " done" : "Finish day " + cur; }
    if (D.justDone) { D.justDone = false; celebrate(); toast(`Day ${cur} complete!`, "+10 points. That's how it's done.", "check", "#2fd17a"); }
    renderTop();
  }

  // ---------- timers ----------
  // One floating timer at a time: rest countdown, plank hold, cardio stopwatch
  // or a guided interval session. Beeps, vibrates and keeps the screen awake.
  let T = null, tick = null, actx = null, wake = null;
  const REST = () => (P(cur).phase === 1 ? 60 : 90);
  function audio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === "suspended") actx.resume(); } catch (e) {} }
  function beep(freq = 880, ms = 140, times = 1) {
    try {
      if (!actx) return;
      for (let i = 0; i < times; i++) {
        const o = actx.createOscillator(), g = actx.createGain(), t0 = actx.currentTime + i * (ms / 1000 + 0.08);
        o.frequency.value = freq; o.connect(g); g.connect(actx.destination);
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + ms / 1000);
        o.start(t0); o.stop(t0 + ms / 1000 + 0.02);
      }
    } catch (e) {}
  }
  const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };
  async function keepAwake(on) {
    try {
      if (on && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request("screen"); wake.addEventListener("release", () => wake = null); }
      if (!on && wake) { await wake.release(); wake = null; }
    } catch (e) {}
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && T) keepAwake(true); });

  const mmss = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  function intervalPhases() {
    const ph = [{ name: "Warm up", s: 300, kind: "easy" }];
    for (let i = 1; i <= 8; i++) { ph.push({ name: `Fast ${i} of 8`, s: 30, kind: "fast" }); ph.push({ name: `Easy ${i} of 8`, s: 90, kind: "easy" }); }
    ph.push({ name: "Cool down", s: 300, kind: "easy" });
    return ph;
  }
  function startTimer(t) {
    audio(); stopTimer(true);
    T = Object.assign({ t0: Date.now(), paused: 0, pausedAt: 0, last: -1 }, t);
    if (T.type === "intervals") { T.phases = intervalPhases(); T.total = T.phases.reduce((a, p) => a + p.s, 0); }
    keepAwake(true); beep(660, 90);
    tick = setInterval(step, 200); step();
  }
  function elapsed() { return ((T.pausedAt || Date.now()) - T.t0 - T.paused) / 1000; }
  function step() {
    if (!T) return;
    const e = elapsed(), bar = $("timer");
    let label = T.label, big, frac, sub = "", color = "var(--red)";
    if (T.type === "stopwatch") { big = mmss(e); frac = (e % 60) / 60; sub = "Tap Stop to save your minutes"; color = "var(--p3)"; }
    else if (T.type === "intervals") {
      let acc = 0, i = 0; while (i < T.phases.length && e >= acc + T.phases[i].s) { acc += T.phases[i].s; i++; }
      if (i >= T.phases.length) return finishTimer();
      const ph = T.phases[i], left = ph.s - (e - acc);
      if (T.last !== i) { if (T.last >= 0) { beep(ph.kind === "fast" ? 1100 : 600, 180, ph.kind === "fast" ? 3 : 1); buzz(ph.kind === "fast" ? [200, 80, 200] : 300); } T.last = i; }
      label = ph.name; big = mmss(left); frac = 1 - left / ph.s; color = ph.kind === "fast" ? "var(--red)" : "var(--p1)";
      sub = ph.kind === "fast" ? "Go hard!" : "Easy pace, breathe"; sub += ` · ${mmss(T.total - e)} left in session`;
      const nl = Math.ceil(left); if (nl <= 3 && nl >= 1 && T.cd !== nl + "-" + i) { T.cd = nl + "-" + i; beep(880, 80); }
    } else {
      const left = T.secs - e; if (left <= 0) return finishTimer();
      big = mmss(left); frac = e / T.secs; color = T.type === "hold" ? "var(--p1)" : "var(--p2)";
      sub = T.type === "hold" ? "Hold it, brace your stomach" : "Rest, then next set";
      const nl = Math.ceil(left); if (nl <= 3 && T.cd !== nl) { T.cd = nl; beep(880, 80); }
    }
    const R = 26, C = 2 * Math.PI * R;
    bar.hidden = false;
    bar.innerHTML = `<div class="tring"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="${R}" stroke="var(--line)" stroke-width="6" fill="none"/><circle cx="32" cy="32" r="${R}" stroke="${color}" stroke-width="6" fill="none" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - Math.min(1, frac))}" transform="rotate(-90 32 32)"/></svg></div><div class="tinfo"><div class="tlabel">${esc(label)}</div><div class="tbig">${big}</div><div class="tsub">${esc(sub)}</div></div><div class="tbtns">${T.type === "rest" ? `<button data-t="plus">+15s</button><button data-t="skip">Skip</button>` : T.type === "hold" ? `<button data-t="pause">${T.pausedAt ? "Resume" : "Pause"}</button><button data-t="stopsave">Stop</button>` : `<button data-t="pause">${T.pausedAt ? "Resume" : "Pause"}</button><button data-t="stopsave">Stop</button>`}</div>`;
  }
  function stopTimer(silent) {
    clearInterval(tick); tick = null; T = null; $("timer").hidden = true; keepAwake(false);
  }
  function finishTimer(early) {
    const t = T, e = elapsed(); stopTimer();
    if (!early) { beep(1046, 220, 3); buzz([300, 120, 300]); }
    if (t.type === "hold") writeSet(t.day, t.ex, t.i, early ? Math.round(e) : t.secs);
    if ((t.type === "stopwatch" || t.type === "intervals") && e >= 30) writeCardio(t.day, Math.max(1, Math.round(e / 60)));
    if (t.type === "hold" && autoRest()) startTimer({ type: "rest", label: "Rest", secs: REST() });
  }
  function writeSet(n, ex, i, secs) {
    const D = days[n] = days[n] || { data: {}, done: false }, d = D.data;
    d.sets = d.sets || {}; const a = d.sets[ex] = d.sets[ex] || []; for (let k = 0; k <= i; k++) a[k] = a[k] || {};
    a[i].r = String(secs); syncDone(n); markDirty("day", n); if (n === cur) checkPR(ex, i); if (tab === "log" && cur === n) render();
  }
  function writeCardio(n, min) {
    const D = days[n] = days[n] || { data: {}, done: false }, d = D.data;
    d.cardio = d.cardio || {}; d.cardio.min = String((parseInt(d.cardio.min, 10) || 0) + min);
    syncDone(n); markDirty("day", n); if (tab === "log" && cur === n) render();
  }
  const autoRest = () => { try { return localStorage.getItem("wl90-autorest") !== "off"; } catch (e) { return true; } };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-t]"); if (!b || !T) return;
    const a = b.dataset.t;
    if (a === "plus") { T.secs += 15; }
    else if (a === "skip") stopTimer();
    else if (a === "pause") { if (T.pausedAt) { T.paused += Date.now() - T.pausedAt; T.pausedAt = 0; } else T.pausedAt = Date.now(); step(); }
    else if (a === "stopsave") finishTimer(true);
  });
  // Rest timer starts by itself when a set's reps are filled in.
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.f === "s" && t.value.trim()) checkPR(t.dataset.x, +t.dataset.i);
    if (t.dataset.f === "s" && t.dataset.k === "r" && t.value.trim() && autoRest() && (!T || T.type === "rest")) startTimer({ type: "rest", label: "Rest", secs: REST() });
  });

  // ---------- events ----------
  document.addEventListener("input", (e) => {
    const t = e.target, f = t.dataset.f; if (!f || !prof) return;
    if (f === "s" || f === "c" || f === "n") {
      const D = days[cur] = days[cur] || { data: {}, done: false }, d = D.data;
      if (f === "s") {
        d.sets = d.sets || {}; const a = d.sets[t.dataset.x] = d.sets[t.dataset.x] || []; const i = +t.dataset.i;
        for (let k = 0; k <= i; k++) a[k] = a[k] || {};
        a[i][t.dataset.k] = t.value.trim();
        if (t.dataset.k === "r") { const n = t.parentElement.querySelectorAll(".n")[i]; if (n) { const ok = t.value.trim() !== ""; n.classList.toggle("ok", ok); n.textContent = ok ? "✓" : i + 1; } }
      } else if (f === "c") { d.cardio = d.cardio || {}; d.cardio[t.dataset.k] = t.value.trim(); }
      else d.notes = t.value;
      syncDone(cur); markDirty("day", cur); softRefresh();
    } else if (f === "wk") {
      const w = weeks[t.dataset.i] = weeks[t.dataset.i] || {}; w[t.dataset.k] = t.value.trim(); markDirty("week", +t.dataset.i); drawChart();
    } else if (f === "p") {
      const v = t.value.trim();
      if (t.dataset.k === "display_name" && !v) return;
      if (t.dataset.k === "start_date" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
      if (t.dataset.k === "protein_target") { const n = parseInt(v, 10); if (v && (isNaN(n) || n < 40 || n > 300)) return; prof.protein_target = v ? n : null; markDirty("profile"); return; }
      prof[t.dataset.k] = v; markDirty("profile"); renderTop();
    }
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b || !prof) return;
    const D = () => (days[cur] = days[cur] || { data: {}, done: false });
    if (b.dataset.tab) { tab = b.dataset.tab; if (tab === "board") lbRows = null; render(); window.scrollTo({ top: 0 }); }
    else if (b.dataset.day) { cur = +b.dataset.day; tab = "log"; render(); }
    else if (b.dataset.go) { cur = Math.min(90, Math.max(1, cur + +b.dataset.go)); render(); }
    else if (b.dataset.how) { openHow[b.dataset.how] = !openHow[b.dataset.how]; render(); }
    else if (b.dataset.tick) {
      buzz(15); const d = D().data; d.ex = d.ex || {}; const k = b.dataset.tick;
      const it = items(cur).find((i) => i.key === k);
      d.ex[k] = !(it && it.done);
      if (!d.ex[k] && k !== "__cardio") { /* unticking keeps typed sets; only manual flag cleared */ }
      syncDone(cur); markDirty("day", cur); render();
    }
    else if (b.dataset.mrec) { openRec[b.dataset.mrec] = !openRec[b.dataset.mrec]; render(); }
    else if (b.dataset.mswap) {
      const d = D().data, si = FOOD.findIndex((f) => f.key === b.dataset.mswap), slot = FOOD[si];
      d.meals = d.meals || {}; d.meals[slot.key] = (mealIdx(d, slot, si) + 1) % slot.opts.length; markDirty("day", cur); render();
    }
    else if (b.dataset.mate) {
      buzz(12); const d = D().data; d.ate = d.ate || {}; d.ate[b.dataset.mate] = !d.ate[b.dataset.mate];
      d.hab = d.hab || {}; const hit = proteinEaten(d) >= proteinTarget();
      if (hit && !d.hab.protein) { d.hab.protein = true; toast("Protein target hit!", `${proteinEaten(d)} g today. Habit ticked, +2 points.`, "bolt", "#ffc53d"); }
      markDirty("day", cur); render();
    }
    else if (b.dataset.h) { buzz(10); const d = D().data; d.hab = d.hab || {}; d.hab[b.dataset.h] = !d.hab[b.dataset.h]; markDirty("day", cur); render(); }
    else if (b.hasAttribute("data-done")) {
      const x = D(); x.done = !x.done; x.manual = x.done; x.data.manual = x.done; if (x.done) x.justDone = true; markDirty("day", cur); render();
    }
    else if (b.dataset.unit) { prof.unit = b.dataset.unit; markDirty("profile"); render(); }
    else if (b.hasAttribute("data-share")) { prof.share_weight = !prof.share_weight; markDirty("profile"); render(); }
    else if (b.dataset.lb) { lbMode = b.dataset.lb; $("main").innerHTML = renderBoard(); }
    else if (b.hasAttribute("data-refresh")) { lbRows = null; $("main").innerHTML = renderBoard(); }
    else if (b.dataset.hold) { startTimer({ type: "hold", label: `${b.dataset.hold} · set ${+b.dataset.i + 1}`, secs: +b.dataset.secs, day: cur, ex: b.dataset.hold, i: +b.dataset.i }); }
    else if (b.dataset.cardio) { startTimer(b.dataset.cardio === "intervals" ? { type: "intervals", label: "Intervals", day: cur } : { type: "stopwatch", label: P(cur).kind === "strength" ? "Finisher" : "Cardio", day: cur }); }
    else if (b.hasAttribute("data-autorest")) { try { localStorage.setItem("wl90-autorest", autoRest() ? "off" : "on"); } catch (e) {} render(); }
    else if (b.hasAttribute("data-signout")) { flush().finally(() => sb.auth.signOut()); }
  });
  document.addEventListener("change", (e) => { if (e.target.dataset.f === "p" && e.target.dataset.k === "start_date") render(); });
  const ro = new ResizeObserver(() => { if (tab === "me") drawChart(); }); ro.observe(document.body);

  // Roll over to the new day at midnight, or when the app comes back from the background.
  let lastToday = null;
  function checkDay() {
    if (!prof) return;
    const t = todayN();
    if (lastToday === null) { lastToday = t; return; }
    if (t !== lastToday) {
      const wasOnToday = cur === lastToday;
      lastToday = t;
      if (wasOnToday && !(document.activeElement && document.activeElement.matches("input,textarea"))) { cur = t; render(); }
      else renderTop();
    }
  }
  setInterval(checkDay, 60000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkDay(); });
})();
