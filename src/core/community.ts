import { hostedOrigin, isMobile } from "./platform";
export interface CommunitySession {
  user: { id: string; name: string };
  token: string;
  expires: number;
}
const storageKey = "mochi.forum.session";
export const sharedForum = () =>
  typeof window !== "undefined" &&
  !!hostedOrigin &&
  (!!window.mochiDesktop || isMobile()) &&
  localStorage.getItem("mochi.forum.local") !== "true";
export function communitySession(): CommunitySession | null {
  if (!sharedForum()) return null;
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    if (value?.expires > Date.now() && /^[a-f0-9]{64}$/.test(value.token))
      return value;
    if (value) sessionStorage.removeItem(storageKey);
    return null;
  } catch {
    return null;
  }
}
export function connectCommunity(value: CommunitySession | null) {
  if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
  else sessionStorage.removeItem(storageKey);
  window.dispatchEvent(new Event("mochi:community-session"));
}
export function communityRequest(path: string) {
  if (
    !sharedForum() ||
    !/^\/(?:discussions(?:\/change)?|forum(?:\/[\w-]+(?:\/(?:vote|report|replies))?)?|community\/settings|pair\/(?:redeem|logout))(?:\?|$)/.test(
      path,
    )
  )
    return;
  const token = path === "/pair/redeem" ? null : communitySession()?.token;
  return { origin: hostedOrigin, token };
}
