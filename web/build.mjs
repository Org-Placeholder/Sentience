// Builds the web version into build-web/site:  node web/build.mjs
//
// Needs Node 20 or later on Windows or Linux. Godot 3.3.4 and its web template are downloaded into build-web/tools the
// first time (about 550 MB, from the engine's own releases). To use a copy you have, give its path in GODOT_334 and
// the path of webassembly_gdnative_release.zip in GODOT_334_WEB.
//
//   --test <file.gd>   adds a script as an autoload named WebTest and builds into build-web/test instead
//
// The project itself is not touched: everything happens on a copy in build-web/project.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'web'), BUILD = join(ROOT, 'build-web');
const PROJECT = join(BUILD, 'project'), EXPORT = join(BUILD, 'export'), TOOLS = join(BUILD, 'tools');
const testScript = process.argv.includes('--test') ? process.argv[process.argv.indexOf('--test') + 1] : null;
const SITE = join(BUILD, testScript ? 'test' : 'site');
const FILE_LIMIT = 25 * 1024 * 1024; // Cloudflare's, for one file

// Files that no scene or script uses, and the plugin's builds for other systems.
const LEFT_OUT = [
  /^assets\/addons\//, process.platform === 'linux' ? /^addons\/effekseer\/bin\/(android|ios|osx|windows)\// : /^addons\/effekseer\/bin\/(android|ios|osx|linux)\//,
  /^assets\/videos\/(IntroVideo|title)\./, /^assets\/images\/adve\//, /^assets\/images\/Turret1/,
  /^assets\/images\/(blade|dialogue_frame_protagonist|light)\.png/, /^assets\/images\/bullet\.jpg/,
  /^assets\/images\/spritesheets\/climbing_sprites\./, /^Music\/(Jump_02|Shoot_00)\./, /^effects\/test\./,
  /^(web|build-web)\//, /^wrangler\.jsonc$/, /\.md$/, /^\.import\//, /^export_presets\.cfg$/,
];
// Lighter copies from web/assets (see web/make-assets.py) that take the place of whole files ...
const REPLACED = { 'assets/videos/MainMenu.webm': 'MainMenu.webm', 'assets/images/icon.png': 'icon.png' };
// ... and of pictures the engine has already imported, which keep the size the scenes know them by.
const PICTURES = ['gray.png', 'running_sprites.webp', 'gun_walking_sprites.webp', 'damage.webp', 'LevelSelect.webp', 'GameOverScreen.webp'];

const size = path => statSync(path).size;
const mb = bytes => `${(bytes / 1e6).toFixed(1)} MB`;
const fail = message => { console.error(`\n${message}`); process.exit(1); };

// --- The engine ---------------------------------------------------------------------------------------------------
const RELEASE = 'https://github.com/godotengine/godot-builds/releases/download/3.3.4-stable/';
const DOWNLOADS = {
  windows: ['Godot_v3.3.4-stable_win64.exe.zip', 'e4bd58eb9aa38dad9b7725e5665f2e7c52f7a1808fbaa2185db1e543c59da24bff330b533e1f0d7163074fb4008e18c8d6e19f13ca1e8dcb2a39e0d067ad394e'],
  linux: ['Godot_v3.3.4-stable_linux_headless.64.zip', null],
  templates: ['Godot_v3.3.4-stable_export_templates.tpz', '1c5463842148b2682ae4122b818b5612bd22f2eafd57ba27c393c837721e81a3e6ba8c8680702ebeb2fca605d7b93c1fe0d3d13039630c6953673f72c8f13a21'],
};

function run(program, args, options = {}) {
  const result = spawnSync(program, args, { stdio: 'inherit', ...options });
  if (result.error) fail(`${program} could not start: ${result.error.message}`);
  return result;
}

async function download([name, sha512]) {
  const file = join(TOOLS, name);
  if (!existsSync(file)) {
    console.log(`Downloading ${name} ...`);
    if (run('curl', ['-fL', '--retry', '3', '-o', `${file}.part`, RELEASE + name]).status !== 0) fail(`Could not download ${name}.`);
    if (sha512) {
      const hash = createHash('sha512');
      for await (const chunk of createReadStream(`${file}.part`)) hash.update(chunk);
      if (hash.digest('hex') !== sha512) fail(`${name} is not the file that was expected. Delete build-web/tools and try again.`);
    }
    cpSync(`${file}.part`, file); rmSync(`${file}.part`);
  }
  return file;
}

function unzip(archive, folder, members = []) {
  mkdirSync(folder, { recursive: true });
  // bsdtar reads zip files; it comes with Windows. Elsewhere use unzip.
  const zip = process.platform === 'win32' ? run(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', archive, '-C', folder, ...members]) : run('unzip', ['-oq', archive, ...members, '-d', folder]);
  if (zip.status !== 0) fail(`Could not unpack ${archive}.`);
}

async function getEngine() {
  mkdirSync(TOOLS, { recursive: true }); writeFileSync(join(BUILD, '.gdignore'), '');
  let godot = process.env.GODOT_334, template = process.env.GODOT_334_WEB;
  if (!godot) {
    const linux = process.platform === 'linux';
    if (!linux && process.platform !== 'win32') fail('Give the path of Godot 3.3.4 in GODOT_334.');
    godot = join(TOOLS, 'godot', linux ? 'Godot_v3.3.4-stable_linux_headless.64' : 'Godot_v3.3.4-stable_win64.exe');
    if (!existsSync(godot)) unzip(await download(linux ? DOWNLOADS.linux : DOWNLOADS.windows), join(TOOLS, 'godot'));
    // Keeps the engine's settings beside it, away from any Godot installed on this computer.
    writeFileSync(join(TOOLS, 'godot', '_sc_'), '');
  }
  if (!template) {
    template = join(TOOLS, 'templates', 'webassembly_gdnative_release.zip');
    if (!existsSync(template)) unzip(await download(DOWNLOADS.templates), TOOLS, ['templates/webassembly_gdnative_release.zip', 'templates/version.txt']);
  }
  for (const path of [godot, template]) if (!existsSync(path)) fail(`${path} does not exist.`);
  return { godot: resolve(godot), template: resolve(template) };
}

// --- The project's copy -------------------------------------------------------------------------------------------
function copyProject(template) {
  const listed = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' });
  if (listed.status !== 0) fail('git could not list the project\'s files.');
  const wanted = new Set(listed.stdout.split('\0').filter(path => path && !LEFT_OUT.some(rule => rule.test(path)) && existsSync(join(ROOT, path))));
  // Imported files stay from the last build, so only changed ones are imported again.
  if (existsSync(PROJECT)) for (const name of readdirSync(PROJECT)) if (name !== '.import') rmSync(join(PROJECT, name), { recursive: true, force: true });
  for (const path of wanted) {
    const from = REPLACED[path] ? join(WEB, 'assets', REPLACED[path]) : join(ROOT, path), to = join(PROJECT, path);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to, { preserveTimestamps: true });
  }
  // The levels' music as Vorbis.
  rmSync(join(PROJECT, 'Music/cyberpunk-street.wav')); rmSync(join(PROJECT, 'Music/cyberpunk-street.wav.import'));
  cpSync(join(WEB, 'assets/cyberpunk-street.ogg'), join(PROJECT, 'Music/cyberpunk-street.ogg'), { preserveTimestamps: true });
  for (const name of readdirSync(join(PROJECT, 'gameplay_scenes/levels')).filter(name => name.endsWith('.tscn'))) {
    const file = join(PROJECT, 'gameplay_scenes/levels', name);
    writeFileSync(file, readFileSync(file, 'utf8').replaceAll('Music/cyberpunk-street.wav', 'Music/cyberpunk-street.ogg'));
  }
  // Sharp on screens that show several pixels for one of the page's.
  const settings = join(PROJECT, 'project.godot');
  writeFileSync(settings, readFileSync(settings, 'utf8').replace('[display]', '[display]\n\nwindow/dpi/allow_hidpi=true'));
  if (testScript) {
    cpSync(testScript, join(PROJECT, 'webtest.gd'));
    writeFileSync(settings, readFileSync(settings, 'utf8').replace(/^EffectClock=.*$/m, '$&\nWebTest="*res://webtest.gd"'));
  }
  // export_type 2 is the template that can load native plugins; it has no threads.
  writeFileSync(join(PROJECT, 'export_presets.cfg'), `[preset.0]

name="Web"
platform="HTML5"
runnable=true
custom_features=""
export_filter="all_resources"
include_filter=""
exclude_filter=""
export_path=""
script_export_mode=1
script_encryption_key=""

[preset.0.options]

custom_template/debug=""
custom_template/release="${template.replaceAll('\\', '/')}"
variant/export_type=2
vram_texture_compression/for_desktop=true
vram_texture_compression/for_mobile=false
html/custom_html_shell=""
html/head_include=""
html/canvas_resize_policy=2
html/experimental_virtual_keyboard=false
`);
}

function exportProject(godot) {
  rmSync(EXPORT, { recursive: true, force: true }); mkdirSync(EXPORT, { recursive: true });
  console.log('Exporting with Godot (importing everything the first time takes about a minute) ...');
  const result = run(godot, ['--no-window', '--audio-driver', 'Dummy', '--path', PROJECT, '--export', 'Web', join(EXPORT, 'index.html')],
    { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true, timeout: 15 * 60000 });
  const log = result.stdout + result.stderr;
  writeFileSync(join(BUILD, 'export.log'), log);
  const errors = log.split(/\r?\n/).filter(line => /SCRIPT ERROR|Parse Error|Error importing/.test(line));
  if (errors.length || !existsSync(join(EXPORT, 'index.pck'))) fail(`The export failed; see build-web/export.log.\n${errors.join('\n')}`);
}

// --- The pack -----------------------------------------------------------------------------------------------------
function readPack(file) {
  const data = readFileSync(file), files = [];
  if (data.toString('latin1', 0, 4) !== 'GDPC' || data.readUInt32LE(4) !== 1) fail('index.pck has an unknown format.');
  let at = 20 + 64; // the engine's version, then reserved space
  for (let left = data.readUInt32LE(at), _ = at += 4; left > 0; left--) {
    const length = data.readUInt32LE(at); at += 4;
    const path = data.toString('utf8', at, at + length).replace(/\0+$/, ''); at += length;
    const offset = Number(data.readBigUInt64LE(at)), bytes = Number(data.readBigUInt64LE(at + 8)); at += 32;
    files.push({ path, data: data.subarray(offset, offset + bytes) });
  }
  return { header: Buffer.from(data.subarray(0, 84)), files };
}

function writePack({ header, files }) {
  const names = files.map(({ path }) => { const name = Buffer.from(path); return Buffer.concat([name, Buffer.alloc((4 - name.length % 4) % 4)]); });
  let offset = header.length + 4 + names.reduce((sum, name) => sum + 4 + name.length + 32, 0);
  const index = [], body = [];
  files.forEach(({ data }, i) => {
    const gap = (16 - offset % 16) % 16; offset += gap;
    const entry = Buffer.alloc(4 + names[i].length + 32);
    entry.writeUInt32LE(names[i].length, 0); names[i].copy(entry, 4);
    entry.writeBigUInt64LE(BigInt(offset), 4 + names[i].length); entry.writeBigUInt64LE(BigInt(data.length), 12 + names[i].length);
    createHash('md5').update(data).digest().copy(entry, 20 + names[i].length);
    index.push(entry); body.push(Buffer.alloc(gap), data); offset += data.length;
  });
  const count = Buffer.alloc(4); count.writeUInt32LE(files.length);
  return Buffer.concat([header, count, ...index, ...body]);
}

function pictureSize(data) {
  if (data.toString('latin1', 1, 4) === 'PNG') return [data.readUInt32BE(16), data.readUInt32BE(20)];
  const kind = data.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1];
  if (kind === 'VP8 ') return [data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff];
  return fail('A picture in web/assets has an unknown format.');
}

// Puts another picture into an imported texture. The header can hold two sizes, that of the picture and the one the
// game sees; the second stays as it was.
function replacePicture(texture, picture) {
  if (texture.toString('latin1', 0, 4) !== 'GDST') fail('An imported texture has an unknown format.');
  const LOSSLESS = 1 << 20, LOSSY = 1 << 21, MIPMAPS = 1 << 23;
  const [width, height] = [texture.readUInt16LE(4), texture.readUInt16LE(8)], [w, h] = pictureSize(picture);
  const format = texture.readUInt32LE(16);
  if (!(format & LOSSLESS) || format & MIPMAPS) fail('An imported texture is not stored the way this script knows.');
  const png = picture.toString('latin1', 1, 4) === 'PNG';
  const head = Buffer.alloc(32); texture.copy(head, 0, 0, 20);
  head.writeUInt16LE(w, 4); head.writeUInt16LE(w === width ? 0 : width, 6);
  head.writeUInt16LE(h, 8); head.writeUInt16LE(h === height ? 0 : height, 10);
  head.writeUInt32LE((png ? format : format & ~LOSSLESS | LOSSY) >>> 0, 16);
  head.writeUInt32LE(1, 20); head.writeUInt32LE(picture.length + 4, 24); head.write(png ? 'PNG ' : 'WEBP', 28, 'latin1');
  return Buffer.concat([head, picture]);
}

function lightenPack() {
  const pack = readPack(join(EXPORT, 'index.pck'));
  for (const name of PICTURES) {
    const stem = basename(name, extname(name));
    const entry = pack.files.find(({ path }) => new RegExp(`^res://\\.import/${stem}\\.(png|jpg)-[0-9a-f]+\\.stex$`).test(path));
    if (!entry) fail(`${stem} is not in the pack.`);
    entry.data = replacePicture(entry.data, readFileSync(join(WEB, 'assets', name)));
  }
  return writePack(pack);
}

// --- The site -----------------------------------------------------------------------------------------------------
// Godot 3.3 compares the canvas's whole size in pixels with one that can have a fraction (1366 x 1.25), finds them
// different, and sets up the canvas again in every frame. Round both.
function patchEngineScript(script) {
  for (const [from, to] of [
    ['width=window.innerWidth*scale;height=window.innerHeight*scale', 'width=Math.floor(window.innerWidth*scale);height=Math.floor(window.innerHeight*scale)'],
    ['const csw=`${width/scale}px`;const csh=`${height/scale}px`', 'const csw=`${Math.round(width/scale)}px`;const csh=`${Math.round(height/scale)}px`'],
  ]) {
    if (script.split(from).length !== 2) fail('The engine\'s script is not the one this build knows (Godot 3.3.4).');
    script = script.replace(from, () => to);
  }
  return Buffer.from(script);
}

function writeSite(pack) {
  rmSync(SITE, { recursive: true, force: true });
  const plugin = readdirSync(EXPORT).find(name => /^libeffekseer.*\.wasm$/.test(name));
  if (!plugin) fail('The Effekseer plugin is not in the export.');
  const files = {
    'index.wasm': readFileSync(join(EXPORT, 'index.wasm')), 'index.side.wasm': readFileSync(join(EXPORT, 'index.side.wasm')),
    [plugin]: readFileSync(join(EXPORT, plugin)), 'index.pck': pack,
    'index.js': patchEngineScript(readFileSync(join(EXPORT, 'index.js'), 'utf8')),
    'index.audio.worklet.js': readFileSync(join(EXPORT, 'index.audio.worklet.js')),
    'film.webm': readFileSync(join(WEB, 'assets/film.webm')),
  };
  // Every build gets a folder of its own, so browsers can keep the files for good.
  const hash = createHash('sha256'); for (const name in files) hash.update(name).update(files[name]);
  const folder = `game/${hash.digest('hex').slice(0, 12)}`;
  mkdirSync(join(SITE, folder), { recursive: true });
  const listed = {};
  for (const name in files) {
    if (/\.(worklet\.js|webm)$/.test(name)) { writeFileSync(join(SITE, folder, name), files[name]); continue; }
    // The page unpacks these itself: the size it has to load is then always known.
    const packed = gzipSync(files[name], { level: 9 });
    writeFileSync(join(SITE, folder, `${name}.gz`), packed);
    listed[name] = packed.length;
  }
  const config = { folder, plugin, files: listed };
  writeFileSync(join(SITE, 'index.html'), readFileSync(join(WEB, 'page/index.html'), 'utf8').replace('/*CONFIG*/null', JSON.stringify(config)));
  for (const name of readdirSync(join(WEB, 'page'))) if (name !== 'index.html') cpSync(join(WEB, 'page', name), join(SITE, name));
  cpSync(join(WEB, 'assets/icon.png'), join(SITE, 'icon.png'));

  let total = 0;
  for (const path of readdirSync(SITE, { recursive: true }).map(String)) {
    const file = join(SITE, path); if (statSync(file).isDirectory()) continue;
    if (size(file) > FILE_LIMIT) fail(`${path} is larger than 25 MiB, the most Cloudflare takes.`);
    total += size(file); console.log(`  ${mb(size(file)).padStart(8)}  ${path.replaceAll('\\', '/')}`);
  }
  console.log(`  ${mb(total).padStart(8)}  in all, in ${SITE}`);
}

const { godot, template } = await getEngine();
copyProject(template);
exportProject(godot);
writeSite(lightenPack());
