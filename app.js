"use strict";

const $ = (s) => document.querySelector(s);
const ROMAN = ["0","I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII","XIII","XIV","XV","XVI","XVII","XVIII","XIX","XX","XXI"];
const JOURNAL_KEY = "roomzero-tarot-journal";

// ---------- Randomness ----------
// Unbiased integer in [0, n) using rejection sampling over crypto random values.
function randInt(n) {
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= limit);
  return buf[0] % n;
}
// Fisher-Yates; returns a new array.
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- Helpers ----------
const cardByN = (n) => CARDS.find((c) => c.n === n);
const label = (card, rev) => card.name + (rev ? " (reversed)" : "");
function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}
function warnMissing(img) {
  img.addEventListener("error", () => console.warn("Card image missing:", img.getAttribute("src")), { once: true });
}

// ---------- Sound ----------
// The flip sound is synthesized with Web Audio, so there are no audio files to ship.
const SOUND_KEY = "roomzero-tarot-sound";
let audioCtx = null;
let soundOn = true;
try { soundOn = localStorage.getItem(SOUND_KEY) !== "off"; } catch {}

function setSound(on) {
  soundOn = on;
  const b = $("#sound-toggle");
  b.textContent = on ? "Sound on" : "Sound off";
  b.setAttribute("aria-pressed", String(on));
  try { localStorage.setItem(SOUND_KEY, on ? "on" : "off"); } catch {}
}
setSound(soundOn);
$("#sound-toggle").addEventListener("click", () => setSound(!soundOn));

// Noise swept down through a band-pass filter: the basic "paper" sound.
function swish(ctx, t, dur, f0, f1, vol) {
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buf;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 0.8;
  bp.frequency.setValueAtTime(f0, t);
  bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.15);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  noise.connect(bp).connect(g).connect(ctx.destination);
  noise.start(t);
  noise.stop(t + dur + 0.01);
}

// A card sliding across the cloth, starting `delay` seconds from now.
function playSlide(delay = 0) {
  if (!soundOn) return;
  try {
    audioCtx ??= new AudioContext();
    swish(audioCtx, audioCtx.currentTime + delay, 0.35, 900, 220, 0.22);
  } catch (err) {
    console.warn("Sound unavailable:", err);
  }
}

// A low, soft chord that fades out over about two seconds: the reading is complete.
function playTone() {
  if (!soundOn) return;
  try {
    audioCtx ??= new AudioContext();
    const ctx = audioCtx, t = ctx.currentTime;
    for (const [freq, vol] of [[110, 0.16], [164.8, 0.09], [220, 0.05]]) {
      const osc = ctx.createOscillator();
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 2.3);
    }
  } catch (err) {
    console.warn("Sound unavailable:", err);
  }
}

function playFlip() {
  if (!soundOn) return;
  try {
    audioCtx ??= new AudioContext();
    const ctx = audioCtx, t = ctx.currentTime;
    swish(ctx, t, 0.25, 2600, 500, 0.3);
    // Soft tap as the card lands (the flip animation lasts 0.8s).
    const land = t + 0.55;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(140, land);
    osc.frequency.exponentialRampToValueAtTime(55, land + 0.12);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, land);
    g2.gain.exponentialRampToValueAtTime(0.25, land + 0.01);
    g2.gain.exponentialRampToValueAtTime(0.0001, land + 0.15);
    osc.connect(g2).connect(ctx.destination);
    osc.start(land);
    osc.stop(land + 0.16);
  } catch (err) {
    console.warn("Sound unavailable:", err);
  }
}

// ---------- Views ----------
function showView(name) {
  for (const b of document.querySelectorAll("nav button")) {
    if (b.dataset.view === name) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  for (const v of ["draw", "deck", "journal"]) $("#view-" + v).hidden = v !== name;
  if (name === "journal") renderJournal();
}
document.querySelector("nav").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-view]");
  if (b) { showView(b.dataset.view); setMenu(false); }
});

// Phones: header menu and the Options toggle.
function setMenu(open) {
  document.querySelector("header").classList.toggle("menu-open", open);
  $("#menu-btn").setAttribute("aria-expanded", String(open));
}
$("#menu-btn").addEventListener("click", () => setMenu(!document.querySelector("header").classList.contains("menu-open")));
$("#options-btn").addEventListener("click", () => {
  const open = $("#draw-form").classList.toggle("show-options");
  $("#options-btn").setAttribute("aria-expanded", String(open));
});

// ---------- Drawing on the table ----------
let reading = null; // { spread, reversals, question, cards: [{ pos, card, rev, shown }] }
let busy = false;   // true while cards are moving
let current = -1;   // card whose meaning the phone panel shows
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

// ---------- Reading panel (slides up from the bottom of the screen) ----------
// States: "open" (desktop: the reading; phones: a compact strip), "big" (phones only:
// most of the screen) and "min" (only its bar). One button steps through them.
const panel = $("#panel");
const toggleBtn = $("#panel-toggle");
const phone = matchMedia("(max-width: 640px)"); // keep in step with style.css
let panelState = "open";
function setPanel(state) {
  panelState = state;
  panel.classList.add("open");
  panel.classList.toggle("big", state === "big");
  panel.classList.toggle("min", state === "min");
  toggleBtn.textContent =
    state === "min" ? (phone.matches ? "Show" : "Expand")
    : state === "open" && phone.matches ? "Expand"
    : "Hide";
  toggleBtn.setAttribute("aria-expanded", String(state !== "min"));
}
function openPanel() {
  if (!panel.classList.contains("open") || panelState === "min") setPanel("open");
}
function closePanel() {
  panel.classList.remove("open", "min", "big");
  panelState = "open";
}
toggleBtn.addEventListener("click", () => {
  const next = phone.matches ? { open: "big", big: "min", min: "open" } : { open: "min", big: "min", min: "open" };
  setPanel(next[panelState]);
});

// Scroll the panel so the highlighted card's meaning is in view.
function showCurrent() {
  const li = $("#meanings li.current");
  if (li) scrollPanelTo(li);
}
// Small random tilts so cards don't sit perfectly straight. Visual only; not part of the draw.
const jitter = (deg) => (Math.random() * 2 - 1) * deg;

const select = $("#spread-select");
for (const s of SPREADS) select.append(el("option", { value: s.id, textContent: s.name }));

// The deck: a few stacked card backs. The last one is the top card.
const deckBtn = $("#deck");
for (let i = 0; i < 5; i++) {
  const img = el("img", { src: CARD_BACK, alt: "" });
  img.style.transform = `translate(${-i * 1.2}px, ${-i * 1.6}px) rotate(${jitter(2.5)}deg)`;
  deckBtn.append(img);
}
deckBtn.addEventListener("click", () => $("#draw-form").requestSubmit());

// Empty spots on the cloth, one per position.
function renderSlots(spread) {
  const wrap = $("#spread");
  wrap.className = "spread size-" + spread.positions.length;
  wrap.replaceChildren(...spread.positions.map((pos) =>
    el("figure", { className: "slot" }, el("div", { className: "spot" }), el("figcaption", { textContent: pos }))));
}
renderSlots(SPREADS[0]);

select.addEventListener("change", async () => {
  if (busy) return;
  busy = true;
  try {
    await collect();
    $("#table").classList.remove("dealt");
    reading = null;
    current = -1;
    closePanel();
    $("#reading").hidden = true;
    $("#hint").hidden = false;
    renderSlots(SPREADS.find((s) => s.id === select.value));
  } finally { busy = false; }
});

$("#draw-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  busy = true;
  try {
    await collect();
    $("#table").classList.remove("dealt"); // full-size deck for the shuffle
    const spread = SPREADS.find((s) => s.id === select.value);
    const deck = shuffle(CARDS);
    const reversals = $("#reversals").checked;
    reading = {
      spread,
      reversals,
      question: $("#question").value.trim(),
      cards: spread.positions.map((pos, i) => ({
        pos, card: deck[i], rev: reversals && randInt(2) === 1, shown: false,
      })),
    };
    $("#notes").value = "";
    $("#status").textContent = "";
    current = -1;
    closePanel();
    $("#hint").hidden = true;
    $("#reading").hidden = true;
    renderSlots(spread);
    await shuffleDeck();
    await deal();
    $("#table").classList.add("dealt"); // phones: deck shrinks out of the way
    $("#reading").hidden = false;
    renderMeanings();
    openPanel();
  } finally { busy = false; }
});

function makeCard(slot, i) {
  const back = el("img", { className: "face back", src: CARD_BACK, alt: "" });
  const front = el("img", { className: "face front" + (slot.rev ? " rev" : ""), src: slot.card.img, alt: "" });
  warnMissing(front);
  const btn = el("button", { type: "button", className: "card" }, el("div", { className: "inner" }, back, front));
  btn.setAttribute("aria-label", `Face-down card for ${slot.pos}. Press to turn it over.`);
  btn.addEventListener("click", () => {
    if (busy) return; // cards are moving, or the reading is being laid out
    if (!slot.shown) return reveal(i);
    // Show this card's meaning in the panel. "View card" in the panel opens the large view.
    current = i;
    renderMeanings();
    openPanel();
    showCurrent();
  });
  btn.style.transform = `rotate(${jitter(2)}deg)`;
  return btn;
}

// Transform that puts `node` (currently at its resting place) on top of the deck.
function onDeck(node) {
  const d = deckBtn.lastElementChild.getBoundingClientRect();
  const r = node.getBoundingClientRect();
  const dx = d.left + d.width / 2 - (r.left + r.width / 2);
  const dy = d.top + d.height / 2 - (r.top + r.height / 2);
  return `translate(${dx}px, ${dy}px) scale(${d.width / r.width}) rotate(${jitter(6)}deg)`;
}

async function shuffleDeck() {
  if (reduceMotion.matches) return;
  playSlide(0);
  playSlide(0.42);
  await Promise.all([...deckBtn.children].map((img, i) => {
    const base = img.style.transform;
    const dir = i % 2 ? 1 : -1;
    return img.animate(
      [{ transform: base }, { transform: `${base} translateX(${dir * 30}%) rotate(${dir * 7}deg)` }, { transform: base }],
      { duration: 420, delay: i * 35, iterations: 2, easing: "ease-in-out" },
    ).finished;
  }));
}

// Each card leaves the top of the deck and slides to its spot.
async function deal() {
  const spots = $("#spread").querySelectorAll(".spot");
  await Promise.all(reading.cards.map((slot, i) => {
    const btn = makeCard(slot, i);
    spots[i].append(btn);
    if (reduceMotion.matches) {
      return btn.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: i * 150, fill: "backwards" }).finished;
    }
    playSlide(i * 0.32);
    return btn.animate(
      [{ transform: onDeck(btn) }, { transform: btn.style.transform }],
      { duration: 620, delay: i * 320, easing: "cubic-bezier(.2,.7,.2,1)", fill: "backwards" },
    ).finished;
  }));
}

// Sweep any cards on the table back into the deck.
async function collect() {
  const cards = [...$("#spread").querySelectorAll(".card")];
  if (!cards.length) return;
  if (reduceMotion.matches) {
    await Promise.all(cards.map((c) => c.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" }).finished));
    return;
  }
  playSlide(0);
  await Promise.all(cards.map((c, i) => c.animate(
    [{ transform: c.style.transform }, { transform: onDeck(c) }],
    { duration: 420, delay: i * 70, easing: "ease-in", fill: "forwards" },
  ).finished));
}

function reveal(i) {
  const slot = reading.cards[i];
  if (slot.shown) return;
  slot.shown = true;
  const btn = $("#spread").children[i].querySelector(".card");
  btn.classList.add("revealed");
  playFlip();
  btn.setAttribute("aria-label", `${slot.pos}: ${label(slot.card, slot.rev)}. Press for details.`);
  // Show just this card. After the last one, "Read the whole spread" appears under it.
  current = i;
  renderMeanings();
  openPanel();
  showCurrent();
}
// Stagger so each flip (and its sound) is distinct.
$("#reveal-all").addEventListener("click", () => {
  const r = reading;
  r.cards.forEach((_, i) => setTimeout(() => { if (reading === r) reveal(i); }, i * 350));
});

function meaningItem(s, i) {
  const view = el("button", { type: "button", className: "link", textContent: "View card" });
  view.addEventListener("click", () => openDetail(s.card, s.rev));
  return el("li", { className: i === current ? "current" : "" },
    el("h3", {}, el("span", { className: "muted", textContent: s.pos + " — " }), label(s.card, s.rev), " ", view),
    el("p", { className: "kw", textContent: (s.rev ? s.card.rev : s.card.up).join(" · ") }),
    el("p", { textContent: s.rev ? s.card.reversed : s.card.upright }),
  );
}

function fillSummary() {
  const lines = summarize(reading);
  $("#summary").hidden = lines.length === 0;
  $("#summary-text").replaceChildren(...lines.map((t) => el("p", { textContent: t })));
}

// Panel contents. Before "Read the whole spread": only the latest card.
// After: every card in spread order, then the reading as a whole.
function renderMeanings() {
  const done = reading.cards.every((s) => s.shown);
  if (done && reading.cards.length === 1) reading.assembled = true; // nothing to assemble
  const items = reading.assembled
    ? reading.cards.map(meaningItem)
    : reading.cards.flatMap((s, i) => (s.shown && i === current ? [meaningItem(s, i)] : []));
  $("#meanings").replaceChildren(...items);
  $("#reveal-all").hidden = done;
  $("#assemble").hidden = !done || !!reading.assembled;
  $("#finish").hidden = !reading.assembled;
  if (reading.assembled) fillSummary();
}

// Scroll inside the panel (never the page) so `node` is near the top.
function scrollPanelTo(node) {
  panel.scrollTo({ top: node.offsetTop - 56, behavior: reduceMotion.matches ? "auto" : "smooth" });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const FADE_UP = [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }];

// "Read the whole spread": lay the meanings out one by one, each card glowing as its
// meaning appears, then the reading as a whole with a low tone.
$("#assemble").addEventListener("click", async () => {
  if (busy) return;
  busy = true;
  try {
    reading.assembled = true;
    current = -1;
    if (phone.matches) setPanel("big"); // room for the whole reading
    $("#assemble").hidden = true;
    $("#finish").hidden = true;
    const list = $("#meanings");
    list.replaceChildren();
    panel.scrollTo({ top: 0 });
    fillSummary();

    if (reduceMotion.matches) {
      renderMeanings();
      $("#reading").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400 });
      return;
    }
    const cards = [...$("#spread").querySelectorAll(".card")];
    for (const [i, s] of reading.cards.entries()) {
      cards.forEach((c, j) => c.classList.toggle("glow", j === i));
      const li = meaningItem(s, i);
      list.append(li);
      li.animate(FADE_UP, { duration: 700, easing: "ease-out" });
      scrollPanelTo(li);
      await wait(1100);
    }
    await wait(400);
    cards.forEach((c) => c.classList.remove("glow"));
    const finish = $("#finish");
    finish.hidden = false;
    finish.animate(FADE_UP, { duration: 900, easing: "ease-out" });
    playTone();
    scrollPanelTo(finish);
  } finally {
    busy = false;
  }
});

// Combined reading: the spread's template sentence, then notes on pairs and patterns.
function summarize(r) {
  const lines = [];
  const words = r.cards.map((s) => (s.rev ? s.card.rev : s.card.up)[0]);
  if (r.spread.summary) lines.push(r.spread.summary.replace(/\{(\d+)\}/g, (_, i) => words[i] ?? ""));
  if (r.cards.length < 2) return lines;

  const nums = r.cards.map((s) => s.card.n);
  for (const c of COMBOS) if (c.cards.every((n) => nums.includes(n))) lines.push(c.text);

  const revs = r.cards.filter((s) => s.rev).length;
  if (revs === r.cards.length) lines.push("Every card came up reversed. Something is blocked or turned inward; look at what you are resisting.");
  else if (r.reversals && revs === 0) lines.push("Every card came up upright. The way is open; nothing here is fighting you.");

  if (r.cards.length >= 3) {
    const up = nums.every((n, i) => i === 0 || n > nums[i - 1]);
    const down = nums.every((n, i) => i === 0 || n < nums[i - 1]);
    if (up) lines.push("The card numbers climb from first to last: you are moving forward, further along the journey than before.");
    if (down) lines.push("The card numbers fall from first to last: you are circling back to an earlier lesson that is not finished with you.");
  }

  const heavy = nums.filter((n) => HEAVY.includes(n)).length;
  const bright = nums.filter((n) => BRIGHT.includes(n)).length;
  if (heavy >= 2) lines.push("Several of the deck's darkest cards fell together. Slow down and look closely before you act.");
  if (bright >= 2) lines.push("Several of the deck's brightest cards fell together. This is a hopeful reading.");
  return lines;
}

// ---------- Detail dialog ----------
function openDetail(card, rev) {
  const img = $("#detail-img");
  img.src = card.img;
  img.alt = label(card, rev);
  img.classList.toggle("rev", !!rev);
  $("#detail-num").textContent = ROMAN[card.n];
  $("#detail-name").textContent = card.name;
  $("#detail-orient").textContent = rev === undefined ? "" : rev ? "Drawn reversed" : "Drawn upright";
  $("#detail-up-kw").textContent = card.up.join(" · ");
  $("#detail-up").textContent = card.upright;
  $("#detail-rev-kw").textContent = card.rev.join(" · ");
  $("#detail-rev").textContent = card.reversed;
  $("#detail").showModal();
}
// Click on the backdrop closes the dialog.
$("#detail").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

// ---------- Deck browser ----------
for (const c of CARDS) {
  const img = el("img", { src: c.img, alt: "", loading: "lazy", decoding: "async" });
  warnMissing(img);
  const b = el("button", { type: "button" }, img);
  b.setAttribute("aria-label", `${ROMAN[c.n]}. ${c.name}`);
  b.addEventListener("click", () => openDetail(c));
  $("#deck-grid").append(b);
}

// ---------- Journal (localStorage) ----------
function loadJournal() {
  try { return JSON.parse(localStorage.getItem(JOURNAL_KEY)) || []; }
  catch { return []; }
}
function storeJournal(entries) {
  try { localStorage.setItem(JOURNAL_KEY, JSON.stringify(entries)); return true; }
  catch { return false; }
}

$("#save-reading").addEventListener("click", () => {
  const entries = loadJournal();
  entries.unshift({
    id: Date.now(),
    date: new Date().toISOString(),
    spread: reading.spread.name,
    question: reading.question,
    notes: $("#notes").value.trim(),
    summary: summarize(reading),
    cards: reading.cards.map((s) => ({ pos: s.pos, n: s.card.n, rev: s.rev })),
  });
  $("#status").textContent = storeJournal(entries)
    ? "Saved to your journal."
    : "Could not save: this browser is blocking storage.";
});

function renderJournal() {
  const entries = loadJournal();
  const list = $("#journal-list");
  list.replaceChildren();
  $("#journal-empty").hidden = entries.length > 0;
  for (const e of entries) {
    const del = el("button", { type: "button", textContent: "Delete" });
    del.addEventListener("click", () => {
      if (!confirm("Delete this reading?")) return;
      storeJournal(loadJournal().filter((x) => x.id !== e.id));
      renderJournal();
    });
    const when = new Date(e.date);
    list.append(el("article", { className: "entry" },
      el("time", { className: "muted", dateTime: e.date, textContent: when.toLocaleString() }),
      el("h3", { textContent: e.spread }),
      e.question ? el("p", { textContent: "“" + e.question + "”" }) : "",
      el("ul", {}, ...e.cards.map((c) => {
        const card = cardByN(c.n);
        return el("li", { textContent: `${c.pos}: ${card ? label(card, c.rev) : "unknown card"}` });
      })),
      ...(e.summary || []).map((t) => el("p", { textContent: t })),
      e.notes ? el("p", { className: "notes muted", textContent: e.notes }) : "",
      del,
    ));
  }
}

// ---------- Export as PNG ----------
function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("Could not load " + src));
    img.src = src;
  });
}

$("#save-png").addEventListener("click", async () => {
  const status = $("#status");
  const W = 400, H = 600, GAP = 40, PAD = 60, TOP = 130, BOTTOM = 110;
  const n = reading.cards.length;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(PAD * 2 + n * W + (n - 1) * GAP, 700);
  canvas.height = TOP + H + BOTTOM;
  const ctx = canvas.getContext("2d");
  const startX = (canvas.width - (n * W + (n - 1) * GAP)) / 2;

  ctx.fillStyle = "#0a0a0a";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = "center";
  ctx.fillStyle = "#b0262e";
  ctx.font = "34px Georgia, serif";
  ctx.fillText("//  ROOM ZERO", canvas.width / 2, 60);
  ctx.fillStyle = "#8c8882";
  ctx.font = "italic 22px Georgia, serif";
  ctx.fillText(reading.question ? "“" + reading.question + "”" : reading.spread.name, canvas.width / 2, 100, canvas.width - PAD * 2);

  try {
    const imgs = await Promise.all(reading.cards.map((s) => loadImage(s.card.img)));
    reading.cards.forEach((s, i) => {
      const x = startX + i * (W + GAP);
      ctx.save();
      if (s.rev) {
        ctx.translate(x + W / 2, TOP + H / 2);
        ctx.rotate(Math.PI);
        ctx.drawImage(imgs[i], -W / 2, -H / 2, W, H);
      } else {
        ctx.drawImage(imgs[i], x, TOP, W, H);
      }
      ctx.restore();
      ctx.fillStyle = "#8c8882";
      ctx.font = "18px Georgia, serif";
      ctx.fillText(s.pos.toUpperCase(), x + W / 2, TOP + H + 40, W);
      ctx.fillStyle = "#d9d5cd";
      ctx.font = "22px Georgia, serif";
      ctx.fillText(label(s.card, s.rev), x + W / 2, TOP + H + 72, W);
    });
    const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
    const a = el("a", { href: URL.createObjectURL(blob), download: "room-zero-reading.png" });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    status.textContent = "Image saved.";
  } catch (err) {
    // Browsers block canvas export for pages opened straight from disk (file://).
    status.textContent = location.protocol === "file:"
      ? "Saving an image needs the site served from a web server (see README)."
      : "Could not create the image: " + err.message;
  }
});
