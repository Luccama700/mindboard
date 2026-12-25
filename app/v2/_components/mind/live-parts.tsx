"use client";

// The parts of the Mind pane that only the account's own board has: what could
// not be read, thoughts not in the vault yet, and the board as a file.

import "../../mind-live.css";

import { useRef, useState } from "react";

import { noteHref } from "@/app/lib/brain/parse";
import { MAX_BOARD_FILE, boardFile, readBoardFile } from "@/app/lib/v2/mind/board-file";
import type { MindScreenData, MindSet } from "@/app/lib/v2/mind/types";

import { FILE_WHY, LIVE_COPY, THOUGHT_WHY, onlyHere } from "./live-copy";
import type { Thoughts } from "./use-thoughts";

/** Why the board is thinner than the person's own things, when it is. */
export function SourceNote({ data }: { data: MindScreenData }) {
  if (data.vault === undefined && data.groupsUnread !== true) return null;
  return (
    <div className="v2-mind-source" data-mind-source={data.vault ?? "groups"}>
      {data.vault === "not-connected" ? (
        <p>
          {LIVE_COPY.notConnected} <a href="/brain">{LIVE_COPY.connect}</a>
        </p>
      ) : null}
      {data.vault === "unread" ? <p>{LIVE_COPY.vaultUnread}</p> : null}
      {data.groupsUnread === true ? <p>{LIVE_COPY.groupsUnread}</p> : null}
    </div>
  );
}

/** In the reader's place when the reader itself could not be loaded. */
export function ReaderMissing({ path, onClose }: { path: string; onClose(): void }) {
  return (
    <div className="v2-mind-source" role="alert">
      <p>
        {LIVE_COPY.noReader} <a href={noteHref(path)}>{LIVE_COPY.inBrain}</a>
      </p>
      <p>
        <button type="button" className="v2-mind-button" onClick={onClose}>
          {LIVE_COPY.close}
        </button>
      </p>
    </div>
  );
}

/** Where the last thought went, and the ones that are still in this browser only. */
export function ThoughtNote({ set, thoughts }: { set: MindSet; thoughts: Thoughts }) {
  if (!thoughts.live) return null;
  const { state } = thoughts;
  const own = [...set.tray, ...set.cards.map((card) => card.ref)].flatMap((ref) =>
    ref.kind === "idea" && ref.path === null ? [{ id: ref.id, text: ref.text }] : [],
  );
  const line =
    state === null ? null : state === "saving" ? LIVE_COPY.saving : state === "saved" ? LIVE_COPY.saved : THOUGHT_WHY[state];
  const offer = own.length > 0 && state !== "saving";
  return (
    <div className="v2-mind-thoughts">
      <p role="status">{line}</p>
      {offer ? (
        <p data-mind-unsaved="">
          {onlyHere(own.length)}{" "}
          {thoughts.data.vault === "not-connected" ? (
            <a href="/brain">{LIVE_COPY.connect}</a>
          ) : (
            <button type="button" className="v2-mind-link-button" onClick={() => void thoughts.write(own)}>
              {LIVE_COPY.saveNow}
            </button>
          )}
        </p>
      ) : null}
    </div>
  );
}

/** Hands a file over the way the device does it: the share sheet on a phone, a download elsewhere. */
async function handOver(file: File): Promise<void> {
  const touch = window.matchMedia?.("(pointer: coarse)").matches === true;
  if (touch && navigator.canShare?.({ files: [file] }) === true) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      // Closing the share sheet is an answer, not a failure.
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function BoardFile({
  set,
  account,
  locked,
  onOpen,
  say,
}: {
  set: MindSet;
  account: string | undefined;
  locked: boolean;
  /** False when the board could not be put here. */
  onOpen(set: MindSet): boolean;
  say(text: string): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [line, setLine] = useState<string | null>(null);
  const tell = (text: string) => {
    setLine(text);
    say(text);
  };
  const open = async (file: File) => {
    if (locked) return tell(LIVE_COPY.fileLocked);
    if (file.size > MAX_BOARD_FILE) return tell(LIVE_COPY.fileTooBig);
    const read = readBoardFile(await file.text().catch(() => ""), account);
    if (!read.ok) return tell(FILE_WHY[read.why]);
    tell(onOpen(read.set) ? LIVE_COPY.fileOpened : LIVE_COPY.fileLocked);
  };
  return (
    <details className="v2-mind-muted v2-mind-file" data-mind-file="">
      <summary>{LIVE_COPY.file}</summary>
      <p className="v2-mind-empty">{LIVE_COPY.fileHint}</p>
      <div className="v2-mind-file-row">
        <button
          type="button"
          className="v2-mind-button"
          onClick={() => {
            const at = new Date().toISOString();
            const name = `mindboard-${at.slice(0, 10)}.json`;
            void handOver(new File([boardFile(set, account, at)], name, { type: "application/json" }));
          }}
        >
          {LIVE_COPY.saveFile}
        </button>
        <button type="button" className="v2-mind-button" onClick={() => input.current?.click()}>
          {LIVE_COPY.openFile}
        </button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label={LIVE_COPY.openFile}
          onChange={(event) => {
            const file = event.target.files?.[0];
            // The same file can be chosen again after a refusal.
            event.target.value = "";
            if (file !== undefined) void open(file);
          }}
        />
      </div>
      {line !== null ? <p className="v2-mind-empty">{line}</p> : null}
    </details>
  );
}
