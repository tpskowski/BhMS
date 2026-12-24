import { findPaintColorReference, paintDisplayColor, paintSwatchStyle } from "../paint-colors";
import type { Paint } from "../types";

export function PaintSwatch({ paint, companyName, small = false }: { paint?: Paint; companyName?: string; small?: boolean }) {
  const color = paint ? paintDisplayColor(paint, companyName) : undefined;
  return <span
    className={`paint-swatch${small ? " paint-swatch-small" : ""}${color?.hex ? "" : " paint-swatch-empty"}`}
    style={paintSwatchStyle(color?.hex, color?.faces)}
    title={color?.label ?? "No paint selected"}
    role="img" aria-label={color?.label ?? "No paint selected"}
  />;
}

export function PaintSecondaryName({ paint, companyName }: { paint: Paint; companyName?: string }) {
  const reference = findPaintColorReference(paint, companyName);
  return reference?.secondaryName ? <small className="paint-secondary-name">{reference.secondaryName}</small> : null;
}
