import { useState } from "react";
import { motion } from "framer-motion";
import { ChevronDown, ChevronRight, Layers } from "lucide-react";
import { categoryLabels, hobbyStatusLabels, statusOrder } from "../catalog";
import type { EntryStack } from "../entry-stacks";
import type { CollectionEntry, HobbyStatus } from "../types";
import { GameSystem } from "./ModelDetails";
import { formatQuantity } from "../quantity";

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function CollectionStackRows({ stack, wishlist, onEdit, onStatus }: {
  stack: EntryStack; wishlist: boolean; onEdit: (entry: CollectionEntry) => void;
  onStatus: (entry: CollectionEntry, status: HobbyStatus) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const entry = stack.entry;
  const multiple = stack.entries.length > 1;
  const totalModels = entry.quantity === "?" ? "?" : stack.quantity;
  const open = () => multiple ? setExpanded((value) => !value) : onEdit(entry);
  function statusControl(model: CollectionEntry) {
    return <label className={`status-dot inline-status status-${model.hobbyStatus}`}>
      {hobbyStatusLabels[model.hobbyStatus]}<ChevronDown size={14} />
      <select value={model.hobbyStatus} onChange={event => onStatus(model, event.target.value as HobbyStatus)}
        aria-label={`Status for ${model.name}${multiple ? " record " + (stack.entries.indexOf(model) + 1) : ""}`}>
        {statusOrder.map(value => <option key={value} value={value}>{hobbyStatusLabels[value]}</option>)}
      </select>
    </label>;
  }
  return <>
    <motion.tr layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} onDoubleClick={open}>
      <td data-label="Name"><button className="record-name" onClick={open}
        aria-label={multiple ? `${entry.name} ${stack.entries.length} records` : entry.name} aria-expanded={multiple ? expanded : undefined} aria-controls={multiple ? `stack-${stack.id}` : undefined}>
        <strong>{entry.name}{multiple && !wishlist && <small className="stack-count"><Layers size={13} />{stack.entries.length}</small>}</strong>
        <span className="maker">{entry.manufacturer || categoryLabels[entry.category]}</span>
        <span className="mobile-system">{[entry.gameSystem, entry.faction].filter(Boolean).join(" · ") || entry.manufacturer || categoryLabels[entry.category]}</span>
        {entry.boxedSet && <span className="boxed-set-label" title={`Boxed Set: ${entry.boxedSet}`}>Boxed Set: {entry.boxedSet}</span>}
      </button></td>
      <td data-label="System"><GameSystem name={entry.gameSystem} /></td>
      <td data-label="Faction">{entry.faction || <span className="muted">—</span>}</td>
      {wishlist && <td data-label="#" className="numeric-cell">{formatQuantity(stack.entries.length)}</td>}
      <td data-label={wishlist ? "Models" : "Quantity"} className="numeric-cell" title={entry.quantity === "?" ? "Unknown quantity; counts as 0 in statistics" : wishlist ? `${formatQuantity(entry.quantity)} models per item, ${formatQuantity(totalModels)} total` : undefined}>{wishlist ? `${formatQuantity(entry.quantity)}(${formatQuantity(totalModels)})` : formatQuantity(totalModels)}</td>
      <td data-label="Status">{wishlist ? <span className="wishlist-label">Wishlist</span> : multiple
        ? <span className={`status-dot status-${entry.hobbyStatus}`}>{hobbyStatusLabels[entry.hobbyStatus]}</span>
        : statusControl(entry)}
      </td>
      <td><button className="row-action" onClick={open} aria-label={multiple ? `${expanded ? "Collapse" : "Expand"} ${entry.name} records` : `Edit ${entry.name}`} aria-expanded={multiple ? expanded : undefined}>{expanded && multiple ? <ChevronDown size={18} /> : <ChevronRight size={18} />}</button></td>
    </motion.tr>
    {multiple && expanded && <tr className="stack-detail-row" id={`stack-${stack.id}`}><td colSpan={wishlist ? 7 : 6}>
      <div className="stack-details" aria-label={`Individual records for ${entry.name}`}>
        <p>Acquired: {stack.acquired} · Painted: {stack.painted}</p>
        {stack.entries.map((member, index) => <div className="stack-member" key={member.id}>
          <span><strong>Record {index + 1}</strong><small>{member.legacy ? `${member.legacy.sheet} · row ${member.legacy.row}` : "Manually added"}</small></span>
          <span>Acquired<strong>{member.acquiredAt || "—"}</strong></span>
          <span>Painted<strong>{member.paintedAt || "—"}</strong></span>
          <span>{wishlist ? "Models" : "Qty"} {formatQuantity(member.quantity)}<small>Unit Strength: {member.unitScore ?? "—"} · Paid: {member.paid === undefined ? "—" : currency.format(member.paid)}</small></span>
          {!wishlist && statusControl(member)}
          <button className="text-button" type="button" onClick={() => onEdit(member)} aria-label={`Edit ${entry.name} record ${index + 1}`}>Edit record</button>
        </div>)}
      </div>
    </td></tr>}
  </>;
}
