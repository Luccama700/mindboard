"use client";

// The reader: one note of the vault, opened from its card, over the desk.
//
// READ ONLY, and it says so. A [[link]] opens in the reader too, with a way
// back; anything else goes through the link to Brain. Pictures are named, not
// loaded: a note can hold anybody's address for one.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { noteHref } from "@/app/lib/brain/parse";
import { pathOfLink, type OpenedNote } from "@/app/lib/v2/mind/note";

import { nameOfPath } from "./faces";
import { LIVE_COPY, NOTE_WHY, movedTo } from "./live-copy";
import { useMindServer } from "./mind-server";

const PLUGINS = [remarkGfm];

export default function NoteReader({ path, onClose }: { path: string; onClose(): void }) {
  const { openMindNote } = useMindServer();
  /** The notes opened one from another; the last is on screen. */
  const [trail, setTrail] = useState<readonly string[]>([path]);
  const [tries, setTries] = useState(0);
  const asked = trail[trail.length - 1];
  const want = `${tries} ${trail.length} ${asked}`;
  const [answer, setAnswer] = useState<{ want: string; note: OpenedNote } | null>(null);
  const note = answer?.want === want ? answer.note : null;
  const box = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => close.current?.focus(), []);
  useEffect(() => {
    let left = false;
    openMindNote(asked)
      .catch((): OpenedNote => ({ ok: false, why: "failed" }))
      .then((note) => {
        if (left) return;
        setAnswer({ want, note });
        box.current?.scrollTo?.(0, 0);
      });
    return () => {
      left = true;
    };
  }, [asked, want, openMindNote]);

  const components: Components = {
    a: ({ href, children }) => {
      const to = pathOfLink(href);
      if (to !== null) {
        return (
          <button type="button" className="v2-note-link" onClick={() => setTrail((old) => [...old, to])}>
            {children}
          </button>
        );
      }
      if (href === undefined || !/^(https?:|mailto:)/i.test(href)) return <span>{children}</span>;
      return (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      );
    },
    img: ({ alt }) => <span className="v2-note-picture">{`[${LIVE_COPY.picture}${alt ? `: ${alt}` : ""}]`}</span>,
    table: ({ children }) => (
      <div className="v2-note-table">
        <table>{children}</table>
      </div>
    ),
  };

  const at = note?.ok === true ? note.path : asked;
  return createPortal(
    <div
      className="v2-note"
      role="dialog"
      aria-modal="true"
      aria-label={nameOfPath(at)}
      data-mind-reader=""
      // React hands these on to the board, which would undo on a "z".
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onClose();
        if (event.key !== "Tab") return;
        const stops = [...event.currentTarget.querySelectorAll<HTMLElement>("button, a[href], [tabindex='0']")];
        const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
        if (document.activeElement !== edge) return;
        event.preventDefault();
        (event.shiftKey ? stops[stops.length - 1] : stops[0])?.focus();
      }}
    >
      <div className="v2-note-page">
        <header className="v2-note-head">
          {trail.length > 1 ? (
            <button type="button" className="v2-mind-button" onClick={() => setTrail((old) => old.slice(0, -1))}>
              {LIVE_COPY.back}
            </button>
          ) : null}
          <h2 className="v2-note-title">{nameOfPath(at)}</h2>
          <button ref={close} type="button" className="v2-mind-button" onClick={onClose}>
            {LIVE_COPY.close}
          </button>
        </header>
        <div ref={box} className="v2-note-body" tabIndex={0}>
          {note === null ? <p role="status">{LIVE_COPY.loading}</p> : null}
          {note?.ok === false ? (
            <p role="alert">
              {NOTE_WHY[note.why]}{" "}
              {note.why === "failed" ? (
                <button type="button" className="v2-note-link" onClick={() => setTries((n) => n + 1)}>
                  {LIVE_COPY.again}
                </button>
              ) : null}
            </p>
          ) : null}
          {note?.ok === true ? (
            <>
              {note.moved ? <p className="v2-note-aside">{movedTo(note.path)}</p> : null}
              {note.markdown.trim() === "" ? <p>{LIVE_COPY.empty}</p> : null}
              <ReactMarkdown remarkPlugins={PLUGINS} components={components}>
                {note.markdown}
              </ReactMarkdown>
              {note.cut ? <p className="v2-note-aside">{LIVE_COPY.cut}</p> : null}
            </>
          ) : null}
        </div>
        <footer className="v2-note-foot">
          <span>{LIVE_COPY.readOnly}</span>
          <a href={noteHref(at)}>{LIVE_COPY.inBrain}</a>
        </footer>
      </div>
    </div>,
    document.querySelector("[data-v2-root]") ?? document.body,
  );
}
