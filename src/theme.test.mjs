// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import postcss from "postcss";

const bootstrap = readFileSync(new URL("../public/theme-init.js", import.meta.url), "utf8");
function setup({ stored = null, dark = false, blocked = false } = {}) {
  const attributes = new Map(), storage = new Map(stored ? [["quartermaster:theme", stored]] : []);
  const window = new EventTarget();
  const media = new EventTarget(); media.matches = dark;
  window.matchMedia = () => media;
  let meta;
  const document = {
    documentElement: { setAttribute: (key, value) => attributes.set(key, value), removeAttribute: (key) => attributes.delete(key) },
    querySelector: (selector) => selector.startsWith("meta") ? ({ setAttribute: (_, value) => { meta = value; } }) : null,
  };
  const localStorage = {
    getItem: (key) => { if (blocked) throw new Error("blocked"); return storage.get(key); },
    setItem: (key, value) => { if (blocked) throw new Error("blocked"); storage.set(key, value); },
    removeItem: (key) => { if (blocked) throw new Error("blocked"); storage.delete(key); },
  };
  runInNewContext(bootstrap, { window, document, localStorage, Event });
  return { window, media, storage, attributes, controller: window.quartermasterTheme, meta: () => meta };
}
function luminance(hex) {
  const channels = hex.replace("#", "").match(/../g).map((part) => parseInt(part, 16) / 255)
    .map((value) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
}
function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }

describe("theme bootstrap", () => {
  it("follows the device without persisting an implicit choice", () => {
    const env = setup({ dark: true });
    expect(env.controller.getPreference()).toBe("system");
    expect(env.attributes.has("data-theme")).toBe(false);
    expect(env.storage.size).toBe(0);
    expect(env.meta()).toBe("#1d1a2f");
    env.media.matches = false; env.media.dispatchEvent(new Event("change"));
    expect(env.meta()).toBe("#ededed");
  });
  it("restores an explicit override synchronously and ignores OS changes until reset", () => {
    const env = setup({ stored: "light", dark: true });
    expect(env.attributes.get("data-theme")).toBe("light");
    expect(env.meta()).toBe("#ededed");
    env.media.dispatchEvent(new Event("change"));
    expect(env.attributes.get("data-theme")).toBe("light");
    env.controller.setPreference("dark");
    expect(env.storage.get("quartermaster:theme")).toBe("dark");
    env.controller.setPreference("system");
    expect(env.attributes.has("data-theme")).toBe(false);
    expect(env.storage.size).toBe(0);
  });
  it("handles unavailable storage and invalid stored values", () => {
    expect(setup({ stored: "unexpected" }).controller.getPreference()).toBe("system");
    const env = setup({ blocked: true });
    expect(() => env.controller.setPreference("dark")).not.toThrow();
    expect(env.attributes.get("data-theme")).toBe("dark");
  });
  it("synchronizes tabs and cleans up subscribers", () => {
    const env = setup(); let notifications = 0;
    const unsubscribe = env.controller.subscribe(() => { notifications++; });
    const change = new Event("storage"); change.key = "quartermaster:theme"; change.newValue = "dark";
    env.window.dispatchEvent(change);
    expect(env.controller.getPreference()).toBe("dark");
    expect(notifications).toBe(1);
    unsubscribe(); env.controller.setPreference("light");
    expect(notifications).toBe(1);
    const clear = new Event("storage"); clear.key = null; clear.newValue = null;
    env.window.dispatchEvent(clear);
    expect(env.controller.getPreference()).toBe("system");
  });
  it("is a blocking head script ahead of font preloads and the app entry", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const start = html.indexOf('<script src="/theme-init.js"></script>');
    expect(start).toBeGreaterThan(0);
    expect(start).toBeLessThan(html.indexOf('rel="preload"'));
    expect(start).toBeLessThan(html.indexOf("<body>"));
  });
});

describe("semantic palette and typography", () => {
  const tokens = postcss.parse(readFileSync(new URL("./theme.css", import.meta.url), "utf8"));
  const rules = tokens.nodes.filter((node) => node.type === "rule");
  const theme = (selector) => Object.fromEntries(rules.find((node) => node.selector === selector).nodes.map((node) => [node.prop, node.value]));
  const light = theme(":root"), dark = theme(':root[data-theme="dark"]');
  it("keeps exact requested tokens, with identical system-dark and override palettes", () => {
    const names = ["bg", "bg-alt", "surface", "surface-strong", "text", "muted", "line", "accent", "accent-hover", "secondary", "note-text", "button-text", "button-ghost"];
    const expectedLight = ["#ededed", "#e3e0dc", "#f8f8f8", "#f4e7db", "#000000", "#505050", "#ccc5bf", "#c20f0f", "#990b0b", "#db7a1f", "#505050", "#ffffff", "#ecd9c8"];
    const expectedDark = ["#1d1a2f", "#211c33", "#272239", "#332843", "#f3eef9", "#beb4cf", "#413650", "#8bd450", "#a1e16d", "#965fd4", "#ded3ed", "#1d1a2f", "#332843"];
    expect(names.map((name) => light[`--${name}`])).toEqual(expectedLight);
    expect(names.map((name) => dark[`--${name}`])).toEqual(expectedDark);
    const systemDark = tokens.nodes.find((node) => node.name === "media").nodes[0];
    expect(Object.fromEntries(systemDark.nodes.map((node) => [node.prop, node.value]))).toEqual(dark);
  });
  it("meets 4.5:1 for text/links and button labels; 3:1 for focus on every UI surface", () => {
    for (const palette of [light, dark]) {
      for (const background of ["--bg", "--bg-alt", "--surface", "--surface-strong", "--button-ghost"]) {
        for (const foreground of ["--text", "--muted", "--note-text", "--accent", "--accent-hover"])
          expect(contrast(palette[foreground], palette[background]), `${foreground} on ${background}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette["--accent"], palette[background])).toBeGreaterThanOrEqual(3);
      }
      for (const background of ["--accent", "--accent-hover"])
        expect(contrast(palette["--button-text"], palette[background])).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("uses local WOFF2 fonts, Black display headings and variable body weights with swap", () => {
    const fonts = tokens.nodes.filter((node) => node.name === "font-face");
    expect(fonts).toHaveLength(4);
    for (const font of fonts) {
      const values = Object.fromEntries(font.nodes.map((node) => [node.prop, node.value]));
      expect(values["font-display"]).toBe("swap");
      expect(values["font-weight"]).toBe(values["font-family"].includes("Display") ? "900" : "100 900");
      const path = values.src.match(/url\("([^\"]+)"\)/)[1];
      const bytes = readFileSync(new URL(`../public${path}`, import.meta.url));
      expect(bytes.subarray(0, 4).toString()).toBe("wOF2");
    }
  });
  it("keeps component CSS free of fixed colour literals and legacy fonts", () => {
    const styles = ["styles", "workspace", "inventory", "painting-workspace"].map(name => readFileSync(new URL(`./${name}.css`, import.meta.url), "utf8")).join("\n");
    expect(styles).not.toMatch(/#[\da-f]{3,8}\b|rgba?\(|Georgia|Inter,/i);
    expect(styles).toContain("outline: 2px solid var(--focus-ring)");
  });
});
