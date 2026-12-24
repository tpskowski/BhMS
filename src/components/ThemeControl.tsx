import { Laptop, Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

type ThemePreference = "system" | "light" | "dark";
declare global {
  interface Window {
    quartermasterTheme?: {
      getPreference: () => ThemePreference;
      setPreference: (value: ThemePreference) => void;
      subscribe: (listener: () => void) => () => void;
    };
  }
}
const subscribe = (listener: () => void) => window.quartermasterTheme?.subscribe(listener) ?? (() => {});
const snapshot = () => window.quartermasterTheme?.getPreference() ?? "system";

export function ThemeControl({ compact = false }: { compact?: boolean } = {}) {
  const preference = useSyncExternalStore(subscribe, snapshot, () => "system" as const);
  const Icon = preference === "system" ? Laptop : preference === "dark" ? Moon : Sun;
  return <label className={compact ? "theme-compact" : "theme-control"} title={`Theme · ${preference}`}>
    {compact ? <Icon size={17} aria-hidden="true" /> : <span>Theme</span>}
    <select aria-label="Theme" value={preference} onChange={(event) => window.quartermasterTheme?.setPreference(event.target.value as ThemePreference)}>
      <option value="system">Use device setting</option><option value="light">Light</option><option value="dark">Dark</option>
    </select>
  </label>;
}
