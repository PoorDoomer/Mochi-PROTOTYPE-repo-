import { Capacitor, SystemBars, registerPlugin } from "@capacitor/core";

export interface NativeImmersiveOptions {
  background?: string;
  lightIcons?: boolean;
}

interface MochiImmersivePlugin {
  setImmersive(options: {
    enabled: boolean;
    background?: string;
    lightIcons?: boolean;
  }): Promise<void>;
  setKeepScreenOn(options: { enabled: boolean }): Promise<void>;
}

const immersivePlugin = registerPlugin<MochiImmersivePlugin>("MochiImmersive");

export const HARDWARE_BACK_EVENT = "mochi:hardware-back";

/** Native Android runs inside Capacitor's WebView; web/desktop use browser APIs. */
export function isNativeApp(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeAndroid(): boolean {
  if (!isNativeApp()) return false;
  try {
    return Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

/**
 * Enter/exit true native immersive mode (status + navigation bars hidden with
 * swipe-to-reveal). Falls back to Capacitor SystemBars when the custom plugin
 * is unavailable. Returns true when native bars were controlled.
 */
export async function setNativeImmersive(
  enabled: boolean,
  options: NativeImmersiveOptions = {},
): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    if (Capacitor.isPluginAvailable("MochiImmersive")) {
      await immersivePlugin.setImmersive({
        enabled,
        background: options.background,
        lightIcons: options.lightIcons,
      });
      return true;
    }
  } catch {
    // Fall through to Capacitor's SystemBars plugin.
  }
  try {
    if (Capacitor.isPluginAvailable("SystemBars")) {
      if (enabled) await SystemBars.hide({ animation: "NONE" });
      else await SystemBars.show({ animation: "NONE" });
      return true;
    }
  } catch {}
  return false;
}

/** Keep the screen awake while a reader is visible on native devices. */
export async function setNativeKeepScreenOn(enabled: boolean): Promise<void> {
  if (!isNativeApp()) return;
  try {
    if (Capacitor.isPluginAvailable("MochiImmersive"))
      await immersivePlugin.setKeepScreenOn({ enabled });
  } catch {}
}

/** Subscribe to native hardware Back events forwarded by MainActivity. */
export function onHardwareBack(handler: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(HARDWARE_BACK_EVENT, handler);
  return () => window.removeEventListener(HARDWARE_BACK_EVENT, handler);
}

/** Update native system-bar icon style/colour when the app or reader surface changes. */
export async function setNativeBarStyle(options: {
  background?: string;
  lightIcons?: boolean;
}): Promise<void> {
  if (!isNativeApp()) return;
  try {
    if (Capacitor.isPluginAvailable("MochiImmersive")) {
      await immersivePlugin.setImmersive({
        enabled: false,
        background: options.background,
        lightIcons: options.lightIcons,
      });
      return;
    }
  } catch {}
  try {
    if (Capacitor.isPluginAvailable("SystemBars")) {
      const { SystemBarsStyle } = await import("@capacitor/core");
      await SystemBars.setStyle({
        style: options.lightIcons
          ? SystemBarsStyle.Light
          : SystemBarsStyle.Dark,
      });
    }
  } catch {}
}
