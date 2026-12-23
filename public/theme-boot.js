// Apply the saved theme and reader surface before the first paint so
// dark/midnight users never see a light flash or pink veil.
(function () {
  var root = document.documentElement;
  var prefs = {};
  try {
    prefs =
      JSON.parse(localStorage.getItem("mochi.preferences") || "{}") || {};
  } catch (_) {}
  var theme =
    ["sakura", "matcha", "lavender", "midnight"].indexOf(prefs.theme) >= 0
      ? prefs.theme
      : "sakura";
  var themeBg = {
    sakura: "#fcfafb",
    matcha: "#fafbf7",
    lavender: "#faf9fd",
    midnight: "#24222c",
  }[theme];
  root.dataset.theme = theme;
  if (prefs.reducedMotion) root.dataset.motion = "reduced";
  if (
    typeof prefs.fontSize === "number" &&
    prefs.fontSize >= 12 &&
    prefs.fontSize <= 24
  )
    root.style.fontSize = prefs.fontSize + "px";
  if (/^#[a-f0-9]{6}$/i.test(prefs.accent || ""))
    root.style.setProperty("--custom-accent", prefs.accent);
  if (
    typeof prefs.roundness === "number" &&
    prefs.roundness >= 0 &&
    prefs.roundness <= 40
  )
    root.style.setProperty("--custom-radius", prefs.roundness + "px");
  if (prefs.language) {
    root.lang = prefs.language;
    if (prefs.language === "ar") root.dir = "rtl";
  }
  root.style.colorScheme = theme === "midnight" ? "dark" : "light";
  root.style.background = themeBg;
  var meta = document.getElementById("theme-color");
  if (meta) meta.setAttribute("content", themeBg);
  if (/^\/read\/manga\//.test(location.pathname)) {
    var savedReader = {};
    try {
      savedReader =
        JSON.parse(localStorage.getItem("mochi.manga.reader") || "{}") || {};
    } catch (_) {}
    var readerSurface = savedReader.background === "paper" ? "paper" : "ink";
    root.dataset.readerSurface = readerSurface;
    root.style.background =
      readerSurface === "paper" ? "#f2ede5" : "#0f0e13";
    if (meta)
      meta.setAttribute(
        "content",
        readerSurface === "paper" ? "#f2ede5" : "#0f0e13",
      );
  } else if (/^\/read\//.test(location.pathname)) {
    root.dataset.readerSurface = "paper";
    root.style.background = "#f5efe7";
  }
})();
