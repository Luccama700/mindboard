// Every word on the new landing and on /try.
//
// EVERY CLAIM HAS TO BE TRUE NOW. Each point below says, in a comment, what in
// this repo makes it true. A sentence whose reason is still on a branch or in a
// plan does not go in: "It fills itself" (PLAN.md section 5) is left out until
// the live Mind has run on a real account for a while, and so are a privacy
// page's link (there is no such page) and any promise that a board follows a
// person from one device to another (it is kept in the browser).

export const SAMPLE_COPY = {
  /** Under the board, on both pages. */
  notice:
    "This is a sample. Every name in it is made up. Drag any card (on a phone, press and hold it first). What you move or type here stays in this browser.",
  board: "The sample board",
  mind: "Mind",
  calendar: "Calendar",
  /** The names of the two halves' switch, on a phone. */
  halves: "Show",
} as const;

export const TRY_COPY = {
  heading: "The sample mind",
  title: "Try the sample mind",
  signIn: "Sign in",
} as const;

export interface LandingPoint {
  id: string;
  head: string;
  body: string;
  /** A quieter second line. */
  aside?: { text: string; href: string; link: string };
}

export const LANDING_COPY = {
  brand: "mindboard",
  signIn: "Sign in",
  title: "Mindboard: everything on your mind, where you left it",
  // The board shows a card's next step on its face (mind/faces.ts), and the
  // calendar pane sits beside it. Both can be tried on this very page.
  heading: "Everything on your mind, where you left it.",
  lede: "Mindboard is a board for your head. The projects, people and loose thoughts you carry sit where you put them, each with its next step, and your calendar sits beside them.",
  tryIt: "Try the sample mind",
  signInGoogle: "Sign in with Google",
  points: [
    {
      // A new thing goes to the tray and a placed card is never moved:
      // v2-mind-sample.test.ts, "brought up to date on load, nothing on it
      // moves". Undo is 20 steps and survives a reload (use-mind-board.ts).
      // The study was read in full on 2026-12-23 (design-mind-first.md).
      id: "stays",
      head: "It stays where you put it.",
      body: "Nothing you placed moves unless you move it. New things wait in the tray until you give them a place. Drop one card on another to make a pile, make a region for what belongs together, and take any of your last 20 moves back with Undo.",
      aside: {
        text: "In one study, people who had laid out their own web pages were not significantly slower to find them again after several months away.",
        href: "https://www.microsoft.com/en-us/research/wp-content/uploads/1999/01/interact99.pdf",
        link: "Czerwinski and others, 1999",
      },
    },
    {
      // heads-up.tsx: vaultRead, vaultNever, calendarLate, calendarNever.
      id: "fresh",
      head: "It tells you what it doesn't know.",
      body: "The line at the top says when your notes and your calendar were last read. If the calendar has gone quiet, or either was never read at all, it says that instead of guessing.",
    },
    {
      // The vault is read through GitHub (brain/vault.ts). Every write, in Inbox/
      // or Courses/, goes through the create-only writer in mcp/capture.ts.
      id: "notes",
      head: "Your notes stay yours.",
      body: "Your notes are plain markdown files in your own GitHub repository. Mindboard reads them, and can add new ones. It never moves or rewrites what you wrote.",
    },
    {
      // Room view, on the bar of the board: mind-pane.tsx and day-panes.tsx.
      id: "room",
      head: "On the TV, too.",
      body: "Room view makes the board's type larger and hides the names in every region you marked private. The people region is private from the start. Try it on the board above.",
    },
    {
      // The MCP endpoint (api/mcp) and requiresAppApproval (mcp/approval.ts):
      // delete_task, update_settings and the ledger corrections wait on
      // /approvals, and Claude cannot confirm them itself.
      id: "claude",
      head: "It talks to Claude.",
      body: "Connect Mindboard to Claude and ask what's due, or put a thought down from the chat you are already in. Deleting a task, changing a setting or correcting money already recorded waits for your yes in the app.",
    },
    {
      // view/appearance.ts: four schemes and a pair of your own, on both pages.
      id: "colors",
      head: "In your colours.",
      body: "Pick a colour scheme, or two colours of your own. If a pair would make the text hard to read, it is adjusted until it isn't.",
    },
  ] as readonly LandingPoint[],
  closing: "Put it down. Then put it somewhere.",
  // settings/your-data.tsx: export and delete, for the signed in person.
  madeBy: "Made by one person, for their own head.",
  yourData: "Once you are signed in, Settings is where you export or delete your data.",
} as const;
