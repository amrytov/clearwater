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

// 1) flags + live settings ---------------------------------------------------
patch('flags',
  `const DEBUG = Q.has('debug');`,
  `const DEBUG = Q.has('debug');
const WALL = !Q.has('interactive');                            // wallpaper mode: ambient ripples, no hint bubble
let FPS_CAP = Q.has('fps') ? parseFloat(Q.get('fps')) : 60;    // wallpaper default: 60, pass fps=0 to uncap
let FIXED_Q = Q.has('q') ? parseFloat(Q.get('q')) : null;      // fixed render scale, disables adaptive quality

// live settings: URL params give the initial values, Lively properties override them at runtime
const clamp01 = v => Math.min(1, Math.max(0, isFinite(v) ? v : 0));
const S = {
  clouds:  Q.has('clouds')  ? clamp01(parseFloat(Q.get('clouds')))  : 0.42,   // 0..1 cloud cover
  haze:    Q.has('haze')    ? clamp01(parseFloat(Q.get('haze')))    : 0.30,   // 0..1 distance haze
  waves:   Q.has('waves')   ? Math.min(1.8, Math.max(0.15, parseFloat(Q.get('waves')))) : 1.0,
  pan:     Q.get('pan') !== '0',                                              // drag with the mouse to look around
  ripples: Q.get('ripples') !== '0',                                          // ambient ripples in wallpaper mode
  credit:  !Q.has('nocredit')
};`);

// 2) no cursor grab by default (the wallpaper sits behind the desktop icons) ---
patch('cursor',
  `display:block; cursor:grab; }`,
  `display:block; cursor:default; }`);

// 3) pointer input: dragging looks around; disabled only with ?pan=0 ----------
patch('pointerdown',
  `canvas.addEventListener('pointerdown', e => { `,
  `canvas.addEventListener('pointerdown', e => { if (!S.pan) return; `);

// 4) chrome: no hint bubble, credit badge follows the settings ---------------
patch('hint',
  `if (FIXED_T!==null) $hint.style.display='none';`,
  `if (FIXED_T!==null || WALL) $hint.style.display='none';
if (!S.credit) document.getElementById('credit').style.display='none';`);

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
  if (WALL && S.ripples && t >= nextDrop){
    // a fingertip in the water every couple of seconds keeps the surface alive
    nextDrop = t + 1.1 + Math.random()*2.4;
    drops.push([0.5 + (Math.random()-0.5)*0.62, 0.5 + (Math.random()-0.5)*0.62,
                0.014 + 0.012*Math.random(), 0.045 + 0.055*Math.random()]);
    ripActive = 0;
  }`);

patch('adaptive-guard',
  `    if (frames > 90){`,
  `    if (frames > 90 && FIXED_Q===null){`);

// 7) shader uniforms for the live settings -----------------------------------
patch('main-uniforms',
  `uniform float uTanF, uAspect, uL, uDepth, uTime, uRipSize;`,
  `uniform float uTanF, uAspect, uL, uDepth, uTime, uRipSize;
uniform float uCloud, uHaze;                  // live settings: cloud cover, distance haze`);

// 8) open sea: no distant headland, fair-weather clouds instead --------------
patch('sky-land',
  `float ridge(float a){ // periodic headland silhouette, elevation in radians (~1.5-4 deg)
  return 0.040 + 0.016*sin(a*2.0+0.7) + 0.011*sin(a*5.0+2.1) + 0.006*sin(a*11.0+0.3) + 0.003*sin(a*23.0+1.7);
}
float fbm2(vec2 p){`,
  `float fbm2(vec2 p){`);

patch('sky',
  `  // distant headland: pine canopy over pale limestone, softened by ~2 km of air
  float a = atan(d.z, d.x);
  float r = ridge(a) + 0.0045*(vnoise(vec2(a*260.0, 0.0))-0.5) + 0.002*(vnoise(vec2(a*900.0, 3.0))-0.5);
  float back = smoothstep(-0.3, 0.95, dot(normalize(vec2(d.x,d.z)+1e-5), normalize(vec2(uSun.x,uSun.z))));
  float u = clamp(e / max(r, 1e-3), 0.0, 1.0);
  vec2 q = vec2(a*420.0, e*420.0);
  float tex = fbm2(q);
  vec3 pine = vec3(0.045, 0.070, 0.042) * (0.6 + 0.8*tex);
  vec3 rock = vec3(0.30, 0.28, 0.23) * (0.55 + 0.7*fbm2(q*1.7+5.0));
  float cliff = smoothstep(0.42, 0.18, u + 0.25*(tex-0.5)) * smoothstep(0.35, 0.75, vnoise(vec2(a*18.0, 1.0)));
  vec3 land = mix(pine, rock, cliff);
  land *= mix(1.0, 0.45, back);                         // backlit toward the sun
  land = mix(land, hor*0.92, 0.38 + 0.25*back);          // aerial perspective
  float w = fwidth(e)*1.2 + 2e-4;
  c = mix(c, land, smoothstep(r+w, r-w, e) * step(-0.3, e));
  return c;
}`,
  `  // fair-weather clouds: soft cumulus on one high plane, drifting slowly
  if (uCloud > 0.001 && e > 0.03){
    vec2 p = d.xz/(e + 0.13);                         // smooth plane projection: no fold at the horizon
    p = p*0.95 + vec2(uTime*0.0021, uTime*0.0009);
    float field = fbm2(p*0.55 + 3.7);                 // where the cloud streets sit
    float shape = fbm2(p*1.85 + 11.0);
    float n = field*0.62 + shape*0.38 + 0.12*(vnoise(p*5.5) - 0.5);
    float cover = 0.66 - 0.30*clamp(uCloud, 0.0, 1.0);
    float cl = smoothstep(cover, cover + 0.11, n) * (0.60 + 0.40*uCloud);
    cl *= smoothstep(0.05, 0.17, e);                  // keep the horizon band clean
    if (cl > 0.0){
      float side = pow(max(mu, 0.0), 3.0);
      vec3 cc = mix(vec3(0.52, 0.61, 0.76), vec3(0.97, 0.97, 0.96), 0.40 + 0.60*side);
      cc += vec3(0.26, 0.18, 0.08)*side*cl;           // sunlit edges
      c = mix(c, cc, cl*0.9);
    }
  }
  return c;
}`);

// 9) clearer air: distance haze scales with the setting ---------------------
patch('haze',
  `  float haze = 1.0 - exp(-dist*0.004);`,
  `  float haze = 1.0 - exp(-dist*0.004*uHaze);`);
patch('haze-mix',
  `  col = mix(col, hazeC*0.95, haze*0.8);`,
  `  col = mix(col, hazeC*0.95, haze*0.65);`);

// 10) adjustable sun height --------------------------------------------------
patch('sun-let',
  `const SUNV = [Math.sin(SUN_AZ)*Math.cos(SUN_EL), Math.sin(SUN_EL), -Math.cos(SUN_AZ)*Math.cos(SUN_EL)];`,
  `let SUNV = [Math.sin(SUN_AZ)*Math.cos(SUN_EL), Math.sin(SUN_EL), -Math.cos(SUN_AZ)*Math.cos(SUN_EL)];`);

// 11) adjustable wave height (scales the whole FFT spectrum) -----------------
patch('wave-uniform',
  `uniform sampler2D uH0; uniform float uT, uL;`,
  `uniform sampler2D uH0; uniform float uT, uL, uWave;`);
patch('wave-out',
  `  o = vec4(C1, C2);`,
  `  o = vec4(C1, C2) * uWave;`);
patch('wave-set',
  `gl.uniform1f(pSpec.u.uT,t); gl.uniform1f(pSpec.u.uL,L);`,
  `gl.uniform1f(pSpec.u.uT,t); gl.uniform1f(pSpec.u.uL,L); gl.uniform1f(pSpec.u.uWave, S.waves);`);

// 12) Lively / URL settings -------------------------------------------------
patch('settings',
  `/* ---------------- Loop ---------------- */`,
  `/* ---------------- Live settings ---------------- */
// Lively calls livelyPropertyListener(name, val) once on load and then on every
// change in "Customise"; the URL params cover the same knobs for plain browser use.
function setSun(deg){
  const el = Math.min(89, Math.max(0.5, +deg || 12))*Math.PI/180, az = SUN_AZ;
  SUNV[0] = Math.sin(az)*Math.cos(el); SUNV[1] = Math.sin(el); SUNV[2] = -Math.cos(az)*Math.cos(el);
  S.sun = +deg;
}
function applySetting(name, val){
  switch (String(name).toLowerCase()){
    case 'clouds':  S.clouds = clamp01(val/100); break;
    case 'haze':    S.haze   = clamp01(val/100); break;
    case 'waves':   S.waves  = Math.min(1.8, Math.max(0.15, val/100)); break;
    case 'sun':     setSun(val); break;
    case 'quality': FIXED_Q = Math.min(1, Math.max(0.35, val/100)); quality = FIXED_Q; alloc(); break;
    case 'fps':     FPS_CAP = [30, 60, 90, 120, 0][val|0] !== undefined ? [30, 60, 90, 120, 0][val|0] : 60; break;
    case 'pan':     S.pan = !!val; break;
    case 'ripples': S.ripples = !!val; break;
    case 'credit':  S.credit = !!val; document.getElementById('credit').style.display = val ? '' : 'none'; break;
  }
}
window.livelyPropertyListener = applySetting;
S.sun = SUN_EL*180/Math.PI;
if (Q.has('sun')) setSun(parseFloat(Q.get('sun')));

/* ---------------- Loop ---------------- */`);

// 13) upload the live settings every frame ----------------------------------
patch('settings-uniforms',
  `  gl.uniform1f(u.uRipSize, RSIZE); gl.uniform2fv(u.uRipCenter, ripCenter); gl.uniform2fv(u.uCausShift, causShift);`,
  `  gl.uniform1f(u.uRipSize, RSIZE); gl.uniform2fv(u.uRipCenter, ripCenter); gl.uniform2fv(u.uCausShift, causShift);
  gl.uniform1f(u.uCloud, S.clouds); gl.uniform1f(u.uHaze, S.haze);`);

mkdirSync('wallpaper', { recursive: true });
writeFileSync('wallpaper/clearwater.html', html, 'utf8');

// extract the main script for a syntax check
const s = html.indexOf('<script>') + '<script>'.length;
const e = html.indexOf('</script>', s);
writeFileSync('wallpaper/_check.js', html.slice(s, e), 'utf8');

console.log('applied:', applied.join(', '));
console.log('crlf lines in source:', crlf);
console.log('bytes:', src.length, '->', html.length);
