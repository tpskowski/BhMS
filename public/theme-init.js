/* Blocking, same-origin bootstrap: run before styles/body to avoid a theme flash. */
(() => {
  const key = "quartermaster:theme";
  const valid = (value) => value === "light" || value === "dark" ? value : "system";
  const media = window.matchMedia?.("(prefers-color-scheme: dark)");
  let preference = "system";
  try { preference = valid(localStorage.getItem(key)); } catch { /* Storage may be unavailable. */ }

  function apply() {
    const root = document.documentElement;
    if (preference === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", preference);
    const dark = preference === "dark" || (preference === "system" && media?.matches);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#1d1a2f" : "#ededed");
    document.querySelector('link[rel="icon"]')?.setAttribute("href", dark ? "/favicon-dark.svg" : "/favicon.svg");
    window.dispatchEvent(new Event("quartermaster:theme-change"));
  }

  window.quartermasterTheme = Object.freeze({
    getPreference: () => preference,
    setPreference(value) {
      preference = valid(value);
      try {
        if (preference === "system") localStorage.removeItem(key);
        else localStorage.setItem(key, preference);
      } catch { /* Keep the choice for this document even if persistence is blocked. */ }
      apply();
    },
    subscribe(listener) {
      window.addEventListener("quartermaster:theme-change", listener);
      return () => window.removeEventListener("quartermaster:theme-change", listener);
    },
  });
  media?.addEventListener("change", apply);
  window.addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) {
      preference = valid(event.newValue);
      apply();
    }
  });
  apply();
})();
