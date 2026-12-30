# Sentience in the browser

The web version is a static site for https://sentience.angadkambli.com (Cloudflare Workers static assets, `wrangler.jsonc`).

## Build

```
node web/build.mjs
npx wrangler deploy
```

The first command writes the site to `build-web/site`. It needs git and Node 20 or later, on Windows (tested) or Linux (not tested). The first time it downloads Godot 3.3.4 and its export templates into `build-web/tools`, about 550 MB. It works on a copy of the project, so nothing here changes and no Godot has to be installed. `node web/build.mjs --test some.gd` builds into `build-web/test` instead, with that script running in the game as an autoload.

To look at the site, serve that folder with any web server; opening the file directly does not work.

## How it works

- **Engine.** The game was made with Godot 3.2.3, and the desktop project still belongs to that version. The web build uses 3.3.4, because native plugins in the browser came with 3.3. It is the template with plugins and without threads, so the site needs no special headers.
- **Effects.** They are the real ones: Effekseer's plugin already contains a WebAssembly build, and the engine loads it like on desktop. `addons/effekseer` is the copy in use; `assets/addons` is a leftover.
- **Files.** The engine and the game are stored as `.gz` and unpacked by the page, which keeps each file under Cloudflare's 25 MiB and lets the bar show real progress. They are in a folder named after their contents, so browsers can cache them for good.
- **Lighter assets.** `web/make-assets.py` makes the files in `web/assets`: the robot's sheets at 640 pixels a frame instead of 1024, the menu pictures and the red veil in the size a full HD window shows, the background as greyscale without loss, the level music as Vorbis. The build puts pictures in after the import and keeps the size the scenes know, so no scene changes. Files that nothing uses stay out.
- **Title film.** The original is 4K, and an engine in a browser decodes it at one picture a second. So the browser plays a 1080p copy, and the page (`web/page/index.html`) gives its pictures to the engine in place of those of a tiny copy that the engine plays.

## What differs from the desktop version

- Exit in the pause menu leads to the title, since a browser tab has nothing to quit to.
- What every level needs is loaded once, while the game starts, so levels and retries begin at once.
- A page with the controls and a Start button comes first. That click also lets the browser play sound.
- Saves are in the browser (IndexedDB): they survive a reload, but belong to that browser on that computer.

Three small changes apply to the desktop version too:

- `singletons/effect_clock.gd`: above 120 frames a second the plugin rounded its time step to zero, so on fast screens effects slowed down or stood still.
- The decorative blade in level 2 has an empty script, and finishing level 5 no longer tries to load a level 6. Both only wrote errors to the log.

## Known limits

- It needs a keyboard, a mouse, WebGL 2 and textures of 8192 pixels. Phones get a note saying so, and nothing is downloaded there.
- In windows wider than about 17:10 there are narrow black bars at the sides, as on desktop.
- In full screen, Esc pauses the game only in browsers that let a page have that key (Chrome and Edge); elsewhere it leaves full screen first.
- The console shows warnings about several environments in the laser levels, as the desktop version does, and one from the browser about the way Godot 3 plays sound.
- After changing Godot's version, check `patchEngineScript` and the picture format in `web/build.mjs`. The plugin's WebAssembly build has the older of Emscripten's two library formats, so Godot 3.5 and later, made with a newer Emscripten, will probably not load it.
