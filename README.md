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

## Releasing an update

1. Make the change.
2. Run `python tools/bump-build.py` (bumps the build number in `sw.js` and the markers in the other files).
3. Commit and push.

The installed app downloads the new build in the background the next time it's opened online. It only switches when **every** file is from the new build, so a half-finished GitHub Pages deploy can never leave it with mismatched files. It reloads into the new build on the title screen; if you're mid-game it waits until you go back to the title.

If you skip step 2, the installed app keeps the old version.

## Controls

**Touch:** swipe ← → move · drag ↓ soft drop · flick ↓ hard drop · swipe ↑ hold · tap rotate · tap the Hold box to hold.
**Buttons:** rotate left/right, hold, hard drop, ←, ↓, →. You can turn buttons and gestures on or off in the menu.
**Keyboard:** ← → move · ↓ soft drop · ↑/X rotate · Z rotate back · Space hard drop · C hold · P/Esc pause.
