"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";

import { MindProvider, useMind } from "../../_components/mind/context";
import { MindBoardView } from "../../_components/mind/mind-pane";
import { frameId } from "../pane-frame";
import { MOVES_COPY, PRACTICE_COPY } from "./copy";
import { MovesCard } from "./moves-card";
import { stepOf } from "./moves";
import { PRACTICE_NOW, practiceMind } from "./practice-mind";
import { clearPractice, closePractice, holdPractice, practiceOpener, usePracticeOpen } from "./practice-store";
import { useMoves } from "./store";

/**
 * The practice board: the three moves on a few invented things, over the desk,
 * for a desk with the person's own things on it. The Mind here is the real one
 * (MindBoardView) on its own data and its own storage key, so what is learned is
 * exactly what the board does, and nothing of the person's is touched.
 */
export function Practice({ phone }: { phone: boolean }) {
  const open = usePracticeOpen();
  if (!open || typeof document === "undefined") return null;
  const host = document.querySelector("[data-v2-root]") ?? document.body;
  return createPortal(<PracticeBoard phone={phone} />, host);
}

function visible(element: HTMLElement | null | undefined): element is HTMLElement {
  return element != null && element.isConnected && element.closest("[inert], [hidden]") === null;
}

/** Where the keyboard goes when the board closes: what opened it, else the Mind, else a ? on screen. */
function giveFocusBack(): void {
  const from = practiceOpener();
  if (visible(from) && from !== document.body) {
    from.focus();
    if (document.activeElement === from) return;
  }
  const mind = document.getElementById(frameId("mind"))?.querySelector<HTMLElement>(".v2-pane-body");
  if (visible(mind)) {
    mind.focus({ preventScroll: true });
    if (document.activeElement === mind) return;
  }
  for (const help of document.querySelectorAll<HTMLElement>(".v2-help-button")) {
    help.focus();
    if (document.activeElement === help) return;
  }
}

function PracticeBoard({ phone }: { phone: boolean }) {
  const { say } = useMind();
  const { state, dispatch } = useMoves();
  const data = useMemo(() => practiceMind(), []);
  const root = useRef<HTMLDivElement>(null);

  // The desk behind is held still while this is open, all but its one live
  // region, which goes on saying what the practice board does.
  useEffect(() => {
    const desk = document.querySelector(".v2-desk");
    const held = [...(desk?.children ?? [])].filter(
      (el) => !el.hasAttribute("inert") && !el.matches('[role="status"]') && el.querySelector('[role="status"]') === null,
    );
    for (const el of held) el.setAttribute("inert", "");
    root.current?.querySelector<HTMLElement>(".v2-moves")?.focus();
    const release = holdPractice();
    return () => {
      release();
      for (const el of held) el.removeAttribute("inert");
      clearPractice();
      giveFocusBack();
    };
  }, []);

  const closing = stepOf(state) === null;
  const leave = useCallback(() => {
    if (closing) dispatch({ type: "close" });
    else {
      dispatch({ type: "skip" });
      say?.(MOVES_COPY.skipped);
    }
    closePractice();
  }, [closing, dispatch, say]);

  // Esc belongs to the board first (a held card, a menu, a sheet, a field, the
  // focus). Read on the way down, before the board has put any of them away,
  // and on the window: after a mouse drag nothing here has the focus.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const busy = root.current?.querySelector(".v2-practice-board")?.querySelector(
        "[data-held], [data-dragging], [data-focused], [role='menu'], [role='dialog']",
      );
      if (busy != null || (event.target as Element | null)?.closest?.("input, textarea") != null) return;
      event.preventDefault();
      event.stopPropagation();
      leave();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [leave]);

  return (
    <div ref={root} className="v2-practice" data-mind-practice="">
      <div className="v2-practice-box" role="dialog" aria-labelledby="v2-practice-title">
        <header className="v2-practice-head">
          <h2 id="v2-practice-title">{PRACTICE_COPY.title}</h2>
          <p>{PRACTICE_COPY.line}</p>
        </header>
        <MindProvider>
          <Said onSaid={say} />
          <MovesCard mindShown phone={phone} practice={{ data, leave }} />
          <div className="v2-practice-board">
            <MindBoardView data={data} now={PRACTICE_NOW} />
          </div>
        </MindProvider>
      </div>
    </div>
  );
}

/** Hands what the practice board says to the desk's provider, and so to its one live region. */
function Said({ onSaid }: { onSaid?(text: string): void }) {
  const { said } = useMind();
  useEffect(() => {
    if (said != null) onSaid?.(said.text);
  }, [said, onSaid]);
  return null;
}
