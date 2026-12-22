/**
 * Crystal Pool-Water Glass & Rose-Pink Ink Diffusion Engine
 * Uses WebGL2 Eulerian Navier-Stokes fluid simulation with vorticity confinement
 * and underwater glass caustics refraction, with a Canvas2D graceful fallback.
 */
export default function initWaterFluid() {
  const canvas = document.querySelector("#water-fluid-canvas");
  if (!canvas) return;

  const allowMotion = window.matchMedia(
    "(prefers-reduced-motion: no-preference)"
  ).matches;
  if (!allowMotion) return;

  const isCoarse = window.matchMedia("(pointer: coarse)").matches;

  const startedWebGL = tryInitWebGLFluid(canvas, isCoarse);
  if (!startedWebGL) {
    initCanvas2DWaterFallback(canvas, isCoarse);
  }
}

function tryInitWebGLFluid(canvas, isCoarse) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    depth: false,
    stencil: false,
    antialias: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance",
  });

  if (!gl) return false;

  const extFloat = gl.getExtension("EXT_color_buffer_float");
  if (!extFloat) return false;
  gl.getExtension("OES_texture_float_linear");

  const filtering = gl.LINEAR;
  const internalFormat = gl.RGBA16F;
  const internalRG = gl.RG16F;
  const internalR = gl.R16F;
  const texType = gl.HALF_FLOAT;

  const SIM_RES = isCoarse ? 96 : 128;
  const DYE_RES = isCoarse ? 256 : 440;
  const PRESSURE_ITERS = isCoarse ? 10 : 14;
  const CURL_STRENGTH = 32.0;
  const VELOCITY_DISSIPATION = 0.986;
  const DYE_DISSIPATION = 0.991;
  const PRESSURE_DISSIPATION = 0.82;

  const baseVertexSrc = `#version 300 es
    precision highp float;
    layout(location = 0) in vec2 aPosition;
    out vec2 vUv;
    out vec2 vL;
    out vec2 vR;
    out vec2 vT;
    out vec2 vB;
    uniform vec2 texelSize;
    void main() {
      vUv = aPosition * 0.5 + 0.5;
      vL = vUv - vec2(texelSize.x, 0.0);
      vR = vUv + vec2(texelSize.x, 0.0);
      vT = vUv + vec2(0.0, texelSize.y);
      vB = vUv - vec2(0.0, texelSize.y);
      gl_Position = vec4(aPosition, 0.0, 1.0);
    }
  `;

  const clearFragSrc = `#version 300 es
    precision mediump float;
    in vec2 vUv;
    out vec4 fragColor;
    uniform sampler2D uTexture;
    uniform float value;
    void main() {
      fragColor = value * texture(uTexture, vUv);
    }
  `;

  const splatFragSrc = `#version 300 es
    precision highp float;
    in vec2 vUv;
    out vec4 fragColor;
    uniform sampler2D uTarget;
    uniform float aspectRatio;
    uniform vec3 color;
    uniform vec2 point;
    uniform float radius;
    uniform float uTime;
    void main() {
      vec2 p = vUv - point;
      p.x *= aspectRatio;
      float angle = atan(p.y, p.x);
      float organic = 1.0 + 0.14 * sin(angle * 3.0 + uTime * 2.1) + 0.09 * cos(angle * 5.0 - uTime * 1.7);
      float dist2 = dot(p, p) / max(0.00001, radius * organic);
      vec3 splat = exp(-dist2) * color;
      vec3 base = texture(uTarget, vUv).xyz;
      fragColor = vec4(base + splat, 1.0);
    }
  `;

  const advectionFragSrc = `#version 300 es
    precision highp float;
    in vec2 vUv;
    out vec4 fragColor;
    uniform sampler2D uVelocity;
    uniform sampler2D uSource;
    uniform vec2 texelSize;
    uniform float dt;
    uniform float dissipation;
    void main() {
      vec2 coord = vUv - dt * texture(uVelocity, vUv).xy * texelSize;
      vec4 result = dissipation * texture(uSource, coord);
      float decay = 1.0 + (1.0 - dissipation) * 60.0 * dt;
      fragColor = texture(uSource, coord) / decay;
      fragColor = mix(result, fragColor, 0.35);
    }
  `;

  const divergenceFragSrc = `#version 300 es
    precision mediump float;
    in vec2 vUv;
    in vec2 vL;
    in vec2 vR;
    in vec2 vT;
    in vec2 vB;
    out vec4 fragColor;
    uniform sampler2D uVelocity;
    void main() {
      float L = texture(uVelocity, vL).x;
      float R = texture(uVelocity, vR).x;
      float T = texture(uVelocity, vT).y;
      float B = texture(uVelocity, vB).y;
      vec2 C = texture(uVelocity, vUv).xy;
      if (vL.x < 0.0) L = -C.x;
      if (vR.x > 1.0) R = -C.x;
      if (vT.y > 1.0) T = -C.y;
      if (vB.y < 0.0) B = -C.y;
      float div = 0.5 * (R - L + T - B);
      fragColor = vec4(div, 0.0, 0.0, 1.0);
    }
  `;

  const curlFragSrc = `#version 300 es
    precision mediump float;
    in vec2 vUv;
    in vec2 vL;
    in vec2 vR;
    in vec2 vT;
    in vec2 vB;
    out vec4 fragColor;
    uniform sampler2D uVelocity;
    void main() {
      float L = texture(uVelocity, vL).y;
      float R = texture(uVelocity, vR).y;
      float T = texture(uVelocity, vT).x;
      float B = texture(uVelocity, vB).x;
      float vorticity = R - L - T + B;
      fragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
    }
  `;

  const vorticityFragSrc = `#version 300 es
    precision highp float;
    in vec2 vUv;
    in vec2 vL;
    in vec2 vR;
    in vec2 vT;
    in vec2 vB;
    out vec4 fragColor;
    uniform sampler2D uVelocity;
    uniform sampler2D uCurl;
    uniform float curl;
    uniform float dt;
    void main() {
      float L = texture(uCurl, vL).x;
      float R = texture(uCurl, vR).x;
      float T = texture(uCurl, vT).x;
      float B = texture(uCurl, vB).x;
      float C = texture(uCurl, vUv).x;
      vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
      force /= length(force) + 0.0001;
      force *= curl * C;
      force.y *= -1.0;
      vec2 vel = texture(uVelocity, vUv).xy;
      vel += force * dt;
      vel = clamp(vel, -1000.0, 1000.0);
      fragColor = vec4(vel, 0.0, 1.0);
    }
  `;

  const pressureFragSrc = `#version 300 es
    precision mediump float;
    in vec2 vUv;
    in vec2 vL;
    in vec2 vR;
    in vec2 vT;
    in vec2 vB;
    out vec4 fragColor;
    uniform sampler2D uPressure;
    uniform sampler2D uDivergence;
    void main() {
      float L = texture(uPressure, vL).x;
      float R = texture(uPressure, vR).x;
      float T = texture(uPressure, vT).x;
      float B = texture(uPressure, vB).x;
      float divergence = texture(uDivergence, vUv).x;
      float pressure = (L + R + B + T - divergence) * 0.25;
      fragColor = vec4(pressure, 0.0, 0.0, 1.0);
    }
  `;

  const gradSubFragSrc = `#version 300 es
    precision mediump float;
    in vec2 vUv;
    in vec2 vL;
    in vec2 vR;
    in vec2 vT;
    in vec2 vB;
    out vec4 fragColor;
    uniform sampler2D uPressure;
    uniform sampler2D uVelocity;
    void main() {
      float L = texture(uPressure, vL).x;
      float R = texture(uPressure, vR).x;
      float T = texture(uPressure, vT).x;
      float B = texture(uPressure, vB).x;
      vec2 vel = texture(uVelocity, vUv).xy;
      vel.xy -= vec2(R - L, T - B);
      fragColor = vec4(vel, 0.0, 1.0);
    }
  `;

  // Crystal pool-water caustics + rose-pink watercolor pigment diffusion
  const displayFragSrc = `#version 300 es
    precision highp float;
    in vec2 vUv;
    in vec2 vL;
    in vec2 vR;
    in vec2 vT;
    in vec2 vB;
    out vec4 fragColor;

    uniform sampler2D uDye;
    uniform sampler2D uVelocity;
    uniform float uTime;
    uniform float uAspect;
    uniform float uEnergy;
    uniform vec2 uPointer;

    // Smooth dual-layer underwater swimming-pool caustics
    float causticLayer(vec2 p, float t) {
      vec2 i = p;
      float c = 0.0;
      float inten = 0.042;
      for (int n = 0; n < 3; n++) {
        float time = t * (1.0 - (2.4 / float(n + 1)));
        i = p + vec2(
          cos(time - i.x) + sin(time + i.y),
          sin(time - i.y) + cos(time + i.x)
        );
        c += 1.0 / max(0.08, length(vec2(
          p.x / (sin(i.x + time) / inten),
          p.y / (cos(i.y + time) / inten)
        )));
      }
      c /= 3.0;
      c = 1.15 - pow(c, 1.38);
      return clamp(pow(abs(c), 7.5), 0.0, 1.0);
    }

    void main() {
      vec2 vel = texture(uVelocity, vUv).xy;
      float speed = length(vel);

      // Subtle underwater glass refraction offset driven by live water velocity
      vec2 refractUv = clamp(vUv + vel * 0.0014, 0.001, 0.999);
      vec3 dyeC = texture(uDye, refractUv).rgb;
      vec3 dyeL = texture(uDye, vL).rgb;
      vec3 dyeR = texture(uDye, vR).rgb;
      vec3 dyeT = texture(uDye, vT).rgb;
      vec3 dyeB = texture(uDye, vB).rgb;

      float density = max(dyeC.r, max(dyeC.g, dyeC.b));
      float dX = length(dyeR) - length(dyeL);
      float dY = length(dyeT) - length(dyeB);
      vec3 normal = normalize(vec3(dX * 2.6 + vel.x * 0.015, dY * 2.6 + vel.y * 0.015, 0.65));

      // Specular highlight along glass-water meniscus & swirling ink ridges
      vec3 lightDir = normalize(vec3(0.35, 0.65, 0.9));
      float spec = pow(max(dot(normal, lightDir), 0.0), 18.0);
      float rim = pow(clamp(length(vec2(dX, dY)) * 3.4, 0.0, 1.0), 1.4);

      // Pool water caustics refracted by velocity field
      vec2 waterUv = vec2(vUv.x * uAspect, vUv.y) * 2.35 + vel * 0.0045;
      float caust = causticLayer(waterUv, uTime * 0.42);

      // Focus caustics softly near pointer disturbance & active ink currents
      vec2 dp = vUv - uPointer;
      dp.x *= uAspect;
      float nearPointer = exp(-dot(dp, dp) * 5.5) * uEnergy;
      float causticMask = 0.022 + 0.065 * clamp(speed * 0.04 + nearPointer + density * 0.55, 0.0, 1.0);

      // Cool crystal pool glass caustics tinted toward rose where ink flows
      vec3 crystalColor = mix(vec3(0.68, 0.94, 1.0), vec3(1.0, 0.70, 0.84), clamp(density * 1.25, 0.0, 1.0));
      float causticAlpha = clamp(caust * (0.085 + 0.18 * clamp(speed * 0.04 + nearPointer + density * 0.72, 0.0, 1.0)), 0.0, 0.30);
      vec3 causticsRgb = crystalColor * causticAlpha;

      // Rich rose-pink watercolor ink palette (#FF6B9D primary, #FF95BA soft blush, #E03177 deep rose)
      float d = clamp(density, 0.0, 1.6);
      vec3 softBlush = vec3(1.0, 0.64, 0.80);
      vec3 primaryRose = vec3(1.0, 0.42, 0.616);
      vec3 deepFuchsia = vec3(0.88, 0.19, 0.48);
      vec3 pigment = mix(softBlush, primaryRose, smoothstep(0.03, 0.38, d));
      pigment = mix(pigment, deepFuchsia, smoothstep(0.55, 1.35, d));

      float inkAlpha = smoothstep(0.01, 0.88, d) * 0.78;
      vec3 inkColor = mix(pigment, clamp(dyeC * 1.45, 0.0, 1.0), 0.28) * inkAlpha;

      // Specular glass sheen along curling underwater ink crests
      float glossAmt = (spec * 0.22 * smoothstep(0.02, 0.42, d + speed * 0.02) + rim * 0.22);
      vec3 gloss = vec3(1.0, 0.92, 0.96) * glossAmt;

      // Delicate translucent pool-water ripple sheen around active pointer wake
      float rippleRing = smoothstep(0.015, 0.42, speed * 0.032) * 0.085;
      vec3 rippleRgb = vec3(0.76, 0.95, 1.0) * rippleRing;

      vec3 premulRgb = clamp(causticsRgb + inkColor + gloss + rippleRgb, 0.0, 0.94);
      float finalAlpha = clamp(
        max(max(premulRgb.r, max(premulRgb.g, premulRgb.b)), causticAlpha + inkAlpha + rippleRing),
        0.0,
        0.9
      );

      // Premultiplied alpha output (RGB already weighted by respective alpha layers)
      fragColor = vec4(premulRgb, finalAlpha);
    }
  `;

  function compile(type, src) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function createProgram(vs, fsSrc) {
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    if (!fs) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return null;
    }
    const uniforms = {};
    const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i += 1) {
      const info = gl.getActiveUniform(prog, i);
      if (info) uniforms[info.name] = gl.getUniformLocation(prog, info.name);
    }
    return { program: prog, uniforms };
  }

  const baseVs = compile(gl.VERTEX_SHADER, baseVertexSrc);
  if (!baseVs) return false;

  const programs = {
    clear: createProgram(baseVs, clearFragSrc),
    splat: createProgram(baseVs, splatFragSrc),
    advection: createProgram(baseVs, advectionFragSrc),
    divergence: createProgram(baseVs, divergenceFragSrc),
    curl: createProgram(baseVs, curlFragSrc),
    vorticity: createProgram(baseVs, vorticityFragSrc),
    pressure: createProgram(baseVs, pressureFragSrc),
    gradSub: createProgram(baseVs, gradSubFragSrc),
    display: createProgram(baseVs, displayFragSrc),
  };

  if (Object.values(programs).some((p) => !p)) return false;

  // Fullscreen quad VAO
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]),
    gl.STATIC_DRAW
  );
  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(
    gl.ELEMENT_ARRAY_BUFFER,
    new Uint16Array([0, 1, 2, 0, 2, 3]),
    gl.STATIC_DRAW
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  function createFBO(w, h, intFmt, fmt, type, filter) {
    gl.activeTexture(gl.TEXTURE0);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, intFmt, w, h, 0, fmt, type, null);

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      texture,
      0
    );

    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      return null;
    }

    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    return {
      texture,
      fbo,
      width: w,
      height: h,
      texelSizeX: 1.0 / w,
      texelSizeY: 1.0 / h,
      attach(unit) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        return unit;
      },
    };
  }

  function createDoubleFBO(w, h, intFmt, fmt, type, filter) {
    let fbo1 = createFBO(w, h, intFmt, fmt, type, filter);
    let fbo2 = createFBO(w, h, intFmt, fmt, type, filter);
    if (!fbo1 || !fbo2) return null;
    return {
      width: w,
      height: h,
      texelSizeX: fbo1.texelSizeX,
      texelSizeY: fbo1.texelSizeY,
      get read() {
        return fbo1;
      },
      get write() {
        return fbo2;
      },
      swap() {
        const tmp = fbo1;
        fbo1 = fbo2;
        fbo2 = tmp;
      },
    };
  }

  function getResolution(base) {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    if (aspect >= 1) {
      return { width: Math.round(base * aspect), height: base };
    }
    return { width: base, height: Math.round(base / aspect) };
  }

  let simRes = getResolution(SIM_RES);
  let dyeRes = getResolution(DYE_RES);

  let velocity = createDoubleFBO(
    simRes.width,
    simRes.height,
    internalRG,
    gl.RG,
    texType,
    filtering
  );
  let dye = createDoubleFBO(
    dyeRes.width,
    dyeRes.height,
    internalFormat,
    gl.RGBA,
    texType,
    filtering
  );
  let divergence = createFBO(
    simRes.width,
    simRes.height,
    internalR,
    gl.RED,
    texType,
    gl.NEAREST
  );
  let curl = createFBO(
    simRes.width,
    simRes.height,
    internalR,
    gl.RED,
    texType,
    gl.NEAREST
  );
  let pressure = createDoubleFBO(
    simRes.width,
    simRes.height,
    internalR,
    gl.RED,
    texType,
    gl.NEAREST
  );

  if (!velocity || !dye || !divergence || !curl || !pressure) {
    return false;
  }

  function blit(target) {
    if (target == null) {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    } else {
      gl.viewport(0, 0, target.width, target.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    }
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const w = Math.max(1, Math.floor(window.innerWidth * dpr));
    const h = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }
  resize();

  const rosePalette = [
    [1.0, 0.42, 0.616], // Primary Rose Pink #FF6B9D
    [1.0, 0.56, 0.72], // Soft Blush Rose #FF8FB8
    [0.92, 0.25, 0.52], // Deep Velvet Rose #EB4085
    [0.98, 0.48, 0.68], // Luminous Petal Pink
  ];
  let colorCycle = 0;

  let simTime = 0;
  let lastFrame = performance.now();
  let lastActivity = performance.now();
  let pointerX = 0.65;
  let pointerY = 0.48;
  let prevX = null;
  let prevY = null;
  let rafId = null;
  let energy = 0.0;

  function splat(x, y, dx, dy, color, radiusScale = 1.0) {
    const aspect = canvas.width / Math.max(1, canvas.height);

    // Inject velocity into pool water
    gl.useProgram(programs.splat.program);
    gl.uniform1i(programs.splat.uniforms.uTarget, velocity.read.attach(0));
    gl.uniform1f(programs.splat.uniforms.aspectRatio, aspect);
    gl.uniform2f(programs.splat.uniforms.point, x, y);
    gl.uniform3f(programs.splat.uniforms.color, dx, dy, 0.0);
    gl.uniform1f(programs.splat.uniforms.radius, 0.0026 * radiusScale);
    gl.uniform1f(programs.splat.uniforms.uTime, simTime);
    blit(velocity.write);
    velocity.swap();

    // Inject rose-pink ink pigment
    gl.uniform1i(programs.splat.uniforms.uTarget, dye.read.attach(0));
    gl.uniform3f(
      programs.splat.uniforms.color,
      color[0],
      color[1],
      color[2]
    );
    gl.uniform1f(programs.splat.uniforms.radius, 0.0044 * radiusScale);
    blit(dye.write);
    dye.swap();

    lastActivity = performance.now();
    energy = Math.min(1.0, energy + 0.12);
    ensureRunning();
  }

  function step(dt) {
    // Curl
    gl.useProgram(programs.curl.program);
    gl.uniform2f(
      programs.curl.uniforms.texelSize,
      velocity.texelSizeX,
      velocity.texelSizeY
    );
    gl.uniform1i(programs.curl.uniforms.uVelocity, velocity.read.attach(0));
    blit(curl);

    // Vorticity confinement (gives ink authentic curling tendrils in water)
    gl.useProgram(programs.vorticity.program);
    gl.uniform2f(
      programs.vorticity.uniforms.texelSize,
      velocity.texelSizeX,
      velocity.texelSizeY
    );
    gl.uniform1i(
      programs.vorticity.uniforms.uVelocity,
      velocity.read.attach(0)
    );
    gl.uniform1i(programs.vorticity.uniforms.uCurl, curl.attach(1));
    gl.uniform1f(programs.vorticity.uniforms.curl, CURL_STRENGTH);
    gl.uniform1f(programs.vorticity.uniforms.dt, dt);
    blit(velocity.write);
    velocity.swap();

    // Divergence
    gl.useProgram(programs.divergence.program);
    gl.uniform2f(
      programs.divergence.uniforms.texelSize,
      velocity.texelSizeX,
      velocity.texelSizeY
    );
    gl.uniform1i(
      programs.divergence.uniforms.uVelocity,
      velocity.read.attach(0)
    );
    blit(divergence);

    // Pressure decay
    gl.useProgram(programs.clear.program);
    gl.uniform1i(programs.clear.uniforms.uTexture, pressure.read.attach(0));
    gl.uniform1f(programs.clear.uniforms.value, PRESSURE_DISSIPATION);
    blit(pressure.write);
    pressure.swap();

    // Pressure Jacobi solve
    gl.useProgram(programs.pressure.program);
    gl.uniform2f(
      programs.pressure.uniforms.texelSize,
      velocity.texelSizeX,
      velocity.texelSizeY
    );
    gl.uniform1i(programs.pressure.uniforms.uDivergence, divergence.attach(0));
    for (let i = 0; i < PRESSURE_ITERS; i += 1) {
      gl.uniform1i(
        programs.pressure.uniforms.uPressure,
        pressure.read.attach(1)
      );
      blit(pressure.write);
      pressure.swap();
    }

    // Gradient subtract
    gl.useProgram(programs.gradSub.program);
    gl.uniform2f(
      programs.gradSub.uniforms.texelSize,
      velocity.texelSizeX,
      velocity.texelSizeY
    );
    gl.uniform1i(programs.gradSub.uniforms.uPressure, pressure.read.attach(0));
    gl.uniform1i(programs.gradSub.uniforms.uVelocity, velocity.read.attach(1));
    blit(velocity.write);
    velocity.swap();

    // Advect velocity
    gl.useProgram(programs.advection.program);
    gl.uniform2f(
      programs.advection.uniforms.texelSize,
      velocity.texelSizeX,
      velocity.texelSizeY
    );
    const velUnit = velocity.read.attach(0);
    gl.uniform1i(programs.advection.uniforms.uVelocity, velUnit);
    gl.uniform1i(programs.advection.uniforms.uSource, velUnit);
    gl.uniform1f(programs.advection.uniforms.dt, dt);
    gl.uniform1f(programs.advection.uniforms.dissipation, VELOCITY_DISSIPATION);
    blit(velocity.write);
    velocity.swap();

    // Advect dye pigment
    gl.uniform2f(
      programs.advection.uniforms.texelSize,
      velocity.texelSizeX,
      velocity.texelSizeY
    );
    gl.uniform1i(
      programs.advection.uniforms.uVelocity,
      velocity.read.attach(0)
    );
    gl.uniform1i(programs.advection.uniforms.uSource, dye.read.attach(1));
    gl.uniform1f(programs.advection.uniforms.dissipation, DYE_DISSIPATION);
    blit(dye.write);
    dye.swap();
  }

  function render(now) {
    if (document.hidden) {
      rafId = null;
      return;
    }

    const dt = Math.min(0.033, Math.max(0.008, (now - lastFrame) / 1000));
    lastFrame = now;
    simTime += dt;
    energy = Math.max(0.18, energy * Math.pow(0.95, dt * 60));

    step(dt);

    gl.useProgram(programs.display.program);
    gl.uniform2f(
      programs.display.uniforms.texelSize,
      dye.texelSizeX,
      dye.texelSizeY
    );
    gl.uniform1i(programs.display.uniforms.uDye, dye.read.attach(0));
    gl.uniform1i(programs.display.uniforms.uVelocity, velocity.read.attach(1));
    gl.uniform1f(programs.display.uniforms.uTime, simTime);
    gl.uniform1f(
      programs.display.uniforms.uAspect,
      canvas.width / Math.max(1, canvas.height)
    );
    gl.uniform1f(programs.display.uniforms.uEnergy, energy);
    gl.uniform2f(programs.display.uniforms.uPointer, pointerX, pointerY);
    blit(null);

    // Keep crystal pool-water caustics & ink swirling smoothly for 10s after last impulse
    if (now - lastActivity < 10000) {
      rafId = window.requestAnimationFrame(render);
    } else {
      rafId = null;
    }
  }

  function ensureRunning() {
    if (rafId === null && !document.hidden) {
      lastFrame = performance.now();
      rafId = window.requestAnimationFrame(render);
    }
  }

  function nextRoseColor(intensity = 0.24) {
    colorCycle = (colorCycle + 1) % rosePalette.length;
    const base = rosePalette[colorCycle];
    return [base[0] * intensity, base[1] * intensity, base[2] * intensity];
  }

  window.addEventListener(
    "pointermove",
    (event) => {
      const nx = event.clientX / Math.max(1, window.innerWidth);
      const ny = 1.0 - event.clientY / Math.max(1, window.innerHeight);
      pointerX = nx;
      pointerY = ny;

      if (prevX === null || prevY === null) {
        prevX = nx;
        prevY = ny;
        return;
      }

      const rawDx = nx - prevX;
      const rawDy = ny - prevY;
      const dist = Math.hypot(rawDx, rawDy);
      if (dist < 0.0012) return;

      const steps = Math.min(5, Math.max(1, Math.ceil(dist / 0.016)));
      const force = event.pointerType === "touch" ? 2800 : 4200;
      const vx = Math.max(-560, Math.min(560, rawDx * force));
      const vy = Math.max(-560, Math.min(560, rawDy * force));
      const intensity = Math.min(0.56, 0.24 + dist * 6.2);

      for (let s = 1; s <= steps; s += 1) {
        const t = s / steps;
        const ix = prevX + rawDx * t;
        const iy = prevY + rawDy * t;
        splat(
          ix,
          iy,
          vx / steps,
          vy / steps,
          nextRoseColor(intensity / Math.sqrt(steps)),
          event.pointerType === "touch" ? 1.25 : 1.0
        );
      }

      prevX = nx;
      prevY = ny;
    },
    { passive: true }
  );

  window.addEventListener(
    "pointerdown",
    (event) => {
      const nx = event.clientX / Math.max(1, window.innerWidth);
      const ny = 1.0 - event.clientY / Math.max(1, window.innerHeight);
      pointerX = nx;
      pointerY = ny;
      prevX = nx;
      prevY = ny;

      // Paint drop burst into water (radial outward swirl)
      const petals = 6;
      for (let i = 0; i < petals; i += 1) {
        const a = (i / petals) * Math.PI * 2 + Math.random() * 0.4;
        splat(
          nx + Math.cos(a) * 0.008,
          ny + Math.sin(a) * 0.008,
          Math.cos(a) * 165,
          Math.sin(a) * 165,
          nextRoseColor(0.24),
          1.35
        );
      }
    },
    { passive: true }
  );

  document.documentElement.addEventListener("pointerleave", () => {
    prevX = null;
    prevY = null;
  });

  window.addEventListener("resize", resize, { passive: true });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && performance.now() - lastActivity < 6500) {
      ensureRunning();
    }
  });

  // Opening signature ink-in-water bloom so the crystal surface greets the visitor immediately
  window.setTimeout(() => {
    const sweepSteps = 9;
    for (let i = 0; i < sweepSteps; i += 1) {
      window.setTimeout(() => {
        const t = i / (sweepSteps - 1);
        const x = 0.80 - t * 0.26;
        const y = 0.56 + Math.sin(t * Math.PI) * 0.16;
        splat(x, y, -145, Math.cos(t * Math.PI) * 95, nextRoseColor(0.38), 1.6);
      }, i * 55);
    }
  }, 240);

  // Render initial crystal glass surface
  ensureRunning();
  return true;
}

/**
 * Lightweight Canvas2D fallback if WebGL2 float FBOs are unsupported.
 */
function initCanvas2DWaterFallback(canvas, isCoarse) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const SCALE = 0.5;
  let width = window.innerWidth;
  let height = window.innerHeight;
  const drops = [];
  let rafId = null;
  let prevX = null;
  let prevY = null;

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.max(1, Math.floor(width * SCALE));
    canvas.height = Math.max(1, Math.floor(height * SCALE));
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  }
  resize();
  window.addEventListener("resize", resize, { passive: true });

  function spawn(x, y, vx, vy, burst = false) {
    drops.push({
      x,
      y,
      vx: vx * 0.14 + (Math.random() - 0.5) * (burst ? 1.8 : 0.65),
      vy: vy * 0.14 + (Math.random() - 0.5) * (burst ? 1.8 : 0.65),
      r: burst ? 54 : isCoarse ? 44 : 56,
      maxR: burst ? 280 : isCoarse ? 200 : 260,
      born: performance.now(),
      life: (burst ? 2100 : 1750) + Math.random() * 650,
    });
    if (drops.length > 60) drops.shift();
    if (!rafId) rafId = window.requestAnimationFrame(draw);
  }

  function draw(now) {
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    for (let i = drops.length - 1; i >= 0; i -= 1) {
      const d = drops[i];
      const p = (now - d.born) / d.life;
      if (p >= 1) {
        drops.splice(i, 1);
        continue;
      }
      d.x += d.vx;
      d.y += d.vy;
      d.vx *= 0.965;
      d.vy *= 0.965;
      const rad = d.r + (d.maxR - d.r) * (1 - Math.pow(1 - p, 2.3));
      const alpha = Math.min(1, p / 0.1) * Math.pow(1 - p, 1.55) * 0.34;
      const grad = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, rad);
      grad.addColorStop(0, `rgba(255, 107, 157, ${alpha})`);
      grad.addColorStop(0.45, `rgba(255, 148, 188, ${(alpha * 0.52).toFixed(3)})`);
      grad.addColorStop(0.78, `rgba(170, 236, 248, ${(alpha * 0.16).toFixed(3)})`);
      grad.addColorStop(1, "rgba(255, 107, 157, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(d.x, d.y, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    if (drops.length > 0 && !document.hidden) {
      rafId = window.requestAnimationFrame(draw);
    } else {
      rafId = null;
    }
  }

  window.addEventListener(
    "pointermove",
    (e) => {
      const vx = prevX === null ? 0 : e.clientX - prevX;
      const vy = prevY === null ? 0 : e.clientY - prevY;
      prevX = e.clientX;
      prevY = e.clientY;
      if (Math.hypot(vx, vy) > 4) spawn(e.clientX, e.clientY, vx, vy);
    },
    { passive: true }
  );

  window.addEventListener(
    "pointerdown",
    (e) => {
      for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * Math.PI * 2;
        spawn(e.clientX, e.clientY, Math.cos(a) * 14, Math.sin(a) * 14, true);
      }
    },
    { passive: true }
  );

  // Subtle opening rose-ink bloom for fallback environments too
  window.setTimeout(() => {
    spawn(width * 0.72, height * 0.44, -8, -4, true);
    spawn(width * 0.64, height * 0.52, -6, 5, true);
  }, 260);
}
