# Stackfall

A falling-block puzzle game as an installable web app (PWA). No ads, no timers, no accounts. Works offline once installed.

## Files

| File | What it is |
|---|---|
| `index.html` | Page layout: HUD, board, hold/next panels, buttons, menus |
| `style.css` | Look and layout (portrait phone first) |
| `engine.js` | Game rules only: pieces, rotation + wall kicks, 7-bag, gravity, lock delay, scoring |
| `game.js` | Drawing, keyboard, on-screen buttons, swipe gestures, menus, settings |
| `sw.js` | Service worker for offline play |
| `manifest.webmanifest`, `icons/` | What makes it installable with its own icon |

## Run it on your PC

```
python -m http.server 8765
```
Then open http://127.0.0.1:8765

## Put it on your phone

Installing a PWA needs **HTTPS**, so host the folder somewhere free that serves it over HTTPS:

- **GitHub Pages:** push this folder to a repo, then Settings → Pages → deploy from the main branch.
- **Netlify / Cloudflare Pages:** drag and drop the folder into their deploy page.

On the phone, open the URL in Chrome → ⋮ menu → **Add to Home screen / Install app**. After the first load it works offline.

When you change the game, upload the new files. The installed app picks up the new version the next time it's opened (online) and launched again.

## Controls

**Touch:** swipe ← → move · drag ↓ soft drop · flick ↓ hard drop · swipe ↑ hold · tap rotate · tap the Hold box to hold.
**Buttons:** rotate left/right, hold, hard drop, ←, ↓, →. You can turn buttons and gestures on or off in the menu.
**Keyboard:** ← → move · ↓ soft drop · ↑/X rotate · Z rotate back · Space hard drop · C hold · P/Esc pause.
