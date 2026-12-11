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

function playFlip() {
  if (!soundOn) return;
  try {
    audioCtx ??= new AudioContext();
    const ctx = audioCtx, t = ctx.currentTime;
    // Swish: a quarter-second of noise swept down through a band-pass filter.
    const len = Math.floor(ctx.sampleRate * 0.25);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(2600, t);
    bp.frequency.exponentialRampToValueAtTime(500, t + 0.25);
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, t);
    g1.gain.exponentialRampToValueAtTime(0.3, t + 0.03);
    g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    noise.connect(bp).connect(g1).connect(ctx.destination);
    noise.start(t);
    noise.stop(t + 0.26);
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
  if (b) showView(b.dataset.view);
});

// ---------- Drawing ----------
let reading = null; // { spread, question, cards: [{ pos, card, rev, shown }] }

const select = $("#spread-select");
for (const s of SPREADS) select.append(el("option", { value: s.id, textContent: s.name }));

$("#draw-form").addEventListener("submit", (e) => {
  e.preventDefault();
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
  renderSpread();
});

function renderSpread() {
  const wrap = $("#spread");
  wrap.replaceChildren();
  wrap.className = "spread size-" + reading.cards.length;
  reading.cards.forEach((slot, i) => {
    const back = el("img", { className: "face back", src: CARD_BACK, alt: "" });
    const front = el("img", { className: "face front" + (slot.rev ? " rev" : ""), src: slot.card.img, alt: "" });
    warnMissing(front);
    const btn = el("button", { type: "button", className: "card" }, el("div", { className: "inner" }, back, front));
    btn.setAttribute("aria-label", `Face-down card for ${slot.pos}. Press to turn it over.`);
    btn.addEventListener("click", () => (slot.shown ? openDetail(slot.card, slot.rev) : reveal(i)));
    wrap.append(el("figure", { className: "slot" }, btn, el("figcaption", { textContent: slot.pos })));
  });
  $("#hint").hidden = true;
  $("#reading").hidden = false;
  $("#reveal-all").hidden = false;
  $("#finish").hidden = true;
  renderMeanings();
}

function reveal(i) {
  const slot = reading.cards[i];
  if (slot.shown) return;
  slot.shown = true;
  const btn = $("#spread").children[i].querySelector(".card");
  btn.classList.add("revealed");
  playFlip();
  btn.setAttribute("aria-label", `${slot.pos}: ${label(slot.card, slot.rev)}. Press for details.`);
  renderMeanings();
}
// Stagger so each flip (and its sound) is distinct.
$("#reveal-all").addEventListener("click", () => {
  const r = reading;
  r.cards.forEach((_, i) => setTimeout(() => { if (reading === r) reveal(i); }, i * 350));
});

function renderMeanings() {
  const list = $("#meanings");
  list.replaceChildren();
  for (const s of reading.cards) {
    if (!s.shown) continue;
    list.append(el("li", {},
      el("h3", {}, el("span", { className: "muted", textContent: s.pos + " — " }), label(s.card, s.rev)),
      el("p", { className: "kw", textContent: (s.rev ? s.card.rev : s.card.up).join(" · ") }),
      el("p", { textContent: s.rev ? s.card.reversed : s.card.upright }),
    ));
  }
  const done = reading.cards.every((s) => s.shown);
  $("#reveal-all").hidden = done;
  $("#finish").hidden = !done;
  if (done) {
    const lines = summarize(reading);
    $("#summary").hidden = lines.length === 0;
    $("#summary-text").replaceChildren(...lines.map((t) => el("p", { textContent: t })));
  }
}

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
