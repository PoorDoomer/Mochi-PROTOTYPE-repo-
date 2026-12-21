import { gpuToneUniforms } from "./tiled-canvas.ts";

export type RenderBackend = "webgl2" | "2d";

const VERTEX_SOURCE = `#version 300 es
in vec2 a_position;
in vec2 a_uv;
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

const FRAGMENT_SOURCE = `#version 300 es
precision mediump float;
uniform sampler2D u_image;
uniform int u_mode;
uniform float u_brightness;
uniform int u_sharpen;
uniform vec2 u_texel;
in vec2 v_uv;
out vec4 outColor;

vec3 sampleAt(vec2 uv) {
  return texture(u_image, clamp(uv, vec2(0.0), vec2(1.0))).rgb;
}

vec3 applyTone(vec3 c) {
  if (u_mode == 1) {
    // Warm paper
    c = c * vec3(1.05, 1.0, 0.92);
    c = mix(c, vec3(dot(c, vec3(0.299, 0.587, 0.114))), 0.08);
  } else if (u_mode == 2) {
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    c = vec3(l);
  } else if (u_mode == 3) {
    c = (c - 0.5) * 1.2 + 0.5;
  } else if (u_mode == 4) {
    // Content-aware smart invert: keep saturated illustration colors intact
    // while darkening paper/background regions for night reading.
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    if (sat < 0.35) {
      l = 1.0 - l;
      c = mix(vec3(l), c, 0.18);
    }
  }
  return c;
}

void main() {
  vec3 c = sampleAt(v_uv);
  if (u_sharpen == 1) {
    vec3 blur = (sampleAt(v_uv + vec2(u_texel.x, 0.0)) +
                 sampleAt(v_uv - vec2(u_texel.x, 0.0)) +
                 sampleAt(v_uv + vec2(0.0, u_texel.y)) +
                 sampleAt(v_uv - vec2(0.0, u_texel.y))) * 0.25;
    c = clamp(c + (c - blur) * 0.28, 0.0, 1.0);
  }
  c = applyTone(c) * u_brightness;
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

function compile(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function drawWebGl2(
  canvas: HTMLCanvasElement,
  source: ImageBitmap | HTMLCanvasElement,
  tone: string,
  brightness: number,
  sharpen: boolean,
): boolean {
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
  } catch {
    gl = null;
  }
  if (!gl) return false;
  try {
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX_SOURCE);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SOURCE);
    if (!vertex || !fragment) return false;
    const program = gl.createProgram();
    if (!program) return false;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    // Fullscreen quad (position x/y, texture u/v).
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([
        -1, -1, 0, 1, 1, -1, 1, 1, -1, 1, 0, 0, 1, 1, 1, 0,
      ]),
      gl.STATIC_DRAW,
    );
    const position = gl.getAttribLocation(program, "a_position");
    const uv = gl.getAttribLocation(program, "a_uv");
    const stride = 16;
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(uv);
    gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, stride, 8);

    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      source,
    );

    const uniforms = gpuToneUniforms(tone, brightness, sharpen);
    gl.uniform1i(gl.getUniformLocation(program, "u_image"), 0);
    gl.uniform1i(gl.getUniformLocation(program, "u_mode"), uniforms.mode);
    gl.uniform1f(
      gl.getUniformLocation(program, "u_brightness"),
      uniforms.brightness,
    );
    gl.uniform1i(
      gl.getUniformLocation(program, "u_sharpen"),
      uniforms.sharpen,
    );
    const width =
      (source as { width?: number }).width || canvas.width || 1;
    const height =
      (source as { height?: number }).height || canvas.height || 1;
    gl.uniform2f(
      gl.getUniformLocation(program, "u_texel"),
      1 / Math.max(1, width),
      1 / Math.max(1, height),
    );
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // Detach the bitmap before returning to the main thread.
    gl.deleteTexture(texture);
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    return true;
  } catch {
    return false;
  }
}

function cssFilter(tone: string, brightness: number, sharpen: boolean) {
  const filters = [`brightness(${brightness})`];
  if (tone === "warm") filters.push("sepia(0.22) saturate(1.08)");
  else if (tone === "gray") filters.push("grayscale(1)");
  else if (tone === "contrast") filters.push("contrast(1.18) brightness(1.03)");
  else if (tone === "invert") filters.push("invert(1) hue-rotate(180deg)");
  if (sharpen) filters.push("contrast(1.04)");
  return filters.join(" ");
}

/**
 * Composite a decoded page bitmap through the WebGPU-compatible tone/sharpen
 * shader (implemented in WebGL2 today) with a 2D canvas fallback for software
 * or headless renderers.
 */
export function drawPageToCanvas(
  canvas: HTMLCanvasElement,
  source: ImageBitmap | HTMLCanvasElement,
  tone: string,
  brightness: number,
  sharpen = false,
): RenderBackend {
  if (drawWebGl2(canvas, source, tone, brightness, sharpen)) return "webgl2";
  const context = canvas.getContext("2d");
  if (context) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.filter = cssFilter(tone, brightness, sharpen);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    context.filter = "none";
  }
  return "2d";
}
