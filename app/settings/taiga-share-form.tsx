"use client";

import { useActionState } from "react";

import {
  createTaigaShareLink,
  type ShareLinkState,
} from "@/app/actions/pet-share";
import { buttonClass, INPUT_CLASS } from "@/app/_components/ui";

// Create a Taiga share link. The link (which carries the token) is shown once,
// right here, and never again: only its hash is stored.
export function TaigaShareForm() {
  const [state, formAction, pending] = useActionState<ShareLinkState, FormData>(
    createTaigaShareLink,
    { error: null },
  );
  return (
    <div className="space-y-2">
      <form action={formAction} className="flex items-stretch gap-2">
        <input
          name="label"
          required
          maxLength={40}
          placeholder="who it's for, e.g. roommate"
          className={INPUT_CLASS}
        />
        <button type="submit" className={buttonClass("outline")} disabled={pending}>
          new link
        </button>
      </form>
      {state.error && (
        <p role="alert" className="text-meta text-danger">
          {state.error}
        </p>
      )}
      {state.url && (
        <div className="space-y-1">
          <input
            readOnly
            value={state.url}
            onFocus={(e) => e.currentTarget.select()}
            className={INPUT_CLASS}
          />
          <p className="text-meta text-muted leading-relaxed">
            copy it now: it is shown once. anyone holding it can see and log
            taiga&apos;s care, and nothing else.
          </p>
        </div>
      )}
    </div>
  );
}
