# ROOM ZERO // Tarot

A static tarot reader for the ROOM ZERO Major Arcana deck. No install, no build, no internet needed.

## Run it

- **Quickest:** double-click `index.html`. Everything works except "Save as image", which browsers block for files opened from disk.
- **Full features:** serve the folder. In PowerShell, inside this folder:

  ```powershell
  npx serve .
  ```

  (or `python -m http.server`), then open the address it prints.

## Files

| File | What it is |
|------|------------|
| `index.html` | The page |
| `style.css` | Look and feel. Colors, font and card size are the variables at the top |
| `app.js` | Shuffle, spreads, flips, journal, image export |
| `cards.js` | Card names, images, keywords, meanings, and the spread list |
| `*.jpg` | Card art (`00_The_Fool.jpg` … `21_The_World.jpg`) and the card back `Back_A.jpg` |

## Replace card art

Overwrite a `.jpg` with the same filename, or change the `img` value for that card in `cards.js`. Art should be 2:3 portrait. A missing image prints a warning in the browser console (F12).

## Edit meanings

In `cards.js`, each card has `up` / `rev` (keywords) and `upright` / `reversed` (the reading text).

## Add a spread

Add a line to `SPREADS` at the bottom of `cards.js`:

```js
{ id: "door", name: "The Door", positions: ["Before it", "Behind it", "Whether to open it"] },
```

Any number of positions from 1 to 22 works. Add an optional `summary` sentence with `{0}`, `{1}`, `{2}` where each card's keyword should go; it becomes the first line of "The reading as a whole".

## Combined readings

"The reading as a whole" is built from the spread's `summary` sentence plus notes for:

- **Card pairs:** listed in `COMBOS` in `cards.js`. Add your own as `{ cards: [n, n], text: "..." }`.
- **All reversed or all upright**
- **Numbers rising or falling** across the spread
- **Several dark or bright cards together:** set by `HEAVY` and `BRIGHT`

## The table

Readings happen on a tarot table drawn in CSS (`.table` and `.cloth` in `style.css`). It reshapes for phones, with the deck moving below the cards. To use an illustrated table instead, save the image in this folder and set the variable at the top of the `.table` rule:

```css
--table-image: url("table.jpg");
```

Meanings appear in a panel that slides up from the bottom of the screen. While cards are being turned it shows only the latest one. After the last card, a **Read the whole spread** button lays the reading out: each meaning fades in while its card glows red, then the reading as a whole appears with a soft tone. (Single-card readings skip this step.) Tapping a turned card on the table marks its meaning in red. One button switches the panel between **Hide** (just its bar) and **Expand**; **View card** opens the large view.

On phones (640px wide or less) the layout is tighter: the section buttons fold into a **Menu** button, Reversals and the question sit behind **Options**, the reading panel opens as a compact strip (its button steps through Expand → Hide → Show), and the deck shrinks once the cards are dealt.

Tap the deck (or **Shuffle & draw**) to shuffle and deal. Drawing again sweeps the cards back into the deck first. Visitors who turn on "reduce motion" in their system settings see fades instead of slides and flips.

## Sound

The flip sound is generated in the browser (no audio files). The "Sound on/off" button is remembered per visitor. To change the sound, edit `playFlip()` in `app.js`.

## Self-host

Copy this whole folder to any web server (or a home machine running `npx serve`). To embed on a band site, put it in a subfolder and link or `<iframe>` to its `index.html`.

## Notes

- After changing `style.css`, `app.js` or `cards.js`, bump the `?v=` number on their links in `index.html` (e.g. `?v=3` → `?v=4`) so visitors don't get an old cached copy.

- Saved readings live in the visitor's own browser (localStorage). Nothing is sent anywhere.
- Card images are about 700 KB each. If the site feels slow on mobile data, convert them to WebP and update the filenames in `cards.js`.
