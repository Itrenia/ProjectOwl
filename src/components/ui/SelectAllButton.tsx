"use client";

import { tapLight } from "@/lib/haptics";

/**
 * "Select all" / "Unselect all" for a multi-person picker. Only touches `ids`
 * (the people on screen), so picks hidden by a search are kept.
 */
export default function SelectAllButton({
  ids,
  selected,
  onChange,
}: {
  ids: string[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  if (ids.length === 0) return null;
  const allOn = ids.every((id) => selected.includes(id));
  const toggleAll = () => {
    tapLight();
    onChange(allOn ? selected.filter((id) => !ids.includes(id)) : [...selected, ...ids.filter((id) => !selected.includes(id))]);
  };
  return (
    <button type="button" onClick={toggleAll} className="shrink-0 -my-2 min-h-[44px] px-1.5 text-[12.5px] font-bold underline underline-offset-2">
      {allOn ? "Unselect all" : "Select all"}
    </button>
  );
}
