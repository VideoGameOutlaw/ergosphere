export const VERTEX_SHADER = `#version 300 es
in vec2 aPos;
out vec2 vUV;
void main() {
  vUV = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const SCENE_SHADER = `#version 300 es
precision highp float;

in vec2 vUV;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uAspect;
uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamPos;
uniform float uCamR;
uniform int uSamples;
uniform float uTanHalf;
uniform float uSpin;
uniform float uRin;
uniform float uRout;
uniform float uTemp;
uniform int uDoppler;
uniform int uDisk;
uniform int uGrid;
uniform int uMaxSteps;
uniform float uStepScale;
uniform float uTime;
uniform sampler2D uBlackbody;
uniform float uLutMin;
uniform float uLutMax;

const float PI = 3.141592653589793;
const int MAX_STEPS = 800;

float gE;
float gLz;
float gA;

struct Geo {
  float r;
  float f;
  vec3 l;
  vec3 dr;
  vec3 df;
};

float radiusAt(vec3 x) {
  float b = dot(x, x) - gA * gA;
  return sqrt(0.5 * (b + sqrt(b * b + 4.0 * gA * gA * x.z * x.z)));
}

Geo geometry(vec3 x) {
  Geo g;
  float r = radiusAt(x);
  float r2 = r * r;
  float w = r2 + gA * gA;
  float q = gA * x.z / r2;
  float u = 1.0 + q * q;
  g.r = r;
  g.f = 2.0 / (r * u);
  g.l = vec3((r * x.x + gA * x.y) / w, (r * x.y - gA * x.x) / w, x.z / r);
  float k = dot(x.xy, x.xy) * r / (w * w) + x.z * x.z / (r2 * r);
  g.dr = vec3(x.xy / (w * k), x.z / (r2 * k));
  float fr = (6.0 * u - 8.0) / (r2 * u * u);
  g.df = fr * g.dr;
  g.df.z -= 4.0 * gA * gA * x.z / (r2 * r2 * r * u * u);
  return g;
}

void rates(vec3 x, vec3 p, out vec3 dx, out vec3 dp) {
  Geo g = geometry(x);
  float s = gE + dot(g.l, p);
  float w = g.r * g.r + gA * gA;
  float W = dot(x.xy, p.xy);
  float V = x.y * p.x - x.x * p.y;
  float perR = W / w - 2.0 * g.r * (g.r * W + gA * V) / (w * w) - x.z * p.z / (g.r * g.r);
  float fs = g.f * s;
  dx = p - fs * g.l;
  vec3 direct = vec3((g.r * p.x - gA * p.y) / w, (g.r * p.y + gA * p.x) / w, p.z / g.r);
  dp = 0.5 * s * s * g.df + fs * (perR * g.dr + direct);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);
  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}

float fbm3(vec3 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s;
}

vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

vec3 starLayer(vec3 dir, float scale, float threshold, float px) {
  vec3 p = dir * scale;
  vec3 id = floor(p);
  vec3 f = fract(p) - 0.5;
  vec3 rnd = hash33(id);
  if (rnd.z < threshold) return vec3(0.0);
  vec3 off = (hash33(id + 17.0) - 0.5) * 0.5;
  // A star is never drawn narrower than a pixel; it dims instead of aliasing.
  float base = 0.055;
  float sigma = clamp(0.75 * px * scale, base, 0.14);
  float d2 = dot(f - off, f - off);
  float bright = pow(rnd.x, 5.0);
  float mag = exp(-d2 / (2.0 * sigma * sigma)) * (0.25 + 2.6 * bright) * (base * base) / (sigma * sigma);
  vec3 tint = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.84, 0.66), rnd.y);
  return tint * mag;
}

vec3 starField(vec3 dir, float px) {
  vec3 s = vec3(0.0);
  s += starLayer(dir, 32.0, 0.965, px) * 1.5;
  s += starLayer(dir.zxy, 64.0, 0.955, px) * 0.9;
  s += starLayer(dir.yzx, 120.0, 0.945, px) * 0.5;
  return s;
}

vec3 milkyWay(vec3 dir) {
  vec3 n = normalize(vec3(0.36, 0.58, 0.73));
  float b = dot(dir, n);
  float band = exp(-b * b / (2.0 * 0.085 * 0.085));
  float f = fbm3(dir * 10.0 + vec3(3.0, 1.0, 7.0));
  float f2 = fbm3(dir * 31.0 + vec3(9.0, 4.0, 2.0));
  float dust = smoothstep(0.42, 0.72, f2);
  float halo = exp(-b * b / (2.0 * 0.20 * 0.20)) * 0.25;
  float amount = band * (0.30 + 0.85 * f) * (1.0 - 0.55 * dust) + halo * f;
  return vec3(0.075, 0.072, 0.076) * amount;
}

float gridLines(vec3 dir, float px) {
  float lat = asin(clamp(dir.z, -1.0, 1.0));
  float lon = atan(dir.y, dir.x);
  float stepA = PI / 12.0;
  float dLat = abs(fract(lat / stepA + 0.5) - 0.5) * stepA;
  float dLon = abs(fract(lon / stepA + 0.5) - 0.5) * stepA * max(0.08, cos(lat));
  float aa = max(0.004, 2.2 * px);
  float pole = smoothstep(0.0, 0.16, 1.0 - abs(dir.z));
  float minor = max(
    1.0 - smoothstep(aa * 0.3, aa, dLat),
    (1.0 - smoothstep(aa * 0.3, aa, dLon)) * pole
  );
  float equator = 1.0 - smoothstep(0.0, max(0.0035, 2.0 * px), abs(lat));
  return clamp(minor * 0.26 + equator * 0.38, 0.0, 1.0);
}

vec3 blackbody(float T) {
  float x = clamp((log(T) - uLutMin) / (uLutMax - uLutMin), 0.0, 1.0);
  return texture(uBlackbody, vec2((x * 255.0 + 0.5) / 256.0, 0.5)).rgb;
}

float temperatureProfile(float r) {
  if (r <= uRin) return 0.0;
  float x = sqrt(uRin / r);
  float f = x * x * x * x * x * x * (1.0 - x);
  float fmax = pow(6.0 / 7.0, 6.0) * (1.0 / 7.0);
  return pow(max(f, 0.0) / fmax, 0.25);
}

// The traced photon is time reversed, so the physical angular momentum is -gLz.
float diskG(float r) {
  float omega = 1.0 / (pow(r, 1.5) + uSpin);
  float gtt = -(1.0 - 2.0 / r);
  float gtp = -2.0 * uSpin / r;
  float gpp = r * r + uSpin * uSpin + 2.0 * uSpin * uSpin / r;
  float n = -(gtt + 2.0 * omega * gtp + omega * omega * gpp);
  if (n <= 0.0) return 0.0;
  return sqrt(n) / max(1e-4, gE + omega * gLz);
}

float crossHermite(float c0, float c1, float d0, float d1, float t) {
  float t2 = t * t;
  float t3 = t2 * t;
  return (2.0 * t3 - 3.0 * t2 + 1.0) * c0 +
    (t3 - 2.0 * t2 + t) * d0 +
    (-2.0 * t3 + 3.0 * t2) * c1 +
    (t3 - t2) * d1;
}

vec4 diskLight(float rc, float phic) {
  float g = diskG(rc);
  if (uDoppler == 0) g = 1.0;
  g = max(g, 0.0);
  float prof = temperatureProfile(rc);
  float tf = prof * g;
  float Tobs = clamp(uTemp * tf, 800.0, 40000.0);
  vec3 bb = blackbody(Tobs);
  float omega = 1.0 / (pow(rc, 1.5) + uSpin);
  float ang = phic - omega * uTime;
  float spiral = ang + 2.2 * log(rc);
  vec3 np = vec3(cos(spiral), sin(spiral), 0.0) * 3.4 +
    vec3(0.0, 0.0, log(rc) * 21.0);
  float n1 = fbm3(np);
  float n2 = fbm3(np * 0.38 + vec3(2.0, 3.0, 5.0));
  float n = clamp(0.72 * n1 + 0.28 * n2, 0.0, 1.0);
  n = pow(n, 1.25);
  float dens = 0.18 + 1.25 * n;
  float edge = smoothstep(uRin, uRin + 0.15, rc) *
    (1.0 - smoothstep(uRout - 2.0, uRout, rc));
  float beam = tf * tf * tf * tf;
  vec3 emit = bb * beam * dens * edge * 1.35;
  return vec4(emit, 2.4 * dens * edge);
}

vec3 trace(vec2 frag) {
  vec2 ndc = frag / uRes * 2.0 - 1.0;
  vec3 n = normalize(
    uCamForward +
    ndc.x * uAspect * uTanHalf * uCamRight +
    ndc.y * uTanHalf * uCamUp
  );
  float px = 2.0 * uTanHalf / uRes.y;

  // Kerr(-a) run forwards is Kerr(a) run backwards. See kerr.ts.
  gA = -uSpin;
  vec3 x = uCamPos;
  Geo g = geometry(x);
  float root = sqrt(max(1e-6, 1.0 - g.f));
  vec3 k = n - (1.0 - root) * dot(g.l, n) * g.l;
  float lk = dot(g.l, k);
  float kt = 1.0 / root + g.f * lk / (1.0 - g.f);
  vec3 p = k + g.f * (kt + lk) * g.l;
  gE = root;
  gLz = x.x * p.y - x.y * p.x;

  float rHor = 1.0 + sqrt(max(0.0, 1.0 - gA * gA));
  float rEsc = max(uCamR * 1.35, 40.0);
  vec3 col = vec3(0.0);
  float trans = 1.0;
  bool escaped = false;
  vec3 v1, q1;
  rates(x, p, v1, q1);

  for (int i = 0; i < MAX_STEPS; i++) {
    if (i >= uMaxSteps) break;
    float r = radiusAt(x);
    if (!(r >= rHor * 1.004)) break;
    if (r > rEsc && dot(v1, x) > 0.0) {
      escaped = true;
      break;
    }
    float h = uStepScale * max(r - 0.8 * rHor, 0.1) / max(0.5, length(v1));
    h *= 1.0 + 0.8 * smoothstep(8.0, 25.0, r);

    vec3 v2, q2, v3, q3, v4, q4;
    rates(x + 0.5 * h * v1, p + 0.5 * h * q1, v2, q2);
    rates(x + 0.5 * h * v2, p + 0.5 * h * q2, v3, q3);
    rates(x + h * v3, p + h * q3, v4, q4);
    vec3 xn = x + h / 6.0 * (v1 + 2.0 * v2 + 2.0 * v3 + v4);
    vec3 pn = p + h / 6.0 * (q1 + 2.0 * q2 + 2.0 * q3 + q4);
    vec3 vn, qn;
    rates(xn, pn, vn, qn);

    if (uDisk == 1 && (x.z > 0.0) != (xn.z > 0.0)) {
      float lo = 0.0;
      float hi = 1.0;
      for (int j = 0; j < 8; j++) {
        float mid = 0.5 * (lo + hi);
        float zm = crossHermite(x.z, xn.z, h * v1.z, h * vn.z, mid);
        if (zm * x.z <= 0.0) hi = mid; else lo = mid;
      }
      float t = 0.5 * (lo + hi);
      vec2 c = vec2(
        crossHermite(x.x, xn.x, h * v1.x, h * vn.x, t),
        crossHermite(x.y, xn.y, h * v1.y, h * vn.y, t)
      );
      float rc = sqrt(max(0.0, dot(c, c) - gA * gA));
      if (rc >= uRin && rc <= uRout) {
        vec4 d = diskLight(rc, atan(c.y, c.x));
        col += trans * d.rgb;
        trans *= exp(-d.a);
        if (trans < 0.02) break;
      }
    }
    x = xn;
    p = pn;
    v1 = vn;
    q1 = qn;
  }

  if (!escaped && radiusAt(x) > 8.0 && dot(v1, x) > 0.0) escaped = true;
  if (escaped && trans > 0.001) {
    vec3 sky = normalize(v1);
    vec3 bg = starField(sky, px) + milkyWay(sky);
    if (uGrid == 1) bg += vec3(0.34, 0.35, 0.33) * gridLines(sky, px) * 0.28;
    col += trans * bg;
  }
  return col;
}

void main() {
  vec3 col;
  if (uSamples > 1) {
    col = trace(gl_FragCoord.xy + vec2(-0.125, -0.375)) + trace(gl_FragCoord.xy + vec2(0.375, -0.125)) +
      trace(gl_FragCoord.xy + vec2(0.125, 0.375)) + trace(gl_FragCoord.xy + vec2(-0.375, 0.125));
    col *= 0.25;
  } else {
    col = trace(gl_FragCoord.xy);
  }
  fragColor = vec4(min(col, vec3(60.0)), 1.0);
}
`;

export const BRIGHT_SHADER = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uScene;
uniform vec2 uTexel;
uniform float uThreshold;
void main() {
  vec3 c = texture(uScene, vUV).rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float knee = smoothstep(uThreshold, uThreshold * 2.6, l);
  fragColor = vec4(c * knee, 1.0);
}
`;

export const BLUR_SHADER = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform vec2 uDir;
void main() {
  vec3 c = texture(uTex, vUV).rgb * 0.2270270270;
  c += texture(uTex, vUV + uDir * uTexel * 1.3846153846).rgb * 0.3162162162;
  c += texture(uTex, vUV - uDir * uTexel * 1.3846153846).rgb * 0.3162162162;
  c += texture(uTex, vUV + uDir * uTexel * 3.2307692308).rgb * 0.0702702703;
  c += texture(uTex, vUV - uDir * uTexel * 3.2307692308).rgb * 0.0702702703;
  fragColor = vec4(c, 1.0);
}
`;

export const COMPOSITE_SHADER = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 fragColor;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uExposure;
uniform float uBloomStrength;
uniform vec2 uRes;

vec3 aces(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec3 scene = texture(uScene, vUV).rgb;
  vec3 bloom = texture(uBloom, vUV).rgb;
  vec3 c = scene + bloom * uBloomStrength;
  c *= exp2(uExposure);
  vec2 p = vUV - 0.5;
  float vig = 0.92 + 0.08 * (1.0 - dot(p, p) * 0.8);
  c *= vig;
  c = aces(c);
  vec3 srgb = mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  fragColor = vec4(srgb + (dither - 0.5) / 255.0, 1.0);
}
`;
