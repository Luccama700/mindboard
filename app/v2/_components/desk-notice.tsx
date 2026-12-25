import { DESK_PATH, OLD_APP_PATH } from "@/app/lib/v2/desk-address";

/** Why there is no desk to show. Fixed sentences: nothing of the error's own. */
const WORDS = {
  signIn: {
    title: "Can't check who you are right now",
    text: "The sign-in service didn't answer, so nothing of yours was loaded. You are probably still signed in.",
  },
  read: {
    title: "Your desk couldn't be read",
    text: "You are signed in, but your data didn't load. Nothing was changed.",
  },
} as const;

/**
 * What the signed in desk shows when there is nothing it can draw: what
 * happened, a way to try again, and the old app, which may well be working.
 *
 * Plain inline styles over the shell's own colours, as SnapshotError has,
 * because it renders when the screen itself could not be built. Plain anchors,
 * so each press is a new request and not a copy the browser kept.
 */
export function DeskNotice({ why }: { why: keyof typeof WORDS }) {
  const link = {
    display: "inline-flex",
    alignItems: "center",
    minHeight: 44,
    marginRight: 24,
    color: "inherit",
    textDecoration: "underline",
    textUnderlineOffset: 4,
  } as const;
  return (
    <main style={{ padding: "max(2rem, env(safe-area-inset-top)) 1rem 2rem", maxWidth: "34rem", lineHeight: 1.5 }}>
      <h1 style={{ fontSize: "1.25rem", fontWeight: 700 }}>{WORDS[why].title}</h1>
      <p style={{ margin: "0.75rem 0" }}>{WORDS[why].text}</p>
      <a href={DESK_PATH} style={link}>
        Try again
      </a>
      <a href={OLD_APP_PATH} style={link}>
        Open the old app
      </a>
    </main>
  );
}
