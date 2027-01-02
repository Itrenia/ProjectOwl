"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckIcon, SearchIcon } from "./ui/icons";
import { PersonAvatar, Sheet } from "./ui/kit";
import SelectAllButton from "./ui/SelectAllButton";

export type Person = { id: string; name: string };

/**
 * "Add Members" drawer: searchable checklist of people you know. Used from
 * New Group, a group's Settings tab and the Transactions filter. `exclude`
 * hides people already in the group; `initial` starts people ticked, and they
 * can all be unticked.
 */
export default function MemberPickerSheet({
  open,
  onClose,
  people,
  initial = [],
  exclude = [],
  onDone,
  busy = false,
}: {
  open: boolean;
  onClose: () => void;
  people: Person[];
  initial?: string[];
  exclude?: string[];
  onDone: (ids: string[]) => void;
  busy?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>(initial);

  useEffect(() => {
    if (open) {
      setPicked(initial);
      setQuery("");
    }
    // Reset only when the sheet opens, not on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return people
      .filter((p) => !exclude.includes(p.id))
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [people, exclude, query]);

  const toggle = (id: string) => setPicked((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const count = picked.length;
  const editing = initial.length > 0;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add Members"
      footer={
        <button type="button" disabled={busy || (count === 0 && !editing)} onClick={() => onDone(picked)} aria-label={editing ? "Done" : undefined} className="ds-btn ds-btn-primary w-full">
          {editing ? <CheckIcon size={24} strokeWidth={2.4} /> : count === 0 ? "Add Members" : `Add ${count} Member${count === 1 ? "" : "s"}`}
        </button>
      }
    >
      <label className="ds-field flex items-center gap-3 mb-3">
        <SearchIcon size={18} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search friends"
          className="flex-1 bg-transparent outline-none text-[14px] font-normal placeholder:text-[var(--ds-faint)]"
        />
      </label>
      {list.length > 0 && (
        <div className="flex items-center justify-between mb-2">
          <p className="text-[12px] text-[var(--ds-muted)]">{count} selected</p>
          <SelectAllButton ids={list.map((p) => p.id)} selected={picked} onChange={setPicked} />
        </div>
      )}
      <ul className="-mx-1.5 space-y-1">
        {list.map((p) => {
          const on = picked.includes(p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => toggle(p.id)}
                aria-pressed={on}
                className={`w-full flex items-center gap-3 px-2 h-[48px] rounded-[12px] ${on ? "ds-row-selected" : ""}`}
              >
                <PersonAvatar name={p.name} size={38} initials={2} />
                <span className={`flex-1 text-left text-[14px] ${on ? "font-bold" : ""}`}>{p.name}</span>
                <span
                  className="w-6 h-6 rounded-[6px] flex items-center justify-center"
                  style={on ? { background: "var(--ds-primary)", color: "var(--ds-on-primary)" } : { border: "1.5px solid var(--ds-disabled)", background: "var(--ds-field)" }}
                >
                  {on && <CheckIcon size={15} strokeWidth={2.6} />}
                </span>
              </button>
            </li>
          );
        })}
        {list.length === 0 && (
          <li className="text-center text-[13px] text-[var(--ds-muted)] py-8">
            {query ? "No one by that name." : "Everyone you know is already here. Share the invite link to add someone new."}
          </li>
        )}
      </ul>
    </Sheet>
  );
}
