# Open Read

> **An iPhone-first, installable Liquid Glass PWA for reading PDFs, EPUBs, and books — with faithful native PDF page rendering, persistent reading progress, highlights, Bionic Reading, RSVP speed reading, offline Book X-Ray, and procedural ambient soundscapes.**

**Live App (Install on iPhone Safari):** https://open-read.sidhhrana.workers.dev

---

## ✨ Highlights

### 🫧 iOS 26 Liquid Glass Interface
- Translucent floating pill controls, specular glass highlights, and a detached Search glass orb floating above smoothly scrolling cards.
- Dynamic safe-area awareness (`env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`), adaptive `theme-color` matching paper/dark surfaces, and standalone Home Screen launch on iPhone Safari.

### 📄 Aesthetic PDF & Book Import Studio
- **One-Tap iPhone Files Import**: Load `.pdf`, `.epub`, `.txt`, and `.md` files directly from iCloud Drive, On My iPhone, or Downloads (with multi-file batch import & drag-and-drop).
- **Live Page 1 Cover Rendering**: Automatically renders the first page of uploaded PDFs as crisp cover art and lets you customize Title, Author, and cover style (**Page 1 Art** vs **Classic Cloth Editions**).
- **Native Original PDF Viewer**: Displays uploaded PDFs faithfully as meant to be read—preserving exact layout, spacing, typography, columns, tables, and graphics with zero reflow distortion. Includes Retina `<canvas>` rendering with `TextLayer` text selection, continuous vertical scroll or optional single-page view, zoom (`100%–200%`), PDF outline navigation, in-PDF full-text search, clickable links, page bookmarks, and quick page notes.

### 🧠 Power Reading Studio
- **Bulletproof Progress Sync**: Saves exact PDF page (`p. X/Y`), reflow chapter/paragraph, percentage, bookmarks, highlights, and reading time continuously to IndexedDB (`idb`).
- **Bionic Reading & Focus Spotlight**: Adjustable fixation bolding and tap-to-spotlight paragraph focus.
- **Hyper-Read (RSVP Speed Reader)**: Center-aligned Optimal Recognition Point (ORP) jet mode (`180–850 WPM`) with punctuation pacing.
- **Offline Book X-Ray**: Client-side entity/character frequency extraction, recurring motifs, reading time estimates, and spoiler-safe chapter recaps.
- **Audiobook TTS (KittenTTS 2 Nano/Mini) + Offline Soundscapes**: Neural on-device TTS powered by KittenTTS 2 Nano & Mini (cached offline in browser storage via ONNX Runtime Web) with female & male character voices, expressive voice modulation & dialogue shift, live sentence highlighting on books & PDFs, one-tap `.wav` chapter export, Screen Wake Lock, sleep timer, and 5 procedural ambient soundscapes (*Rain on Window*, *Cozy Fireplace*, *Library Silence*, *Night Ocean*, *Study Pad*).
- **Notes, Vocab Vault & Share Cards**: Collapsible per-book highlight cards, Markdown export, live word dictionary lookup with spaced-repetition flashcards, and high-DPI `<canvas>` PNG quote/milestone poster export.

---

## 🛠️ Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Phosphor Icons
- **PWA & Offline**: `vite-plugin-pwa` (Workbox precaching & auto-update Service Worker)
- **Storage**: Browser IndexedDB via `idb` (books, PDF blobs, highlights, bookmarks, vocabulary, daily logs)
- **Parsers & Rendering**: `pdfjs-dist` (local module worker), `jszip`, `onnxruntime-web` (KittenTTS 2 Nano/Mini WASM inference), `phonemizer`, Web Audio API, Screen Wake Lock API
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
