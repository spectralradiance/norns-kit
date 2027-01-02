// What the graphics card works out for each point of a head: how light it is and what it's made of,
// in the same numbers as `Part`. What's painted on is the same as on the flat heads, in `heads.ts`.

export const VERTEX = `
attribute float part, deep, along;
attribute vec3 rest, same, root;
uniform float time, grown, sway;
varying float vPart, vDeep, vAlong;
varying vec3 vRest, vSame, vNormal, vAt;
void main() {
  vPart = part; vDeep = deep; vAlong = along; vRest = rest; vSame = same;
  vec3 p = position;
  if (along > 0.) {
    p = root + (p - root) * grown;
    float far = along * along * length(rest - root);
    p.x += sway * far * sin(time * .9 + root.x * 5. + root.z * 3. - along * 2.);
    p.z += sway * far * .6 * sin(time * .7 + root.y * 6. - along * 2.);
  }
  vec4 at = modelMatrix * vec4(p, 1.);
  vAt = at.xyz;
  vNormal = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * at;
}`

export const FRAGMENT = `
precision highp float;
varying float vPart, vDeep, vAlong;
varying vec3 vRest, vSame, vNormal, vAt;
uniform int kind;
uniform vec2 gaze;
uniform vec3 eye, one;
uniform float lips, away, eyes, open, teeth, wide, near, hard, dark, star, traces, seams, dead, stubble;

const float SKIN = 1., EYE = 2., DARK = 3., TEETH = 4., EDGE = 5., HAIR = 6., BONE = 7., FUR = 8., MARK = 9.;

float off(vec2 p, vec2 a, vec2 b) {
  vec2 d = b - a;
  return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0., 1.));
}
/** How light what's painted on makes it. */
float tone = 1.;
/** Lines that are alight on it, from 0 to 1. */
float alight = 0.;
float chance(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cloud(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(chance(i), chance(i + vec2(1., 0.)), f.x), mix(chance(i + vec2(0., 1.)), chance(i + 1.), f.x), f.y);
}
/** Plates, as in old bone: how far it is to where two meet, and which one it is. */
vec2 plates(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float first = 9., second = 9., which = 0.;
  for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
    vec2 at = vec2(float(x), float(y)), c = i + at;
    float d = length(at + .15 + .7 * vec2(chance(c), chance(c + 41.)) - f);
    if (d < first) { second = first; first = d; which = chance(c + 7.); }
    else if (d < second) second = d;
  }
  return vec2(second - first, which);
}
/** Two cords that wind about each other: how far off the nearer one is. */
float braid(float along, float aside, float wide) {
  float s = wide * sin(along);
  return min(abs(aside - s), abs(aside + s));
}
/** An eye: dark in the middle, and lines in its colour, which show from close by. */
float iris(vec2 p, float size, float middle) {
  float r = length(p);
  if (r < middle) return DARK;
  if (r > size) return TEETH;
  if (r > size * .9) return near > .25 ? DARK : EYE;
  float line = sin(atan(p.y, p.x) * 26. + sin(r * 160.) * .8);
  return near > .25 && line < -.55 && r > middle * 1.5 ? EDGE : EYE;
}

float person(float p, vec3 q, inout vec3 n) {
  vec3 o = vSame;
  float a = abs(q.x), b = abs(o.x);
  if (p == EYE) {
    float seen = iris(q.xy - vec2(sign(q.x) * eye.x, eye.y) - gaze * vec2(.04, .025), .084, .026);
    // Her living eye is clear, and nothing like the other.
    return dead > .5 && q.x < 0. && seen == EYE ? MARK : seen;
  }
  if (p != SKIN) return p == 10. ? EDGE : p;
  // Under hair it's hair too, where that grows.
  float round = atan(b, o.z + .1);
  float low = round < .5 ? .66 : round < .95 ? mix(.66, .42, (round - .5) / .45) : round < 1.35 ? mix(.42, .05, (round - .95) / .4) : round < 2.2 ? mix(.05, -.4, (round - 1.35) / .85) : -.45;
  if (o.y > low && dead < .5) { n = normalize(n * .6 + vec3(0., 0., -.2)); return HAIR; }
  // Where death has come to: no straight line, but something that grows over her.
  float ragged = .17 * (cloud(vec2(q.y * 5.5, 3.)) - .5) + .07 * (cloud(vec2(q.y * 17., 9.)) - .5);
  bool bone = dead > .5 && q.x > .015 + ragged && q.z > -.1;
  // The way in.
  if (b < .2 && o.y < -.3 && o.y > -.53 && o.z < .655 - b * .9) return DARK;
  if (bone) {
    vec2 e = vec2(a - eye.x, q.y - eye.y - .01);
    if (length(e / vec2(.19, .18)) < 1.) return length(e - gaze * vec2(.03, 0.)) < .046 * (.4 + .6 * eyes) ? EYE : DARK;
    if (q.y < -.03 && q.y > -.22 && q.x < .03 + (-.03 - q.y) * .4) return DARK;
    if (q.x < .36 && abs(q.y + .425) < .1) return abs(q.y + .425) < .013 || sin(q.x * 68.) < -.5 ? DARK : TEETH;
    // Carved round the socket, and cracked into plates.
    float r = length(e / vec2(1.05, 1.));
    vec2 plate = plates(q.xy * 5.2 + .5 * cloud(q.xy * 7.));
    float ring = smoothstep(.075, .05, abs(r - .285)), cord = smoothstep(.022, .008, braid(atan(e.y, e.x) * 4., r - .285, .042));
    tone = .78 + .4 * plate.y + .25 * (cloud(q.xy * 19.) - .5);
    tone *= mix(mix(.12, 1., smoothstep(.03, .13, plate.x)), mix(.22, 1.25, cord), ring);
    return BONE;
  }
  vec2 e = vec2(b - one.x, o.y - one.y);
  if (o.z > .45) {
    float t = o.y > -.425 ? .085 - .02 * smoothstep(.05, 0., b) : .085;
    float lips = length(vec2(o.x / .165, (o.y + .425) / (t * sqrt(max(.01, 1. - .35 * b / .165)))));
    // The line between them, for when they're shut.
    if (lips < 1. && open < .06 && abs(o.y + .425 - .012 * cos(b * 20.)) < .014) return DARK;
    if (lips < 1.) return EDGE;
  }
  if (dead > .5 && q.z > -.2) {
    // Marks beneath her living eye.
    vec2 under = vec2(a - eye.x, eye.y - q.y);
    if (length(under - vec2(0., .19)) < .021 || length(under - vec2(0., .255)) < .018 || length(under - vec2(0., .31)) < .015) return MARK;
    // Cords wind down beside her face, alight, and frost creeps out over her from the bone.
    float from = max(0., ragged - q.x);
    float wind = .53 - .5 * max(0., -.1 - q.y) * max(0., -.1 - q.y);
    float cord = q.y < .5 && q.y > -.72 ? smoothstep(.022, .006, braid(q.y * 15., a - wind, .036)) : 0.;
    vec2 w = q.xy * 5. + 1.6 * vec2(cloud(q.yx * 4. + 3.), cloud(q.xy * 4. + 11.));
    float vein = abs(cloud(w) - .5), fine = abs(cloud(w * 2.1 + 5.) - .5);
    float frost = smoothstep(.06, .01, vein) * exp(-from * 6.) + .6 * smoothstep(.05, .01, fine) * exp(-from * 13.);
    alight = max(cord * .8, frost);
    // Elsewhere her skin is smooth.
    tone = .92 + .16 * cloud(q.xy * 6.);
  }
  if (o.z > .3 && abs(e.y - .165 + e.x * .12 + e.x * e.x * 1.6) < .02 && abs(e.x) < .13) return stubble > .5 ? DARK : EDGE;
  if (o.z > .3 && a / .04 + abs(q.y - .4) / .085 < star) return MARK;
  vec2 z = vec2(a, q.y);
  if (q.z > .2 && traces > .05) {
    float d = min(min(off(z, vec2(.45, -.1), vec2(.37, -.2)), off(z, vec2(.37, -.2), vec2(.37, -.32))),
                  min(off(z, vec2(.1, .3), vec2(.1, .44)), off(z, vec2(.1, .44), vec2(.24, .56))));
    if (d < .0125 * traces || length(z - vec2(.37, -.32)) < .026 * traces || length(z - vec2(.1, .3)) < .026 * traces) return MARK;
  }
  if (q.z > -.1 && seams > .05) {
    if (length(vec2(a - .12, q.y + .98)) < .04 * seams) return MARK;
    float d = min(min(off(z, vec2(.56, 0.), vec2(.42, -.34)), off(z, vec2(.42, -.34), vec2(.2, -.62))),
                  min(off(z, vec2(.2, -.62), vec2(.2, -.9)), off(z, vec2(.07, -.1), vec2(.44, -.14))));
    if (d < .0125 * seams) return DARK;
  }
  if (stubble > .5 && o.z > .1) {
    if (o.y < -.3 - b * .1 + max(0., b - .3) * 1.6 && o.y > -.95 && sin(q.x * 97. + q.y * 31.) * sin(q.y * 83. - q.x * 41.) > .1) return FUR;
  }
  return SKIN;
}

float wolf(float p, vec3 q) {
  float a = abs(q.x);
  if (p == EYE) {
    vec2 e = vec2(a - eye.x, q.y - eye.y);
    vec2 lid = vec2(e.x * .9 + e.y * .42, e.y * .9 - e.x * .42);
    if (length(lid / vec2(.135, .012 + .068 * eyes)) > 1. || eyes < .3) return DARK;
    float r = length(e - vec2(gaze.x * sign(q.x) * .03, -.005));
    return r < .02 ? DARK : near > .25 && sin(atan(e.y, e.x) * 24.) < -.6 && r > .035 ? EDGE : EYE;
  }
  if (p == TEETH || p == FUR) return p;
  if (q.z > 1.02 && q.y > -.3) return DARK;
  // Round the eyes.
  if (q.z > .1 && length(vec2(a - eye.x, q.y - eye.y) / vec2(.19, .14)) < 1.) return DARK;
  // An old scar, over one brow and down.
  if (q.z > .1 && min(off(q.xy, vec2(-.4, .46), vec2(-.15, -.08)), off(q.xy, vec2(-.31, .44), vec2(-.1, .02))) < .016) return DARK;
  // In its mouth, and the line of its lips.
  if (q.z > .1 && q.y < -.2 && vDeep > .012) return DARK;
  if (q.z > .55) return q.y > .0 && a < .05 ? FUR : SKIN;
  float out_ = atan(q.y + .2, a + .05), far = length(vec2(a, q.y + .1));
  float lies = sin(out_ * 46. + sin(far * 8. + q.z * 5.) * 2.2) + .6 * sin(far * 13. + out_ * 7.);
  return lies > .35 ? FUR : lies < -1.35 ? EDGE : SKIN;
}

float serpent(float p, vec3 q, inout vec3 n) {
  float a = abs(q.x);
  if (p == EYE) {
    if (eyes < .3) return DARK;
    vec2 e = vec2(q.z - eye.z - gaze.x * .02, q.y - eye.y);
    if (length(e / vec2(.135, .1 * eyes + .01)) > 1.) return DARK;
    float slit = (.02 + .012 * (1. - open)) * sqrt(max(0., 1. - e.y * e.y / .0081));
    return abs(e.x - .04) < slit ? DARK : near > .25 && sin(atan(e.y, e.x - .04) * 30.) < -.6 ? EDGE : EYE;
  }
  if (p != SKIN) return p;
  // The inside of its mouth, above and below.
  if (q.z > -.05 && q.y < .0 && q.y > -.16 && abs(normalize(vNormal).y) > .6 && a < .3) return DARK;
  if (q.y < -.35 && a < .3 && q.z > -.35) return fract(q.y * 11.) < .22 ? DARK : SKIN;
  float close = 19. + 9. * clamp(q.z, 0., 1.);
  vec2 s = vec2((atan(q.x, q.z + .7) * .8 + q.y * .5) * close, (q.y * .9 - a * .25 + q.z * .35) * close);
  float u = abs(sin(s.x + s.y * .5)), v = abs(sin(s.x - s.y * .5)), scale = u * v;
  n = normalize(n + vec3(.0, .5, .2) * (scale - .35));
  return scale < .13 ? EDGE : scale < .42 ? FUR : SKIN;
}

float robot(float p, vec3 q) {
  float a = abs(q.x);
  if (p == DARK && q.y > 0. && q.z > .5) {
    vec2 e = abs(q.xy - vec2(sign(q.x) * .23 + gaze.x * .06, .24 + gaze.y * .04));
    if (e.x > .125 || e.y > .012 + .095 * eyes) return DARK;
    // A ring in each, from close by.
    if (near > .25) { float r = length(e); return r < .025 || abs(r - .07) < .009 ? DARK : EYE; }
    return EYE;
  }
  if (p == DARK && q.z > .45 && q.y < -.4) {
    float at = (q.x + .36) / .72 * 9.;
    float fall = clamp(1. - abs(floor(at) - 4.) / 4.5 * (.75 - wide * .7), 0., 1.);
    float tall = .012 + .125 * max(open * 1.1, teeth * .4) * fall;
    return fract(at) < .62 && abs(q.y + .6) < tall ? EYE : DARK;
  }
  if (p != SKIN) return p;
  if (q.z > .5 && a < .09 && q.y < -.04 && q.y > -.24) return fract(q.y * 16.) < .4 ? DARK : SKIN;
  if (q.z > .3 && length(vec2((q.x + .33) * .8 - (q.y - .55) * .5, q.y - .55)) < .06) return EDGE;
  if (q.z < .42 && a > .55 && q.y < .55 && q.y > -.2 && q.z < -.28) return fract(q.z * 15.) < .4 ? DARK : SKIN;
  return SKIN;
}

/** As if drawn: an eye has a dark rim, a dark middle and a glint, and a mouth is a line. */
float drawn(float p, vec3 q) {
  if (p == EYE) {
    if (eyes < .3) return DARK;
    vec2 e = vec2(q.x - sign(q.x) * eye.x, q.y - eye.y) - gaze * vec2(.035, .02);
    if (length(e - vec2(-.045, .05)) < .034) return TEETH;
    float r = length(e / one.xy);
    if (length(e / vec2(.03, .042)) < 1.) return DARK;
    tone = e.y > .035 ? .5 : e.y < -.03 ? 1.25 : .9;
    return r > .95 ? DARK : EYE;
  }
  if (p == SKIN) {
    if (open < .05 && abs(q.x) < one.z && abs(q.y - lips + .1 * q.x * q.x) < .011 && q.z > .4) return DARK;
    // Painted lips, for who has them.
    if (one.z > .1 && q.z > .4 && length(vec2(q.x / .1, (q.y - lips) / (.045 + .05 * open))) < 1.) return EDGE;
    if (seams > .05 && q.z < .5 && abs(q.y + .8) < .016) return DARK;
  }
  return p;
}

void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(vec3(0., 0., away) - vAt);
  float p = floor(vPart + .5), made = p;
  vec3 q = vRest;
  if (p != HAIR && p != BONE) {
    if (kind == 0) made = person(p, q, n);
    else if (kind == 1) made = wolf(p, q);
    else if (kind == 2) made = serpent(p, q, n);
    else if (kind == 3) made = robot(p, q);
    else made = drawn(p, q);
  }
  float light;
  if (kind == 4 && made == EYE) light = .8 * tone;
  else if (made == EYE || made == TEETH || made == MARK) light = .8;
  else if (made == DARK) light = .04;
  else {
    vec3 L = normalize(vec3(-.42 - .44 * hard, .56 - .2 * hard, .714 - .28 * hard));
    float lit = max(0., dot(n, L)), fill = max(0., dot(n, vec3(.64, -.5, .58)));
    float rim = pow(1. - max(0., dot(n, v)), 3.);
    float shade = .32 * (1. - .6 * hard) + .62 * pow(lit, 1.5 - .2 * hard) * (1. + .25 * hard) + .42 * pow(fill, 1.2) * (1. - .45 * hard) + .6 * rim;
    // Creases are darker, and edges lighter.
    float cave = clamp(1. - vDeep * 30., .35, 1.25);
    light = pow(shade, 1.12) * cave;
    // She's seen from out of the dark, and only her edges catch the light.
    if (kind == 0 && dead > .5 && p != HAIR && (made == SKIN || made == EDGE)) light = (.05 + .72 * pow(light, 1.5) + .25 * rim) * tone + alight * (.45 + .4 * shade);
    // Light and shade meet at a line, and each is nearly even.
    if (kind == 4 && p != HAIR && p != BONE) light = (.56 + .44 * smoothstep(.1, .2, dot(n, L))) * (made == EDGE ? .5 : p == FUR ? .3 : p == SKIN && q.y < -.5 && q.z < .3 ? .55 : 1.);
    else if (made == EDGE) light *= kind == 0 && dead > .5 ? .2 : .36;
    else if (made == FUR) light *= p == FUR ? .95 : .66;
    else if (made == BONE) light = (.22 + .95 * pow(shade, 1.3)) * cave * tone;
    else if (made == HAIR) {
      // Each lock catches the light along its middle.
      if (kind == 4) light = vAlong > 0. ? (.46 + .3 * smoothstep(.1, .3, dot(n, L)) + .24 * smoothstep(.72, .86, dot(n, L))) * (.84 + .2 * vAlong) * mix(1., .3, smoothstep(.72, .97, abs(vSame.x))) : .2;
      else light = (shade * 1.15 + .16) * (1. - .45 * dark) * (p == HAIR ? .8 + .4 * vAlong + .3 * sin(vAlong * 9. + q.x * 40.) : .35);
      if (!gl_FrontFacing && kind != 4) light *= .4;
    }
  }
  gl_FragColor = vec4(clamp(light, 0., 1.), made / 16., atan(q.x, q.z + .35) / 6.2832 + .5, clamp(.5 - q.y / 4., 0., 1.));
}`
