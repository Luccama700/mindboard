"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";

import { parseMind } from "../../_components/mind/engine";
import { MIND_SAMPLE_STORAGE_KEY, UNDO_SUFFIX } from "../../_components/mind/use-mind-board";
import { WhereDidItGo } from "../old-page-links";
import { titleOf } from "../pane-frame";
import { ELSEWHERE, HELP_COPY, HINTS, PRACTICE_COPY } from "./copy";
import { openPractice, useOwnDesk } from "./practice-store";
import { useMoves } from "./store";

/** How the page is loaded again after a reset; a seam for tests. */
export const helpPage = {
  reload(): void {
    window.location.reload();
  },
};

/**
 * Puts the sample back as it started: the saved board goes, and the page is
 * loaded again, which is what redraws the Mind from the sample's own board
 * (the board's store and its Undo live inside the pane). A saved board of a
 * newer version is never removed (use-mind-board.ts): false, and nothing done.
 */
export function resetSample(): boolean {
  try {
    // Only the sample's own key: Reset sample can never touch the person's board.
    if (parseMind(window.localStorage.getItem(MIND_SAMPLE_STORAGE_KEY)).kind === "unknown") return false;
    window.localStorage.removeItem(MIND_SAMPLE_STORAGE_KEY);
    window.sessionStorage.removeItem(MIND_SAMPLE_STORAGE_KEY + UNDO_SUFFIX);
  } catch {
    return false;
  }
  helpPage.reload();
  return true;
}

/**
 * The ? (section 6, layer 5): always there, and pulled, never pushed. It opens
 * a panel with the three moves to replay, the hints (and a way to see them
 * again), the keys, and what's new. `elsewhere` adds the links to the old pages,
 * for where the rail's own Elsewhere group is not drawn. `sample` (the desk is
 * on the sample, whose Mind has its own starting board) adds Practice on the
 * sample, with Reset sample behind one confirming step. It is never offered on
 * a live account, where the board in this browser is the person's own.
 *
 * A disclosure, not a dialog: the panel follows the button, Esc closes it and
 * gives the focus back to the button, and nothing else on the page is held.
 */
export function HelpButton({
  where,
  elsewhere = false,
  sample = false,
}: {
  where: "rail" | "compact";
  elsewhere?: boolean;
  sample?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const { ready, state, dispatch } = useMoves();
  const own = useOwnDesk();
  const button = useRef<HTMLButtonElement>(null);
  const panelId = `v2-help-${useId().replace(/:/g, "")}`;

  const close = () => {
    setOpen(false);
    setAsking(false);
    button.current?.focus();
  };
  const onKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };

  return (
    <div className={`v2-help v2-help-${where}`} onKeyDown={onKey}>
      <button
        ref={button}
        type="button"
        className="v2-help-button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={HELP_COPY.buttonName}
        onClick={() => setOpen((was) => !was)}
      >
        <span aria-hidden="true">{HELP_COPY.button}</span>
      </button>
      <div id={panelId} className="v2-help-panel" hidden={!open}>
        <h2 className="v2-help-title">{HELP_COPY.title}</h2>
        <button
          type="button"
          className="v2-help-replay"
          onClick={() => {
            close();
            if (own) openPractice();
            else dispatch({ type: "show" });
          }}
        >
          {HELP_COPY.replay}
        </button>
        {own && <p className="v2-help-sample">{PRACTICE_COPY.help}</p>}

        {sample && (
          <>
            <h3>{HELP_COPY.sampleHead}</h3>
            <p className="v2-help-sample">{HELP_COPY.sampleLine}</p>
            {asking ? (
              <div className="v2-help-ask" role="group" aria-label={HELP_COPY.reset}>
                <p>{HELP_COPY.resetAsk}</p>
                <button type="button" onClick={() => resetSample()}>
                  {HELP_COPY.resetYes}
                </button>
                <button type="button" onClick={() => setAsking(false)}>
                  {HELP_COPY.resetNo}
                </button>
              </div>
            ) : (
              <button type="button" className="v2-help-reset" onClick={() => setAsking(true)}>
                {HELP_COPY.reset}
              </button>
            )}
          </>
        )}

        <h3>{HELP_COPY.hintsHead}</h3>
        <details className="v2-help-hints">
          <summary>{HELP_COPY.hintsList}</summary>
          <ul>
            {HINTS.map((hint) => (
              <li key={hint.id}>
                <b>{titleOf(hint.pane)}.</b> {hint.text}
              </li>
            ))}
          </ul>
        </details>
        {ready && state.hints.length > 0 && (
          <button type="button" onClick={() => dispatch({ type: "resetHints" })}>
            {HELP_COPY.hintsAgain}
          </button>
        )}

        <h3 className="v2-help-keys-head">{HELP_COPY.keysHead}</h3>
        <dl className="v2-help-keys">
          {HELP_COPY.keys.map(([key, what]) => (
            <div key={key}>
              <dt>
                <kbd>{key}</kbd>
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>

        <h3>{HELP_COPY.newHead}</h3>
        <ul className="v2-help-news">
          {HELP_COPY.news.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>

        {elsewhere && (
          <>
            <h3>{HELP_COPY.elsewhereHead}</h3>
            <ul className="v2-help-elsewhere">
              {ELSEWHERE.map((page) => (
                <li key={page.href}>
                  <a href={page.href}>{page.title}</a>
                </li>
              ))}
            </ul>
            <WhereDidItGo />
          </>
        )}

        <button type="button" className="v2-help-close" onClick={close}>
          {HELP_COPY.close}
        </button>
      </div>
    </div>
  );
}
