// Scene variant: quiet Cyprus afternoon — low sun in frame, pebble beach in the near
// field with a wash of surf. Reads the wallpaper build, writes wallpaper/cyprus.html.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

let html = readFileSync('wallpaper/clearwater.html', 'utf8').replace(/\r\n/g, '\n');
const applied = [];

function patch(name, from, to) {
  const n = html.split(from).length - 1;
  if (n !== 1) throw new Error(`anchor "${name}" matched ${n} times (expected 1)`);
  html = html.replace(from, to);
  applied.push(name);
}

// 1) low afternoon sun + camera looking out to sea -----------------------------
patch('sun', `const SUN_EL = 31*Math.PI/180, SUN_AZ = 6*Math.PI/180;`,
  `const SUN_EL = 12*Math.PI/180, SUN_AZ = 17*Math.PI/180;`);

patch('camera',
  `const cam = { yaw: Q.has('yaw')? parseFloat(Q.get('yaw')) : 0, pitch: Q.has('pitch')? parseFloat(Q.get('pitch')) : -0.72, vy:0, vp:0, h:1.55 };`,
  `const cam = { yaw: Q.has('yaw')? parseFloat(Q.get('yaw')) : 0.02, pitch: Q.has('pitch')? parseFloat(Q.get('pitch')) : -0.21, vy:0, vp:0, h:1.05 };`);

// 2) bottom: beach face rising behind the camera, shelving down offshore --------
patch('terrain',
  `float floorDepth(vec2 xz){
  // shelving bottom: shallow near the shore behind the viewer, deeper toward open water
  float shelf = 0.95 + 0.17*clamp(-xz.y + 1.5, 0.0, 14.0);
  return shelf + 0.30*(vnoise(xz*0.22)-0.5) + 0.10*(vnoise(xz*0.9+7.0)-0.5);
}`,
  `// height of the ground above the water surface, metres: >0 dry pebble beach, <0 sea bottom
const float BEACH_SLOPE = 0.090;
float groundAbove(vec2 xz){
  float d = -xz.y;                                   // metres ahead of the camera
  float wob = 2.8*(vnoise(xz*vec2(0.10,0.07)+3.7)-0.5) + 1.0*(vnoise(xz*0.29+9.0)-0.5);
  float w = d + wob;
  float h = 0.20 - BEACH_SLOPE*max(w, -6.0) - 0.0016*max(w, 0.0)*max(w, 0.0);
  h += 0.012*(vnoise(xz*0.70)-0.5) + 0.005*(vnoise(xz*2.60+1.0)-0.5);
  return h;
}
float floorDepth(vec2 xz){ return -groundAbove(xz); }`);

// 3) beach shading -------------------------------------------------------------
patch('beach-shader',
  `void main(){
  vec2 ndc = vUv*2.0-1.0;`,
  `// dry pebble pavement, wet band, thin film and a quiet lace of foam
vec3 beachShade(vec3 G, vec3 rd, float dist){
  float hgt, hgt2;
  vec3 pf = pebbles(G.xz, 1.0, hgt);
  vec3 pc = pebbles(G.xz.yx*vec2(-1.0,1.0) + 5.3, 1.7, hgt2);
  float coarse = smoothstep(0.45, 0.62, fbm2(G.xz*0.21 + 40.0));
  vec3 alb = mix(pf, pc, coarse);
  float bump = mix(hgt, hgt2, coarse);
  alb = mix(vec3(dot(alb, vec3(0.3,0.55,0.15))), alb, 0.75) * vec3(1.08, 1.0, 0.88);
  float big = vnoise(G.xz*0.45)*0.65 + vnoise(G.xz*1.3+3.1)*0.35;
  alb *= mix(0.74, 1.14, big);                       // sun-bleached stones, damp hollows
  float ao = mix(0.55, 1.0, smoothstep(0.08, 0.45, bump));

  // pebble relief from the texture luminance, footprint-aware
  vec3 dpx = dFdx(G), dpy = dFdy(G);
  float bs = 0.013 * (1.0 - 0.75*min(1.0, dist/7.0));
  vec3 n = normalize(cross(dpx + vec3(0.0, dFdx(bump)*bs, 0.0),
                           dpy + vec3(0.0, dFdy(bump)*bs, 0.0)));
  if (n.y < 0.0) n = -n;

  float Ts = 1.0 - fresnel(uSun.y, IOR);
  float nl = max((dot(n, uSun) + 0.30)/1.30, 0.0);
  vec3 col = alb/PI * (SUN*Ts*nl*ao + vec3(0.62,0.70,0.78)*PI*0.22*ao);

  // wet band + the thin sheet that runs up the stones
  float dw = max(groundAbove(G.xz), 0.0)/BEACH_SLOPE;      // metres from the waterline
  float lap = 0.5 + 0.5*sin(uTime*0.30 + fbm2(G.xz*0.6)*6.5);
  float wet = smoothstep(2.6, 0.10, dw);
  float film = smoothstep(0.18 + 0.80*lap, 0.0, dw);
  col *= mix(1.0, 0.60, wet*0.85);
  vec3 hv = normalize(-rd + uSun);
  float sh = pow(max(dot(n, hv), 0.0), 80.0);
  col += (SUN*Ts*sh*0.35 + vec3(0.06,0.07,0.08)) * film;

  float fn = fbm2(G.xz*6.0 + vec2(uTime*0.07, uTime*0.03));
  float band = exp(-pow((dw - (0.08 + 0.42*lap))/max(0.14, 0.09 + 0.09*fn), 2.0));
  float foam = band * smoothstep(0.32, 0.78, fn) * (0.55 + 0.45*film);
  col = mix(col, vec3(0.90,0.93,0.93)*(0.62 + 0.30*nl), foam*0.55);

  // aerial perspective over the wet stones
  return mix(col, vec3(0.62,0.72,0.80), 1.0 - exp(-dist*0.004));
}

void main(){
  vec2 ndc = vUv*2.0-1.0;`);

// 4) pick the beach where the water ray lands on dry ground --------------------
patch('beach-branch',
  `  vec3 P = uCam + wd*t;
  A = texBS(uSurf, P.xz/uL);`,
  `  vec3 P = uCam + wd*t;

  // ---- dry pebble shore in the near field ----
  if (wd.y < -0.01 && groundAbove(P.xz) > P.y + 0.004){
    float s = t*0.55;
    for (int i=0;i<5;i++){ vec3 Gs = uCam + wd*s; s = (groundAbove(Gs.xz) - uCam.y)/wd.y; }
    if (s > 0.05 && s < t){
      o = vec4(beachShade(uCam + wd*s, wd, s), 1.0);
      return;
    }
  }

  A = texBS(uSurf, P.xz/uL);`);

// 5) surf on the water side: thin foam where it runs out ----------------------
patch('shore-foam',
  `  vec3 col = F*refl + (1.0-F)*under + spec;`,
  `  // the surf is barely there: a thin lace where the sheet runs out over the stones
  float shallow = smoothstep(0.075, 0.0, depthHere);
  if (shallow > 0.0){
    float sn = fbm2(FP.xz*9.0 + vec2(uTime*0.05, uTime*0.02));
    float lace = shallow * smoothstep(0.55, 0.85, sn) * 0.30;
    under = mix(under, vec3(0.78,0.84,0.84), lace);
  }
  vec3 col = F*refl + (1.0-F)*under + spec;`);

// 6) clearer air, deeper sky, sun slightly right of centre ---------------------
patch('sky',
  `  vec3 zen = vec3(0.11, 0.27, 0.62), hor = vec3(0.66, 0.78, 0.90);
  vec3 c = mix(hor, zen, pow(clamp(e,0.,1.), 0.42));
  c += vec3(1.0, 0.86, 0.66) * (0.22*pow(max(mu,0.),6.) + 0.30*pow(max(mu,0.),64.) + 1.6*pow(max(mu,0.),2400.));`,
  `  vec3 zen = vec3(0.10, 0.26, 0.62), hor = vec3(0.70, 0.80, 0.88);
  vec3 c = mix(hor, zen, pow(clamp(e,0.,1.), 0.38));
  c += vec3(1.0, 0.84, 0.62) * (0.14*pow(max(mu,0.),6.) + 0.16*pow(max(mu,0.),90.) + 1.3*pow(max(mu,0.),2400.));`);

patch('haze',
  `  float haze = 1.0 - exp(-dist*0.004);
  float muh = max(dot(normalize(vec3(wd.x,0.0,wd.z)), uSun), 0.0);
  vec3 hazeC = vec3(0.60, 0.71, 0.82) + vec3(1.0,0.86,0.66)*(0.22*pow(muh,6.0)+0.3*pow(muh,64.0));
  col = mix(col, hazeC*0.95, haze*0.8);`,
  `  float haze = 1.0 - exp(-dist*0.0017);
  float muh = max(dot(normalize(vec3(wd.x,0.0,wd.z)), uSun), 0.0);
  vec3 hazeC = vec3(0.55, 0.68, 0.80) + vec3(1.0,0.84,0.62)*(0.20*pow(muh,8.0)+0.26*pow(muh,90.0));
  col = mix(col, hazeC*0.95, haze*0.55);`);

patch('spec-clamp',
  `  vec3 spec = SUN * min(D*Vis*Fh*nl, 12000.0);`,
  `  vec3 spec = SUN * min(D*Vis*Fh*nl, 700.0);`);

// 6b) calm the sky: the reflection must not outshine the sky it mirrors
patch('reflection',
  `  vec3 refl = sky(rr) * 1.25;`,
  `  vec3 refl = sky(rr) * 1.0;`);

patch('sun-disk',
  `  skyc += SUN*18.0*smoothstep(0.99996, 0.999985, mu);`,
  `  skyc += SUN*7.0*smoothstep(0.99996, 0.999985, mu);`);

patch('post-glare',
  `  if (uNoPost < 0.5) c += texture(uStreak, uv).rgb * 0.9;`,
  `  if (uNoPost < 0.5) c += texture(uStreak, uv).rgb * 0.42;`);

patch('post-bloom',
  `  if (uNoPost < 0.5) c += texture(uB1, uv).rgb * 0.035 + bicubic(uB2, uv) * 0.035;`,
  `  if (uNoPost < 0.5) c += texture(uB1, uv).rgb * 0.020 + bicubic(uB2, uv) * 0.020;`);

// 7) sunlit limestone: brighten the dry stones, warm bounce -------------------
patch('land-light',
  `  vec3 col = alb/PI * (SUN*Ts*nl*ao + vec3(0.62,0.70,0.78)*PI*0.22*ao);`,
  `  vec3 col = alb/PI * (SUN*2.1*Ts*nl*ao + vec3(0.62,0.70,0.78)*PI*0.46*ao) + alb*vec3(0.09,0.08,0.06)*ao;`);

patch('land-albedo',
  `  alb *= mix(0.74, 1.14, big);                       // sun-bleached stones, damp hollows`,
  `  alb *= mix(1.02, 1.42, big);                       // sun-bleached stones, damp hollows`);

patch('land-aerial',
  `  return mix(col, vec3(0.62,0.72,0.80), 1.0 - exp(-dist*0.004));`,
  `  return mix(col, vec3(0.68,0.77,0.84), 1.0 - exp(-dist*0.0022));`);

patch('land-wet',
  `  float wet = smoothstep(2.6, 0.10, dw);
  float film = smoothstep(0.18 + 0.80*lap, 0.0, dw);
  col *= mix(1.0, 0.60, wet*0.85);`,
  `  float wet = smoothstep(1.15, 0.06, dw);
  float film = smoothstep(0.18 + 0.80*lap, 0.0, dw);
  col *= mix(1.0, 0.55, wet*0.95);`);

patch('land-foam',
  `  float band = exp(-pow((dw - (0.08 + 0.42*lap))/max(0.14, 0.09 + 0.09*fn), 2.0));
  float foam = band * smoothstep(0.32, 0.78, fn) * (0.55 + 0.45*film);
  col = mix(col, vec3(0.90,0.93,0.93)*(0.62 + 0.30*nl), foam*0.55);`,
  `  float band = exp(-pow((dw - (0.02 + 0.20*lap))/max(0.055, 0.035 + 0.035*fn), 2.0));
  float foam = band * smoothstep(0.42, 0.80, fn) * (0.60 + 0.40*film);
  col = mix(col, vec3(0.93,0.96,0.96)*(0.72 + 0.34*nl), foam*0.75);`);

patch('land-sheen',
  `  col += (SUN*Ts*sh*0.35 + vec3(0.06,0.07,0.08)) * film;`,
  `  col += (SUN*Ts*sh*0.12 + vec3(0.05,0.06,0.07)) * film;`);

// 8) light the water column for a low sun -------------------------------------
//    a 12° sun barely reaches the bed, so the floor irradiance is lifted and the
//    in-scattering (the turquoise body colour) is pushed a little
patch('bed-albedo',
  `alb = mix(vec3(0.30,0.29,0.27), pow(alb, vec3(1.2)), 0.72) * 0.6;`,
  `alb = mix(vec3(0.34,0.32,0.29), pow(alb, vec3(1.15)), 0.86) * 0.92;`);

patch('sun-floor',
  `  vec3 Esun = SUN * Ts * exp(-SIG_T*depthHere/(-sunT.y)) * caus * (-sunT.y) * mix(0.75, 1.0, ao);`,
  `  vec3 Esun = SUN * 3.4 * Ts * exp(-SIG_T*depthHere/(-sunT.y)) * caus * (-sunT.y) * mix(0.75, 1.0, ao);`);

patch('sky-floor',
  `  vec3 Esky = skyIrr * exp(-(SIG_A + 0.4*SIG_S)*depthHere*1.25) * ao;`,
  `  vec3 Esky = skyIrr * 1.3 * exp(-(SIG_A + 0.4*SIG_S)*depthHere*1.25) * ao;`);

patch('scatter',
  `  vec3 Lin = SIG_S/SIG_T * Lmid * (1.0 - Tv) * 3.2;`,
  `  vec3 Lin = SIG_S/SIG_T * Lmid * (1.0 - Tv) * 4.2;`);

patch('exposure',
  `pFinal.u.uExp, 0.63);`,
  `pFinal.u.uExp, 0.80);`);

patch('headland',
  `  land *= mix(1.0, 0.45, back);`,
  `  land *= mix(1.0, 0.55, back);`);

// 9) real pebble photo instead of the procedural texture ----------------------
//    the embedded map is 2048², so the texture object has to match
patch('pebble-tex-size',
  `const pebTex = tex(1024, 1024, gl.SRGB8_ALPHA8,`,
  `const pebTex = tex(2048, 2048, gl.SRGB8_ALPHA8,`);

patch('pebble-tile',
  `  vec2 uv = x / (vec2(0.78, 0.78)*sc);`,
  `  vec2 uv = x / (vec2(TILE, TILE)*sc);`);

// 10) pebble relief: normal map + a shoreline that breaks up between stones ----
patch('shader-uniforms',
  `uniform sampler2D uSurf, uCaus, uPeb, uRip;`,
  `uniform sampler2D uSurf, uCaus, uPeb, uRip, uPebN;`);

patch('tile-const',
  `const float BEACH_SLOPE = 0.090;`,
  `const float BEACH_SLOPE = 0.090;
const float TILE = 0.72;                       // metres covered by one albedo tile`);

patch('pebble-nrm-fn',
  `float floorDepth(vec2 xz){ return -groundAbove(xz); }`,
  `float floorDepth(vec2 xz){ return -groundAbove(xz); }

// tangent-space normal of the pebble pavement, matched to the same offset the
// albedo blend picked so the relief lines up with the visible stones
vec3 pebbleNrm(vec2 x, float sc){
  vec2 uv = x / (vec2(TILE, TILE)*sc);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  float k = vnoise(x*0.85);
  float l = k*8.0; float ia = floor(l), f = fract(l);
  vec2 oa = sin(vec2(3.0,7.0)*ia), ob = sin(vec2(3.0,7.0)*(ia+1.0));
  vec3 a = textureGrad(uPeb, uv+oa, dx, dy).rgb, b = textureGrad(uPeb, uv+ob, dx, dy).rgb;
  float s = dot(a-b, vec3(1));
  float m = smoothstep(0.2, 0.8, f - 0.1*s);
  vec3 na = textureGrad(uPebN, uv+oa, dx, dy).rgb, nb = textureGrad(uPebN, uv+ob, dx, dy).rgb;
  return mix(na, nb, m)*2.0 - 1.0;
}

// shoreline height: the beach face plus 5 cm of stone-scale raggedness, so the
// water retreats around individual pebbles instead of along a clean curve
float shoreHeight(vec2 xz){
  vec3 c = textureLod(uPeb, xz/vec2(TILE, TILE) + 0.31, 2.0).rgb;
  float l = dot(c, vec3(0.3,0.55,0.15));
  return groundAbove(xz) + 0.035*(l - 0.5);
}`);

patch('beach-normal',
  `  // pebble relief from the texture luminance, footprint-aware
  vec3 dpx = dFdx(G), dpy = dFdy(G);
  float bs = 0.013 * (1.0 - 0.75*min(1.0, dist/7.0));
  vec3 n = normalize(cross(dpx + vec3(0.0, dFdx(bump)*bs, 0.0),
                           dpy + vec3(0.0, dFdy(bump)*bs, 0.0)));
  if (n.y < 0.0) n = -n;`,
  `  // pebble relief from the scanned normal map (tangent: x -> world x, y -> world z)
  vec3 tn = pebbleNrm(G.xz, 1.0);
  float far = min(1.0, dist/9.0);
  vec3 n = normalize(mix(vec3(0.0, 1.0, 0.0), vec3(tn.x*(1.0 - 0.5*far), max(tn.z, 0.3), tn.y*(1.0 - 0.5*far)), 0.55));
  if (n.y < 0.0) n = -n;`);

patch('ragged-shore',
  `  if (wd.y < -0.01 && groundAbove(P.xz) > P.y + 0.004){
    float s = t*0.55;
    for (int i=0;i<5;i++){ vec3 Gs = uCam + wd*s; s = (groundAbove(Gs.xz) - uCam.y)/wd.y; }`,
  `  if (wd.y < -0.01 && shoreHeight(P.xz) > P.y + 0.004){
    float s = t*0.55;
    for (int i=0;i<5;i++){ vec3 Gs = uCam + wd*s; s = (shoreHeight(Gs.xz) - uCam.y)/wd.y; }`);

// 11) softer, less blinding sun ---------------------------------------------

patch('spec-soft',
  `  vec3 spec = SUN * min(D*Vis*Fh*nl, 700.0);`,
  `  vec3 spec = SUN * min(D*Vis*Fh*nl, 90.0) * 0.55;`);

patch('glare-soft',
  `  if (uNoPost < 0.5) c += texture(uStreak, uv).rgb * 0.42;`,
  `  if (uNoPost < 0.5) c += texture(uStreak, uv).rgb * 0.17;`);

patch('exposure-soft',
  `pFinal.u.uExp, 0.80);`,
  `pFinal.u.uExp, 0.76);`);

// 12) upload the normal map: texture object, loader, uniform -------------------
patch('ntex-object',
  `let pebReady = false;`,
  `let pebReady = false;
const pebNTex = tex(1024, 1024, gl.RGBA8, { wrap:gl.REPEAT, mip:true, aniso:16 });
let pebNReady = false;`);

patch('ntex-loader',
  `  img.onerror = () => fail('Could not decode the pebble texture.');`,
  `  img.onerror = () => fail('Could not decode the pebble texture.');
  const nimg = new Image(); nimg.onload = () => { gl.bindTexture(gl.TEXTURE_2D, pebNTex); gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,nimg); gl.generateMipmap(gl.TEXTURE_2D); pebNReady = true; };
  nimg.onerror = () => fail('Could not decode the pebble normal map.');
  addEventListener('DOMContentLoaded', () => { nimg.src = 'data:image/jpeg;base64,' + document.getElementById('pebbles-normal').textContent.trim(); });`);

patch('ntex-gate',
  `  if (!pebReady){ requestAnimationFrame(frame); return; }`,
  `  if (!pebReady || !pebNReady){ requestAnimationFrame(frame); return; }`);

patch('ntex-bind',
  `  bindT(0,surfRT.t); bindT(1,causRT.t); bindT(2,pebTex); bindT(3,ripN.t);`,
  `  bindT(0,surfRT.t); bindT(1,causRT.t); bindT(2,pebTex); bindT(3,ripN.t); bindT(4,pebNTex);`);

patch('ntex-uniform',
  `  gl.uniform1i(u.uSurf,0); gl.uniform1i(u.uCaus,1); gl.uniform1i(u.uPeb,2); gl.uniform1i(u.uRip,3);`,
  `  gl.uniform1i(u.uSurf,0); gl.uniform1i(u.uCaus,1); gl.uniform1i(u.uPeb,2); gl.uniform1i(u.uRip,3); gl.uniform1i(u.uPebN,4);`);

writeFileSync('wallpaper/cyprus.html', html, 'utf8');
if (existsSync('tex/pebbles.jpg')) {
  let out = readFileSync('wallpaper/cyprus.html', 'utf8');
  const b64 = readFileSync('tex/pebbles.jpg').toString('base64');
  const open = out.indexOf('<script id="pebbles-texture" type="text/plain">');
  if (open < 0) throw new Error('pebbles-texture block not found');
  const body = out.indexOf('>', open) + 1;
  const close = out.indexOf('</script>', body);
  out = out.slice(0, body) + '\n' + b64 + '\n' + out.slice(close);
  applied.push('pebble-photo');

  if (existsSync('tex/pebbles_nor.jpg')) {
    const nb64 = readFileSync('tex/pebbles_nor.jpg').toString('base64');
    const end = out.indexOf('</script>', out.indexOf('>', open) + 1) + '</script>'.length;
    out = out.slice(0, end) + '\n<script id="pebbles-normal" type="text/plain">\n' + nb64 + '\n</script>' + out.slice(end);
    applied.push('pebble-normal');
  }
  writeFileSync('wallpaper/cyprus.html', out, 'utf8');
  html = out;
}

const s = html.indexOf('<script>') + '<script>'.length;
writeFileSync('wallpaper/_check2.js', html.slice(s, html.indexOf('</script>', s)), 'utf8');
console.log('applied:', applied.join(', '));
console.log('bytes:', html.length);
