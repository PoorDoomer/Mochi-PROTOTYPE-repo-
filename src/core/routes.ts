const names: Record<string, [string, string]> = {
  "/title": ["Story details", "Title details"],
  "/": ["Home sweet home", "Home"],
  "/explore": ["Discover your next favorite", "Discover"],
  "/search": ["Search your worlds", "Search"],
  "/manga": ["Your manga corner", "Read manga"],
  "/library": ["Your little collection", "My library"],
  "/history": ["Everything you opened, newest first", "History"],
  "/community": ["The community corner", "Community"],
  "/workbench": ["Tools for your collection", "Library tools"],
  "/sources": ["Connect your worlds", "Sources & addons"],
  "/downloads": ["Your offline companions", "Offline downloads"],
  "/statistics": ["Your story over time", "Reading history"],
  "/appearance": ["Make yourself at home", "Make it yours"],
  "/accounts": ["Your Mochi account", "Account"],
  "/about": ["About, privacy & contact", "About"],
  "/admin": ["Owner dashboard", "Admin dashboard"],
  "/guide": ["Your little guide", "User guide"],
  "/developers": ["The developer garden", "Developers"],
  "/dev": ["The developer garden", "Developers"],
  "/local-auth": ["A cozy hello", "Sign in"],
  "/auth/signin": ["A cozy hello", "Sign in"],
  "/auth/signout": ["Signing out", "Sign out"],
};
export function routeInfo(path: string) {
  const group = path.startsWith("/title/")
    ? "/title"
    : path.startsWith("/manga/")
      ? "/manga"
      : path.startsWith("/search/")
        ? "/search"
        : path;
  const [title, label] =
    names[group] ||
    (path.startsWith("/read/")
      ? ["Your reading corner", "Reader"]
      : ["An uncharted path", "Unknown page"]);
  return { title, label, group };
}
