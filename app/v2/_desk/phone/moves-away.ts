"use client";

import { useEffect, useRef } from "react";

import { MIND_EVENT } from "../../_components/mind/use-mind-board";
import { useMoves } from "../tutorial/store";

/**
 * On a phone the three moves take a row the board needs, so they go once they
 * have been used: a run left half way is not picked up again on the next visit,
 * and the offer goes as soon as the person changes the board without it. The ?
 * brings them back any time. On a big screen nothing changes.
 */
export function usePhoneMovesAway(phone: boolean): void {
  const { ready, state, dispatch } = useMoves();
  const looked = useRef(false);
  const left = state.seen && state.at !== null;
  useEffect(() => {
    if (!phone || !ready || looked.current) return;
    // Only what an earlier visit left: a run started on this one stays.
    looked.current = true;
    if (left) dispatch({ type: "close" });
  }, [phone, ready, left, dispatch]);

  const offered = phone && ready && !state.seen && state.at === null;
  useEffect(() => {
    if (!offered) return undefined;
    const onMind = () => dispatch({ type: "notNow" });
    window.addEventListener(MIND_EVENT, onMind);
    return () => window.removeEventListener(MIND_EVENT, onMind);
  }, [offered, dispatch]);
}
