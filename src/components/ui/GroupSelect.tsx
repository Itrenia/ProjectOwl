"use client";

import { useState } from "react";
import { CheckIcon, ChevronDown, ChevronUp } from "./icons";
import { GroupAvatar, Menu, groupTone } from "./kit";

export type GroupOption = { id: string; name: string; displayOrder?: number | null };

/**
 * The design's group dropdown. `variant` picks the trigger:
 *  - "field": 52px field with tile + name (composer, record payment)
 *  - "plain": compact field showing just the name (Home's "Group Selected")
 *  - "bar":   full-width row with a larger tile (Home's leaderboard)
 *  - "inline": borderless label + name (ItreAI header)
 * `allLabel` adds an "All" row at the top, selected when value is "".
 */
export default function GroupSelect({
  groups,
  value,
  onChange,
  variant = "field",
  allLabel,
  placeholder = "Select Group",
  disabled = false,
  needed = false,
  menuClassName = "left-0 top-[calc(100%+6px)] w-[250px]",
}: {
  groups: GroupOption[];
  value: string;
  onChange: (id: string) => void;
  variant?: "field" | "plain" | "bar" | "inline";
  allLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Required and still empty: dashed outline on the "field" trigger. */
  needed?: boolean;
  menuClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = groups.find((g) => g.id === value);
  const Chevron = open ? ChevronUp : ChevronDown;

  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
  };

  const row = (id: string, name: string, tone: string) => {
    const active = id === value;
    return (
      <button
        key={id || "all"}
        type="button"
        onClick={() => pick(id)}
        className={`w-full flex items-center gap-3 px-2 h-[44px] rounded-[12px] text-left ${active && allLabel ? "ds-row-selected" : ""}`}
      >
        {id ? (
          <GroupAvatar name={name} tone={tone} size={28} />
        ) : (
          <span className="w-7 h-7 rounded-[8px] border border-[var(--ds-field-stroke)] bg-white text-[12px] font-bold flex items-center justify-center text-[#1f1f1f]">A</span>
        )}
        <span className={`flex-1 text-[14px] ${active && allLabel ? "font-bold" : ""}`}>{name}</span>
        {active && allLabel && <CheckIcon size={16} strokeWidth={2.2} />}
      </button>
    );
  };

  let trigger;
  if (variant === "plain") {
    trigger = (
      <span className="ds-field !min-h-[36px] !h-9 !rounded-[12px] !px-3 !text-[14px] flex items-center justify-between">
        {selected?.name ?? allLabel ?? placeholder}
        <Chevron size={16} strokeWidth={2.2} />
      </span>
    );
  } else if (variant === "bar") {
    trigger = (
      <span className="ds-field !rounded-[16px] !px-2 flex items-center gap-3 !min-h-[52px]">
        {selected && <GroupAvatar name={selected.name} tone={groupTone(selected)} size={36} />}
        <span className="flex-1 text-left text-[14px]">{selected?.name ?? placeholder}</span>
        <Chevron size={18} strokeWidth={2.2} />
      </span>
    );
  } else if (variant === "inline") {
    trigger = (
      <span className="flex items-center gap-3">
        {selected && <GroupAvatar name={selected.name} tone={groupTone(selected)} size={30} />}
        <span className="text-left">
          <span className="block text-[10px] text-[var(--ds-muted)]">Group</span>
          <span className="block text-[14px] font-bold leading-tight">{selected?.name ?? placeholder}</span>
        </span>
        {!disabled && <Chevron size={16} strokeWidth={2.2} />}
      </span>
    );
  } else {
    trigger = (
      <span className={`ds-field !px-2.5 flex items-center gap-2.5 ${needed && !selected ? "ds-needs" : ""}`} data-open={open}>
        {selected ? (
          <GroupAvatar name={selected.name} tone={groupTone(selected)} size={32} />
        ) : (
          <span className="w-8 h-8 rounded-[9px] bg-[rgb(31_31_31/0.08)] flex items-center justify-center text-[13px] font-bold text-[var(--ds-muted)]">?</span>
        )}
        <span className={`flex-1 text-left text-[13px] truncate ${selected ? "font-bold" : "text-[var(--ds-muted)]"}`}>
          {selected?.name ?? placeholder}
        </span>
        {!disabled && <Chevron size={18} strokeWidth={2} />}
      </span>
    );
  }

  return (
    <div className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="w-full block"
      >
        {trigger}
      </button>
      <Menu open={open} onClose={() => setOpen(false)} className={menuClassName}>
        {allLabel !== undefined && row("", allLabel, "")}
        {groups.map((g) => row(g.id, g.name, groupTone(g)))}
        {groups.length === 0 && <p className="px-3 py-2 text-[13px] text-[var(--ds-muted)]">No groups yet</p>}
      </Menu>
    </div>
  );
}
