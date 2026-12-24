import type { CatalogItem } from "../types";

export interface CatalogSelection { id?: string; text: string }

export function CatalogField({ label, options, value, onChange }: {
  label: string; options: CatalogItem[]; value: CatalogSelection; onChange: (value: CatalogSelection) => void;
}) {
  return <div className="field catalog-field">
    <label className="field"><span>{label}</span><select value={value.id ?? (value.text ? "__custom" : "")} onChange={(event) => {
      if (event.target.value === "__custom") { onChange({ text: value.text || " " }); return; }
      const item = options.find((candidate) => candidate.id === event.target.value);
      onChange({ id: item?.id, text: item?.value ?? "" });
    }}>
      <option value="">Choose…</option>
      {options.map((item) => <option key={item.id} value={item.id}>{item.value}{options.filter((candidate) => candidate.value === item.value).length > 1 ? ` · ${item.id}` : ""}</option>)}
      <option value="__custom">Custom text</option>
    </select></label>
    {!value.id && Boolean(value.text) && <>
      <input aria-label={`Custom ${label.toLowerCase()}`} value={value.text === " " ? "" : value.text} maxLength={500} onChange={(event) => onChange({ text: event.target.value || " " })} placeholder="Enter a value" />
      <small>New values join the catalog on save. Ambiguous names stay unlinked.</small>
    </>}
  </div>;
}
