import { Capacitor, registerPlugin } from "@capacitor/core";

export type NativeImmersiveOptions = {
  enabled: boolean;
  lightBars?: boolean;
  backgroundColor?: string;
};

export type NativeImmersiveState = {
  immersive: boolean;
  lightBars: boolean;
  keepScreenOn: boolean;
  backIntercept: boolean;
  sdkInt: number;
  barsVisible: boolean;
  backgroundColor: string | null;
};

export type NativeBackEvent = { id: number };

interface MochiImmersivePlugin {
  setImmersive(options: NativeImmersiveOptions): Promise<NativeImmersiveState>;
  setKeepScreenOn(options: { enabled: boolean }): Promise<NativeImmersiveState>;
  setBackIntercept(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
  resolveBack(options?: { handled?: boolean }): Promise<void>;
  getState(): Promise<NativeImmersiveState>;
  reset(): Promise<NativeImmersiveState>;
  addListener(
    eventName: "backButton",
    listener: (event: NativeBackEvent) => void,
  ): Promise<{ remove: () => Promise<void> | void }>;
}

const plugin = registerPlugin<MochiImmersivePlugin>("MochiImmersive");

/** True only on Android native builds where the MochiImmersive plugin exists. */
export function isNativeImmersive(): boolean {
  try {
    return (
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === "android" &&
      Capacitor.isPluginAvailable("MochiImmersive")
    );
  } catch {
    return false;
  }
}

export async function setNativeImmersive(
  options: NativeImmersiveOptions,
): Promise<NativeImmersiveState | undefined> {
  if (!isNativeImmersive()) return undefined;
  try {
    return await plugin.setImmersive(options);
  } catch {
    return undefined;
  }
}

export async function setNativeKeepScreenOn(
  enabled: boolean,
): Promise<NativeImmersiveState | undefined> {
  if (!isNativeImmersive()) return undefined;
  try {
    return await plugin.setKeepScreenOn({ enabled });
  } catch {
    return undefined;
  }
}

export async function setNativeBackIntercept(
  enabled: boolean,
): Promise<{ enabled: boolean } | undefined> {
  if (!isNativeImmersive()) return undefined;
  try {
    return await plugin.setBackIntercept({ enabled });
  } catch {
    return undefined;
  }
}

export async function resolveNativeBack(handled: boolean): Promise<void> {
  if (!isNativeImmersive()) return;
  try {
    await plugin.resolveBack({ handled });
  } catch {}
}

export async function resetNativeImmersive(): Promise<void> {
  if (!isNativeImmersive()) return;
  try {
    await plugin.reset();
  } catch {}
}

/**
 * Subscribes to hardware Back events on Android native. Resolves to a cleanup
 * function; on web/iOS it resolves to a no-op.
 */
export async function onNativeBack(
  handler: (event: NativeBackEvent) => void,
): Promise<() => void> {
  if (!isNativeImmersive()) return () => {};
  try {
    const handle = await plugin.addListener("backButton", (event) => {
      try {
        handler(event);
      } catch {}
    });
    let removed = false;
    return () => {
      if (removed) return;
      removed = true;
      try {
        void Promise.resolve(handle.remove()).catch(() => {});
      } catch {}
    };
  } catch {
    return () => {};
  }
}

export async function getNativeImmersiveState(): Promise<
  NativeImmersiveState | undefined
> {
  if (!isNativeImmersive()) return undefined;
  try {
    return await plugin.getState();
  } catch {
    return undefined;
  }
}
