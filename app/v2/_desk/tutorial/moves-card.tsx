"use client";

import { useEffect, useMemo, useRef } from "react";

import { refKey } from "@/app/lib/v2/mind/parse";
import type { MindScreenData } from "@/app/lib/v2/mind/types";
import { SAMPLE_BUS_IDEA, SAMPLE_MIND_REGIONS, SAMPLE_SHORT_FILM } from "@/app/lib/v2/fixtures/sample-mind";

import { useMind, type MindSaid } from "../../_components/mind/context";
import { useMindSetView } from "../../_components/mind/use-mind-board";
import { useDeskDataMaybe } from "../desk-data-provider";
import { MOVES_COPY, fill } from "./copy";
import { stepOf } from "./moves";
import { openPractice, useOwnDesk } from "./practice-store";
import { holdOwnDesk, onMovesSaid, useMoves } from "./store";

/** Where the card looks for what a step is about: the practice board it is on, else the desk. */
function boardOf(card: HTMLElement | null): ParentNode {
  return card?.closest("[data-mind-practice]") ?? document;
}

/**
 * The three moves: offered once on the first visit to the Mind ("Show me" /
 * "Not now"), then one step at a time, each finished by the Mind's own event
 * whichever path made it (moves.ts). Replayed from the rail's ?. Skip counts as
 * done.
 *
 * It sits over the workspace's corner and never inside a pane, so it moves no
 * frame and takes no focus by itself: only a press inside it moves the focus,
 * and then to the card, so the keyboard is not dropped when a button goes.
 *
 * Drawn only once the browser has said what it saw (`ready`), and only while
 * the Mind is on screen, so the server's HTML never carries it.
 *
 * WHAT IS SAID GOES THROUGH THE MIND'S PROVIDER (`say`), to the desk's one
 * live region; the card itself is never a live region. A finished step is said
 * just after the Mind's own sentence for the same change ("Moved Short film to
 * making."), and joined to it, so neither drowns the other. Skip says so too.
 *
 * ON A DESK OF THE PERSON'S OWN (`useOwnDesk`) there is no Short film, so the
 * card on the desk only makes the offer, and the steps run on the practice
 * board (practice.tsx), which draws this same card with `practice`.
 */
export function MovesCard({
  mindShown,
  phone,
  practice,
}: {
  mindShown: boolean;
  phone: boolean;
  /** Set by the practice board: the board the steps are about, and how to leave it. */
  practice?: { data: MindScreenData; leave(): void };
}) {
  const { ready, state, dispatch } = useMoves();
  const { said, say } = useMind();
  const card = useRef<HTMLElement>(null);
  const lastSaid = useRef<MindSaid | null>(null);
  const own = useOwnDesk() && practice === undefined;
  const deskMind = useDeskDataMaybe()?.mind ?? null;
  const mind = practice?.data ?? deskMind;
  const board = useMindSetView(mind);
  const onSample = mind?.sample === true;
  useEffect(() => (own ? holdOwnDesk() : undefined), [own]);
  // Replayed after Short film was placed: move 1 asks for any filing instead.
  const filmPlaced =
    board !== null && board.cards.some((c) => c.ref.kind === "concern" && c.ref.path === SAMPLE_SHORT_FILM);
  // Move 2 names Short film and the idea only while both are cards of their own.
  const pileReady =
    board === null ||
    (board.cards.some((c) => c.pile === undefined && c.ref.kind === "concern" && c.ref.path === SAMPLE_SHORT_FILM) &&
      board.cards.some((c) => c.pile === undefined && refKey(c.ref) === refKey(SAMPLE_BUS_IDEA)));
  const step = stepOf(state);
  const running = practice !== undefined || (!own && state.at !== null);
  // What the step on screen is about, outlined on the board (the sample only):
  // the thing to move and where it goes, or the Undo button.
  const targets = useMemo(() => {
    if (!onSample || step === null || board === null) return [] as string[];
    const filmKey = refKey({ kind: "concern", path: SAMPLE_SHORT_FILM });
    const film = board.cards.find((c) => c.ref.kind === "concern" && c.ref.path === SAMPLE_SHORT_FILM);
    if (step === "file") {
      if (filmPlaced) return [];
      return [`[data-mind-tray-item="${filmKey}"]`, `[data-mind-region="${SAMPLE_MIND_REGIONS.making}"]`];
    }
    if (step === "pile") {
      if (!pileReady) return [];
      const idea = board.cards.find((c) => refKey(c.ref) === refKey(SAMPLE_BUS_IDEA));
      return [idea, film].filter((c) => c !== undefined).map((c) => `[data-mind-card="${c.id}"]`);
    }
    return ["[data-mind-undo]"];
  }, [onSample, step, board, filmPlaced, pileReady]);
  useEffect(() => {
    if (!ready || !running || targets.length === 0) return undefined;
    const marked: Element[] = [];
    for (const selector of targets) {
      for (const el of boardOf(card.current).querySelectorAll(selector)) {
        el.setAttribute("data-moves-target", "");
        marked.push(el);
      }
    }
    return () => {
      for (const el of marked) el.removeAttribute("data-moves-target");
    };
  }, [ready, running, targets]);
  // On the practice board the next thing is brought into sight by itself: on a
  // phone the tray can be under the fold. The person's own desk is never scrolled.
  const practicing = practice !== undefined;
  useEffect(() => {
    if (!practicing || targets.length === 0) return undefined;
    const frame = window.requestAnimationFrame(() => {
      boardOf(card.current).querySelector(targets[0])?.scrollIntoView?.({ block: "nearest" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [practicing, targets]);
  useEffect(() => {
    lastSaid.current = said ?? null;
  }, [said]);
  useEffect(() => {
    // The practice board's own card says the steps of a desk of the person's own.
    if (say === undefined || own) return undefined;
    const timers = new Set<number>();
    const stop = onMovesSaid((text) => {
      // The step finishes inside the Mind's change, before the Mind says its
      // own sentence for it: wait for that, then say both as one.
      const before = lastSaid.current;
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        const now = lastSaid.current;
        say(now !== null && now !== before ? `${now.text} ${text}` : text);
      }, 0);
      timers.add(timer);
    });
    return () => {
      stop();
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [say, own]);
  if (!ready) return null;
  // The offer waits for the Mind; a replay asked for from ? shows wherever.
  if (!running && (state.seen || !mindShown)) return null;

  // The pressed button is gone after Show me: the card keeps the focus.
  const showMe = () => {
    if (own) {
      openPractice();
      return;
    }
    dispatch({ type: "show" });
    window.requestAnimationFrame(() => card.current?.focus());
  };

  // The step's own control: a card, the tray item's Place in..., or Undo.
  const goTo = () => {
    const target = boardOf(card.current).querySelector<HTMLElement>(targets[0]);
    if (target === null) return;
    const control = target.matches("button, [tabindex]") ? target : target.querySelector<HTMLElement>("button");
    target.scrollIntoView?.({ block: "nearest" });
    control?.focus();
  };

  const words =
    step === null
      ? null
      : step === "file" && filmPlaced
        ? MOVES_COPY.fileAgain
        : step === "pile" && !pileReady
          ? MOVES_COPY.pileAny
          : MOVES_COPY.steps[step];
  return (
    <section
      ref={card}
      className="v2-moves"
      aria-labelledby="v2-moves-title"
      tabIndex={-1}
      data-step={step ?? (running ? "closing" : "offer")}
    >
      <h2 id="v2-moves-title" className="v2-moves-title">
        {step === null ? MOVES_COPY.title : fill(MOVES_COPY.counter, { n: (state.at as number) + 1 })}
      </h2>
      {!running && (
        <>
          <p className="v2-moves-line">{own ? MOVES_COPY.offerOwn : MOVES_COPY.offer}</p>
          <div className="v2-moves-actions">
            <button type="button" className="v2-moves-primary" onClick={showMe}>
              {MOVES_COPY.showMe}
            </button>
            <button type="button" onClick={() => dispatch({ type: "notNow" })}>
              {MOVES_COPY.notNow}
            </button>
          </div>
        </>
      )}
      {step !== null && (
        <>
          <p className="v2-moves-line">{phone ? words?.phone : words?.wide}</p>
          {/* The keyboard's way, never on the phone, where it has no keys. */}
          {phone ? null : <p className="v2-moves-other">{words?.other}</p>}
          <ol className="v2-moves-dots" aria-hidden="true">
            {[0, 1, 2].map((index) => (
              <li key={index} data-state={index < (state.at as number) ? "done" : index === state.at ? "now" : "later"} />
            ))}
          </ol>
          <div className="v2-moves-actions">
            {targets.length > 0 && (
              <button type="button" onClick={goTo}>
                {MOVES_COPY.goTo}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (practice !== undefined) {
                  practice.leave();
                  return;
                }
                dispatch({ type: "skip" });
                say?.(MOVES_COPY.skipped);
              }}
            >
              {MOVES_COPY.skip}
            </button>
          </div>
        </>
      )}
      {running && step === null && (
        <>
          <p className="v2-moves-line">{practice === undefined ? MOVES_COPY.closing : MOVES_COPY.closingOwn}</p>
          <div className="v2-moves-actions">
            <button
              type="button"
              className="v2-moves-primary"
              onClick={() => (practice === undefined ? dispatch({ type: "close" }) : practice.leave())}
            >
              {practice === undefined ? MOVES_COPY.close : MOVES_COPY.closeOwn}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
