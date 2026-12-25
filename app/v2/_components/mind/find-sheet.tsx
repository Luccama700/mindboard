"use client";

// "Not at this path. Moved?": the notes that answer to a missing card's name,
// with a field to try another. Choosing one points the card at it, and the card
// stays where it is. It looks only through the notes the desk was handed, and
// says so when it finds none.

import { useEffect, useRef, useState } from "react";

import { findNotes } from "@/app/lib/v2/mind/repoint";
import type { MindConcern, MindScreenData, MindSet } from "@/app/lib/v2/mind/types";

import { FIND_COPY } from "./copy";

export function FindSheet({
  name,
  set,
  data,
  secret,
  guardMs,
  onClose,
  onChoose,
}: {
  /** The missing card's last known name. */
  name: string;
  set: MindSet;
  data: MindScreenData;
  /** Notes room view hides: never offered, so never named. */
  secret(concern: MindConcern): boolean;
  /** How long taps are ignored after it opens, as in the other sheets. */
  guardMs: number;
  onClose(): void;
  onChoose(path: string): void;
}) {
  const [query, setQuery] = useState(name);
  const [armed, setArmed] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => setArmed(true), guardMs);
    // The best answer when there is one, else the field: a phone's keyboard
    // comes up only when there is something to type.
    sheet.current?.querySelector<HTMLElement>(".v2-mind-sheet-option, input")?.focus();
    return () => clearTimeout(timer);
  }, [guardMs]);

  const found = findNotes(set, data, query, 8, secret);

  return (
    <div ref={sheet} className="v2-mind-sheet" role="dialog" aria-label={FIND_COPY.title} data-mind-nodrag="" data-armed={armed ? "" : undefined}>
      <h3 className="v2-mind-region-name">{FIND_COPY.title}</h3>
      {found.length === 0 ? (
        <p className="v2-mind-empty">{FIND_COPY.none}</p>
      ) : (
        <ul>
          {found.map((concern) => (
            <li key={concern.path}>
              <button
                type="button"
                className="v2-mind-sheet-option"
                onClick={(event) => {
                  event.stopPropagation();
                  if (armed) onChoose(concern.path);
                }}
              >
                {concern.title} <span className="v2-mind-find-path">{concern.path}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="v2-mind-field">
        <input
          type="search"
          aria-label={FIND_COPY.field}
          value={query}
          maxLength={120}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            onClose();
          }}
        />
        <button
          type="button"
          className="v2-mind-button"
          onClick={(event) => {
            event.stopPropagation();
            if (armed) onClose();
          }}
        >
          {FIND_COPY.close}
        </button>
      </div>
    </div>
  );
}
