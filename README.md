# Open Read

> **An iPhone-first, installable Liquid Glass PWA for reading PDFs, EPUBs, and books — with dual-mode PDF rendering, persistent reading progress, highlights, Bionic Reading, RSVP speed reading, offline Book X-Ray, and procedural ambient soundscapes.**

**Live App (Install on iPhone Safari):** https://open-read.sidhhrana.workers.dev

---

## ✨ Highlights

### 🫧 iOS 26 Liquid Glass Interface
- Translucent floating pill controls, specular glass highlights, and a detached Search glass orb floating above smoothly scrolling cards.
- Dynamic safe-area awareness (`env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`), adaptive `theme-color` matching paper/dark surfaces, and standalone Home Screen launch on iPhone Safari.

### 📄 Aesthetic PDF & Book Import Studio
- **One-Tap iPhone Files Import**: Load `.pdf`, `.epub`, `.txt`, and `.md` files directly from iCloud Drive, On My iPhone, or Downloads (with multi-file batch import & drag-and-drop).
- **Live Page 1 Cover Rendering**: Automatically renders the first page of uploaded PDFs as crisp cover art and lets you customize Title, Author, and cover style (**Page 1 Art** vs **Classic Cloth Editions**).
- **Dual-Mode PDF Reader**:
  - **Original PDF Mode**: Retina-sharp `<canvas>` rendering with `1x`/`1.4x` zoom, horizontal swipe/tap page turns, page scrubber, page bookmarks, and quick page notes—works seamlessly even for scanned or diagram-heavy PDFs.
  - **Reflow Mode**: Extracts chapters/outlines into clean book typography with serif/sans/dyslexia-friendly fonts, multi-color highlighting, and text selection tools.

### 🧠 Power Reading Studio
- **Bulletproof Progress Sync**: Saves exact PDF page (`p. X/Y`), reflow chapter/paragraph, percentage, bookmarks, highlights, and reading time continuously to IndexedDB (`idb`).
- **Bionic Reading & Focus Spotlight**: Adjustable fixation bolding and tap-to-spotlight paragraph focus.
- **Hyper-Read (RSVP Speed Reader)**: Center-aligned Optimal Recognition Point (ORP) jet mode (`180–850 WPM`) with punctuation pacing.
- **Offline Book X-Ray**: Client-side entity/character frequency extraction, recurring motifs, reading time estimates, and spoiler-safe chapter recaps.
- **Audiobook TTS + Offline Web Audio Soundscapes**: Read Aloud with live paragraph tracking, voice/speed selector, sleep timer, and 5 synthesized zero-download ambient soundscapes (*Rain on Window*, *Cozy Fireplace*, *Library Silence*, *Night Ocean*, *Study Pad*).
- **Notes, Vocab Vault & Share Cards**: Collapsible per-book highlight cards, Markdown export, live word dictionary lookup with spaced-repetition flashcards, and high-DPI `<canvas>` PNG quote/milestone poster export.

---

## 🛠️ Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Phosphor Icons
- **PWA & Offline**: `vite-plugin-pwa` (Workbox precaching & auto-update Service Worker)
- **Storage**: Browser IndexedDB via `idb` (books, PDF blobs, highlights, bookmarks, vocabulary, daily logs)
- **Parsers & Rendering**: `pdfjs-dist` (local module worker), `jszip` (EPUB container/OPF/spine parser), Web Audio API, Web Speech API
- **Hosting**: Cloudflare Workers Static Assets (SPA routing + edge caching + Workers Logs & Traces)

---

## 📱 Install on iPhone

1. Open the hosted URL in **Safari** on your iPhone.
2. Tap the **Share** button (`□↑`) in the bottom bar.
3. Select **Add to Home Screen** → **Add**.
4. Launch **Open Read** from your Home Screen for full-screen standalone mode and offline reading.

---

## 💻 Local Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

Deploy to Cloudflare Workers:

```bash
npx wrangler deploy
```
