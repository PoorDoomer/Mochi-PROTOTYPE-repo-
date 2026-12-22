/**
 * Lightweight WebGL2 cinema post-processing for the web/desktop player.
 *
 * The pipeline is deliberately opt-in and only samples frames already decoded
 * by the browser (<video> -> texture -> fullscreen triangle strip). No codec,
 * MSE or container behavior changes, and CORS-tainted media is left untouched.
 */
export type VideoShaderPreset = "off" | "sharp" | "anime" | "deband" | "night";

export interface VideoShaderInfo {
  label: string;
  description: string;
  preset: number;
}

export const VIDEO_SHADERS: Record<VideoShaderPreset, VideoShaderInfo> = {
  off: {
    label: "Off",
    description: "Original frame.",
    preset: 0,
  },
  sharp: {
    label: "Cinema sharp",
    description: "Adaptive luma detail without changing the colour grade.",
    preset: 1,
  },
  anime: {
    label: "Anime detail",
    description: "Line-art sharpening with a small saturation lift.",
    preset: 2,
  },
  deband: {
    label: "Deband",
    description: "Soft banding reduction with subtle temporal dithering.",
    preset: 3,
  },
  night: {
    label: "Warm night",
    description: "Warm low-light grade that eases blue glare.",
    preset: 4,
  },
};

const STORAGE_KEY = "mochi.player.videoShader";

export function normalizeVideoShader(value: unknown): VideoShaderPreset {
  return value === "sharp" ||
    value === "anime" ||
    value === "deband" ||
    value === "night"
    ? value
    : "off";
}

export function loadVideoShader(): VideoShaderPreset {
  try {
    if (typeof localStorage === "undefined") return "off";
    return normalizeVideoShader(localStorage.getItem(STORAGE_KEY));
  } catch {
    return "off";
  }
}

export function saveVideoShader(value: VideoShaderPreset) {
  try {
    localStorage.setItem(STORAGE_KEY, normalizeVideoShader(value));
  } catch {}
}

/** True when the video frame can be safely sampled into a WebGL texture. */
export function canProcessVideo(
  video: Pick<HTMLMediaElement, "currentSrc" | "src">,
  locationHref = typeof location !== "undefined" ? location.href : "",
): boolean {
  try {
    const value = video.currentSrc || video.src || "";
    if (!value) return true;
    if (/^(?:blob:|data:)/i.test(value)) return true;
    const base = new URL(locationHref || "http://localhost");
    return new URL(value, base).origin === base.origin;
  } catch {
    return false;
  }
}

export const VERTEX_SHADER = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

export const FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform sampler2D u_frame;
uniform vec2 u_texel;
uniform float u_time;
uniform int u_preset;
in vec2 v_uv;
out vec4 out_color;

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 sampleAt(vec2 uv) {
  return texture(u_frame, clamp(uv, vec2(0.0), vec2(1.0))).rgb;
}

void main() {
  vec2 uv = v_uv;
  vec3 color = sampleAt(uv);
  vec3 blur = (
    sampleAt(uv + vec2(u_texel.x, 0.0)) +
    sampleAt(uv - vec2(u_texel.x, 0.0)) +
    sampleAt(uv + vec2(0.0, u_texel.y)) +
    sampleAt(uv - vec2(0.0, u_texel.y))
  ) * 0.25;

  if (u_preset == 1 || u_preset == 2) {
    float strength = u_preset == 2 ? 0.85 : 0.55;
    vec3 detail = color - blur;
    // Clamp the correction so high-contrast credits do not ring.
    float amount = max(abs(detail.r), max(abs(detail.g), abs(detail.b)));
    color += detail * strength * smoothstep(0.42, 0.0, amount);
    color = clamp(color, 0.0, 1.0);
  }

  if (u_preset == 2) {
    float l = luma(color);
    color = mix(vec3(l), color, 1.18);
    color = pow(clamp(color, 0.0, 1.0), vec3(0.98));
  }

  if (u_preset == 3) {
    color = mix(color, blur, 0.16);
    float dither = fract(sin(dot(gl_FragCoord.xy + u_time, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    color += dither / 255.0;
  }

  if (u_preset == 4) {
    color = pow(clamp(color, 0.0, 1.0), vec3(0.96, 0.99, 0.93));
    color *= vec3(1.02, 0.98, 0.92);
    color = mix(color, color * 0.92 + 0.04, 0.35);
  }

  out_color = vec4(clamp(color, 0.0, 1.0), 1.0);
}`;

export interface VideoShaderPipeline {
  render(video: HTMLVideoElement, preset: VideoShaderPreset, now?: number): void;
  dispose(): void;
}

function compile(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw Error("Shader allocation failed");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader) || "shader compile failed";
    gl.deleteShader(shader);
    throw Error(message);
  }
  return shader;
}

export function createVideoShaderPipeline(
  canvas: HTMLCanvasElement,
): VideoShaderPipeline {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance",
  });
  if (!gl) throw Error("WebGL2 is unavailable");
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!program) throw Error("Shader program allocation failed");
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(program) || "shader link failed";
    gl.deleteProgram(program);
    throw Error(message);
  }
  const buffer = gl.createBuffer();
  if (!buffer) throw Error("Shader buffer allocation failed");
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );
  const position = gl.getAttribLocation(program, "a_position");
  const texture = gl.createTexture();
  if (!texture) throw Error("Shader texture allocation failed");
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.useProgram(program);
  gl.uniform1i(gl.getUniformLocation(program, "u_frame"), 0);
  const texel = gl.getUniformLocation(program, "u_texel");
  const time = gl.getUniformLocation(program, "u_time");
  const preset = gl.getUniformLocation(program, "u_preset");
  let disposed = false;

  return {
    render(video, value, now = performance.now()) {
      if (disposed || gl.isContextLost()) return;
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (!width || !height || video.readyState < 2) return;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      gl.viewport(0, 0, width, height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        video,
      );
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(texel, 1 / width, 1 / height);
      gl.uniform1f(time, now / 1000);
      gl.uniform1i(preset, VIDEO_SHADERS[value].preset);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      try {
        gl.deleteTexture(texture);
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
      } catch {}
    },
  };
}
