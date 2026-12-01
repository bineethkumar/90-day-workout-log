// Training plan, exercise library and stick-figure drawings. Shared by app.js.
(function () {
  const PH = { 1: "Rebuild", 2: "Build", 3: "Push" };
  const PC = { 1: "var(--p1)", 2: "var(--p2)", 3: "var(--p3)" };
  const BW = new Set(["Push-ups", "Forearm plank", "Dead bug", "Lying leg raise"]);
  const A = [["Goblet squat", "10"], ["Push-ups", "8-12"], ["Dumbbell row", "10/arm"], ["Forearm plank", "30s"]];
  const B = [["Romanian deadlift", "10"], ["Shoulder press", "10"], ["Lat pulldown", "10"], ["Dead bug", "10/side"]];
  const CORE = [["Forearm plank", "30-45s"], ["Lying leg raise", "10"], ["Dead bug", "10/side"]];
  const HAB = [["protein", "Protein"], ["nosugar", "No sugary drinks"], ["steps", "8k steps"], ["sleep", "7+ hrs sleep"]];
  const st = { foot: [55, 5], knee: [55, 32], hip: [55, 58], shoulder: [55, 88], head: [56, 100] };
  const P = (o) => Object.assign({}, st, o);
  const EX = {
    "Goblet squat": { m: "Legs and glutes", a: P({ elbow: [62, 72], hand: [64, 84], db: [66, 84] }), b: { foot: [55, 5], knee: [74, 28], hip: [40, 36], shoulder: [56, 66], head: [62, 78], elbow: [66, 52], hand: [68, 62], db: [70, 62] }, s: ["Hold one dumbbell upright against your chest, feet a bit wider than shoulders.", "Push your hips back and bend your knees, chest up.", "Go down until thighs are about parallel, then push through your whole foot to stand."], x: "Knees caving in, heels lifting, rounding your back." },
    "Push-ups": { m: "Chest, shoulders, triceps", a: { foot: [108, 5], knee: [86, 13], hip: [64, 21], shoulder: [30, 32], head: [20, 37], elbow: [30, 18], hand: [30, 5] }, b: { foot: [108, 5], knee: [86, 9], hip: [64, 13], shoulder: [30, 18], head: [20, 21], elbow: [42, 17], hand: [30, 5] }, s: ["Hands slightly wider than shoulders, body straight from head to heels.", "Lower your chest with elbows about 45° from your body.", "Push back up. Too hard? Do them on your knees or hands on a bench."], x: "Hips sagging or sticking up, elbows flared straight out." },
    "Dumbbell row": { m: "Back and biceps", a: { foot: [45, 5], knee: [50, 30], hip: [38, 52], shoulder: [72, 68], head: [84, 74], elbow: [72, 50], hand: [72, 34], db: [72, 32] }, b: { foot: [45, 5], knee: [50, 30], hip: [38, 52], shoulder: [72, 68], head: [84, 74], elbow: [58, 74], hand: [66, 56], db: [66, 54] }, s: ["Hinge forward with a flat back, or rest one hand and knee on a bench.", "Pull the dumbbell toward your hip, elbow close to your body.", "Squeeze your shoulder blade at the top, lower slowly."], x: "Rounding your back, jerking the weight with your body." },
    "Romanian deadlift": { m: "Hamstrings, glutes, lower back", a: P({ elbow: [57, 72], hand: [58, 56], db: [58, 54] }), b: { foot: [50, 5], knee: [55, 31], hip: [38, 54], shoulder: [74, 70], head: [86, 75], elbow: [72, 54], hand: [70, 38], db: [70, 36] }, s: ["Stand with dumbbells in front of your thighs, knees slightly bent.", "Push your hips back and slide the weights down your legs, back flat.", "Stop at a hamstring stretch (around the knees), then drive hips forward to stand."], x: "Rounding your back, squatting instead of pushing hips back." },
    "Shoulder press": { m: "Shoulders and triceps", a: P({ elbow: [64, 76], hand: [62, 90], db: [62, 92] }), b: P({ elbow: [58, 104], hand: [57, 117], db: [57, 118] }), s: ["Stand or sit tall, dumbbells at shoulder height, palms forward.", "Press straight up until arms are almost straight.", "Lower with control. Keep ribs down and don't arch your back."], x: "Leaning back to push the weight up." },
    "Lat pulldown": { m: "Back and biceps", a: { hip: [45, 40], knee: [68, 42], foot: [70, 10], shoulder: [46, 72], head: [48, 84], elbow: [50, 96], hand: [52, 112], props: [[[30, 112], [76, 112]], [[34, 38], [62, 38]]] }, b: { hip: [45, 40], knee: [68, 42], foot: [70, 10], shoulder: [46, 72], head: [48, 84], elbow: [48, 58], hand: [54, 78], props: [[[32, 78], [76, 78]], [[34, 38], [62, 38]]] }, s: ["Sit with thighs under the pads, grip a bit wider than shoulders.", "Pull the bar to your upper chest, leading with your elbows.", "Let it back up with control until arms are straight."], x: "Pulling behind your neck, swinging your body back." },
    "Forearm plank": { m: "Core", a: { foot: [108, 5], knee: [86, 11], hip: [64, 17], shoulder: [30, 24], head: [20, 28], elbow: [30, 5], hand: [44, 5] }, hold: 1, s: ["Forearms on the floor, elbows under shoulders.", "Straight line head to heels; squeeze glutes, brace your stomach.", "Breathe normally and hold for the target time."], x: "Hips dropping or piking up, holding your breath." },
    "Dead bug": { m: "Core", a: { hip: [62, 10], shoulder: [32, 10], head: [20, 12], elbow: [32, 26], hand: [32, 42], knee: [62, 32], foot: [82, 32] }, b: { hip: [62, 10], shoulder: [32, 10], head: [20, 12], elbow: [20, 20], hand: [6, 24], knee: [82, 14], foot: [104, 12], elbow2: [32, 26], hand2: [32, 42], knee2: [62, 32], foot2: [82, 32] }, s: ["Lie on your back, arms up, knees bent 90° above your hips.", "Press your lower back into the floor.", "Slowly lower the opposite arm and leg, return, switch sides."], x: "Lower back lifting off the floor, rushing." },
    "Lying leg raise": { m: "Lower abs", a: { hip: [60, 8], shoulder: [30, 8], head: [18, 10], elbow: [42, 7], hand: [54, 7], knee: [82, 9], foot: [104, 9] }, b: { hip: [60, 8], shoulder: [30, 8], head: [18, 10], elbow: [42, 7], hand: [54, 7], knee: [64, 38], foot: [66, 66] }, s: ["Lie flat, hands by your sides or under your hips.", "Keep legs straight and lift them until they point at the ceiling.", "Lower slowly without arching your back. Bend knees to make it easier."], x: "Swinging the legs, arching your lower back." },
    "Incline walk": { m: "Cardio, fat burning", a: { ground: [[2, 5], [118, 25]], foot: [44, 12], knee: [48, 38], hip: [56, 62], shoulder: [62, 92], head: [64, 104], elbow: [70, 76], hand: [78, 66], foot2: [72, 17], knee2: [66, 40], elbow2: [56, 76], hand2: [50, 64] }, b: { ground: [[2, 5], [118, 25]], foot: [72, 17], knee: [66, 40], hip: [56, 62], shoulder: [62, 92], head: [64, 104], elbow: [56, 76], hand: [50, 64], foot2: [44, 12], knee2: [48, 38], elbow2: [70, 76], hand2: [78, 66] }, s: ["Treadmill incline 5 to 12 at a brisk walking pace.", "Walk tall and swing your arms. Don't hold the handrails.", "Aim for a pace where you can talk only in short sentences."], x: "Leaning on the handrails, which cancels most of the work." }
  };

  // Day n of the person's 90 days. Day 1 starts the week; every 7th day is rest.
  function plan(n, startDate) {
    const wd = (n - 1) % 7, week = Math.floor((n - 1) / 7) + 1, odd = week % 2 === 1;
    const phase = n <= 30 ? 1 : n <= 60 ? 2 : 3, sets = phase === 1 ? 3 : 4;
    const date = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + n - 1);
    const o = { n, wd, week, phase, date, lifts: null, cardio: null };
    const L = (arr, main) => arr.map(([e, r], i) => ({ e, r, n: main && i < 3 ? sets : 3 }));
    if (wd === 0 || wd === 2 || wd === 4) {
      const w = (wd === 2) !== odd ? "A" : "B";
      o.kind = "strength"; o.title = "Strength " + w; o.lifts = L(w === "A" ? A : B, true); o.cardio = "Incline walk finisher, 15–20 min";
    } else if (wd === 1) {
      o.kind = "cardio"; o.title = phase === 3 ? "Intervals" : "Cardio";
      o.cardio = phase === 3 ? "30s fast / 90s easy × 8, plus 5 min warm-up and cool-down" : "Incline walk or cycling, 30–40 min";
    } else if (wd === 3) {
      o.kind = "core"; o.title = "Cardio + Core"; o.cardio = phase >= 2 ? "Intervals: 30s fast / 90s easy × 8" : "Incline walk or cycling, 25–30 min"; o.lifts = L(CORE, false);
    } else if (wd === 5) {
      o.kind = "walk"; o.title = "Long walk"; o.cardio = "Long easy walk or a sport you enjoy, 45–60 min";
    } else { o.kind = "rest"; o.title = "Rest day"; }
    return o;
  }

  function fig(p, label) {
    const L = (a, b, c) => `<line x1="${a[0]}" y1="${120 - a[1]}" x2="${b[0]}" y2="${120 - b[1]}" class="${c}"/>`;
    let s = ""; const g = p.ground || [[2, 5], [118, 5]]; s += L(g[0], g[1], "gnd");
    (p.props || []).forEach(([a, b]) => s += L(a, b, "prop"));
    const seg = (c, ...k) => { for (let i = 0; i < k.length - 1; i++) if (p[k[i]] && p[k[i + 1]]) s += L(p[k[i]], p[k[i + 1]], c); };
    seg("lim2", "foot2", "knee2", "hip"); seg("lim2", "shoulder", "elbow2", "hand2");
    seg("lim", "foot", "knee", "hip", "shoulder"); seg("lim", "shoulder", "elbow", "hand");
    s += `<circle cx="${p.head[0]}" cy="${120 - p.head[1]}" r="7" class="hd"/>`;
    if (p.db) s += `<rect x="${p.db[0] - 6}" y="${120 - p.db[1] - 3}" width="12" height="6" rx="1.5" class="dbl"/>`;
    return `<figure class="fg"><svg viewBox="0 0 120 124" role="img" aria-label="${label}">${s}</svg><figcaption>${label}</figcaption></figure>`;
  }
  function figs(e) {
    const x = EX[e];
    return `<div class="figs">${fig(x.a, "Start")}${x.hold ? `<div class="fg holdbox">Hold this position</div>` : fig(x.b, "Finish")}</div>`;
  }
  function howTo(e) {
    const x = EX[e];
    return figs(e) + `<ol>${x.s.map(s => `<li>${s}</li>`).join("")}</ol><div class="avoid"><b>Avoid:</b> ${x.x}</div>`;
  }

  window.PLAN = { PH, PC, BW, HAB, EX, plan, figs, howTo };
})();
