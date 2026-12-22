import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import {
  createVideoShaderPipeline,
  type VideoShaderPreset,
} from "../core/player/video-shaders";

/**
 * Draws the current video frame through the optional WebGL2 cinema shader.
 * If WebGL2 is unavailable or the source taints textures, the canvas hides
 * itself and the plain <video> remains perfectly playable.
 */
export function VideoShaderCanvas({
  videoRef,
  preset,
  active,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  preset: VideoShaderPreset;
  active: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!active || preset === "off" || !canvas || !video) {
      if (canvas) canvas.style.visibility = "hidden";
      return;
    }
    let pipeline;
    try {
      pipeline = createVideoShaderPipeline(canvas);
    } catch {
      canvas.style.visibility = "hidden";
      return;
    }
    let frame = 0;
    let stopped = false;
    canvas.style.visibility = "visible";
    const draw = () => {
      if (stopped) return;
      try {
        pipeline.render(video, preset);
      } catch {
        stopped = true;
        canvas.style.visibility = "hidden";
        return;
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      pipeline.dispose();
    };
  }, [videoRef, preset, active]);
  return (
    <canvas
      ref={canvasRef}
      className={"player-shader-canvas" + (active && preset !== "off" ? " is-active" : "")}
      aria-hidden="true"
    />
  );
}
