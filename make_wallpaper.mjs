// Turns the upstream Clearwater single-file demo into a wallpaper-friendly build.
// Source: repo/index.html (github.com/Aureliengmz/clearwater, MIT)
// Output: wallpaper/clearwater.html
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const src = readFileSync('repo/index.html', 'utf8');
const crlf = (src.match(/\r\n/g) || []).length;
let html = src.replace(/\r\n/g, '\n'); // normalise so anchors are stable
const applied = [];

function patch(name, from, to) {
  const n = html.split(from).length - 1;
  if (n !== 1) throw new Error(`anchor "${name}" matched ${n} times (expected 1)`);
  html = html.replace(from, to);
  applied.push(name);
}

// 1) flags -------------------------------------------------------------------
patch('flags',
  `const DEBUG = Q.has('debug');`,
  `const DEBUG = Q.has('debug');
const WALL = !Q.has('interactive');                            // wallpaper mode: no pointer input, ambient ripples
const FPS_CAP = Q.has('fps') ? parseFloat(Q.get('fps')) : 60;  // wallpaper default: 60, pass fps=0 to uncap
const FIXED_Q = Q.has('q') ? parseFloat(Q.get('q')) : null;    // fixed render scale, disables adaptive quality`);

// 2) no draggable cursor -----------------------------------------------------
patch('cursor',
  `display:block; cursor:grab; }`,
  `display:block; cursor:default; }`);

// 3) pointer input is optional ----------------------------------------------
patch('pointerdown',
  `canvas.addEventListener('pointerdown', e => { `,
  `canvas.addEventListener('pointerdown', e => { if (WALL) return; `);

// 4) chrome: no hint bubble, optional credit badge ---------------------------
patch('hint',
  `if (FIXED_T!==null) $hint.style.display='none';`,
  `if (FIXED_T!==null || WALL) $hint.style.display='none';
if (Q.has('nocredit')) document.getElementById('credit').style.display='none';`);

// 5) fixed quality wins over the DPR heuristic -------------------------------
patch('quality',
  `let quality = FIXED_T!==null ? 1.0 : (DPR > 1.5 ? 0.72 : 0.95);`,
  `let quality = FIXED_Q!==null ? FIXED_Q : ((FIXED_T!==null || WALL) ? 1.0 : (DPR > 1.5 ? 0.72 : 0.95));`);

// 6) frame pacing + always-on ambient ripples --------------------------------
patch('loop-state',
  `let t0 = performance.now(), last = t0, acc = 0, frames = 0, ftAvg = 16, tSim = 0;`,
  `let t0 = performance.now(), last = t0, acc = 0, frames = 0, ftAvg = 16, tSim = 0;
let lastDraw = 0, nextDrop = 1.5;`);

patch('fps-cap',
  `function frame(now){
  const dt = Math.min(0.05, (now-last)/1000); last = now;`,
  `function frame(now){
  if (FPS_CAP && now - lastDraw < 1000/FPS_CAP - 1){ requestAnimationFrame(frame); return; }
  lastDraw = now;
  const dt = Math.min(0.05, (now-last)/1000); last = now;`);

patch('ambient-drops',
  `  if (lastTap){ tapToDrop(lastTap[0], lastTap[1], B); lastTap = null; }`,
  `  if (lastTap){ tapToDrop(lastTap[0], lastTap[1], B); lastTap = null; }
  if (WALL && t >= nextDrop){
    // a fingertip in the water every couple of seconds keeps the surface alive
    nextDrop = t + 1.1 + Math.random()*2.4;
    drops.push([0.5 + (Math.random()-0.5)*0.62, 0.5 + (Math.random()-0.5)*0.62,
                0.014 + 0.012*Math.random(), 0.045 + 0.055*Math.random()]);
    ripActive = 0;
  }`);

patch('adaptive-guard',
  `    if (frames > 90){`,
  `    if (frames > 90 && FIXED_Q===null){`);

mkdirSync('wallpaper', { recursive: true });
writeFileSync('wallpaper/clearwater.html', html, 'utf8');

// extract the main script for a syntax check
const s = html.indexOf('<script>') + '<script>'.length;
const e = html.indexOf('</script>', s);
writeFileSync('wallpaper/_check.js', html.slice(s, e), 'utf8');

console.log('applied:', applied.join(', '));
console.log('crlf lines in source:', crlf);
console.log('bytes:', src.length, '->', html.length);
