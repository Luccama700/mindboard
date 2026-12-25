// The what's-new feed: hand-written, user-facing patch notes in the board's
// voice (lowercase, first person). Pure data — the ※ button and panel in the
// onboarding controller render it. Newest first; ids must stay unique because
// the unread dot compares localStorage[NEWS_SEEN_KEY] against NEWS[0].id.

import { LIVE_DESK_OPEN } from "@/app/lib/v2/live-switch";

export const NEWS_SEEN_KEY = "mb-news-seen";

export type NewsEntry = {
  id: string;
  date: string;
  title: string;
  items: string[];
};

/** Shown only while the desk is open, so closing it takes its news away too. */
const DESK_NEWS: NewsEntry = {
  id: "2026-12-25-new-desk",
  date: "2026-12-25",
  title: "there's a new desk",
  items: [
    "tap new desk at the top of any main screen: your calendar, tasks, quests, money and mind, side by side on a computer and one at a time on a phone.",
    "it reads your real data, but most changes still happen here. what it can't save, it says so.",
    "nothing here moved. old app on the desk brings you straight back.",
  ],
};

export const NEWS: NewsEntry[] = [
  ...(LIVE_DESK_OPEN ? [DESK_NEWS] : []),
  {
    id: "2026-10-27-approvals",
    date: "2026-10-27",
    title: "the risky changes now wait for your tap",
    items: [
      "everything i've proposed and you haven't answered yet lives at /approvals — from this app, from the watch, from any chat you've connected me to. nothing on that page has happened yet.",
      "a chat client used to be able to approve its own write. it can't any more: deleting a task, correcting the ledger, archiving an account or a person, changing settings, spending credits on an audio overview, or sending a plan to the pc all come here instead and wait for you. the small additive stuff — logging a spend, adding a task, restocking the shelf — still confirms right there in the chat.",
      "this matters because i read things other people wrote: your briefs are built from email and whatsapp, reels come with someone else's transcript. if one of those ever tries to talk me into something, it now has to get past you.",
      "the proposal count on the day stream points here.",
    ],
  },
  {
    id: "2026-10-27-your-data",
    date: "2026-10-27",
    title: "your data, on your terms",
    items: [
      "settings now ends with where your data goes — a plain list of every outside service the app can talk to, what it sends, and whose key it uses. short version: none of it moves unless you connected the key yourself, and a provider you haven't connected is never contacted.",
      "download my data gives you one json file with every row mindboard holds for you — tasks, finance, inventory, people, courses, notes, assistant history. api keys and tokens are stripped out of it.",
      "delete my account is there too, behind a typed phrase. it removes every row and every file you uploaded, for good. your brain vault stays put — it's your own github repo — and your google account is untouched; the panel says where to revoke both.",
    ],
  },
  {
    id: "2026-10-27-connected-apps",
    date: "2026-10-27",
    title: "every app you've connected, and the off switch",
    items: [
      "settings now lists every app holding a live connection to your mindboard — the site it talks to, what it calls itself, when you connected it and when it was last active. revoke one, or all of them, from there.",
      "revoking cuts off new access straight away; anything already in flight stops working within the hour.",
      "connecting an app is tighter too: the sign-in code now works exactly once instead of for a whole minute, and each connection quietly rotates its own key every time it refreshes — so a key that leaks can't be used twice without locking the whole connection out.",
      "one-time cost: the apps you've already connected will ask you to sign in again, once.",
    ],
  },
  {
    id: "2026-10-25-graph-lenses",
    date: "2026-10-25",
    title: "the graph, one lens at a time",
    items: [
      "the graph's chips now come from your own folders instead of a fixed six — diary, reels, courses, the archive map, all of them, each with its count. papers, briefs, canvas reports, inbox and templates start folded away so it opens on the brain and not the filing; tap a chip to bring one back and this phone remembers.",
      "archive ◇ walks the archive map outwards: the hub, its categories, then the archived notes and reels underneath them. everything you ever filed away, as a picture.",
      "every note page has a graph ◇ link that drops you into the graph centred on that note, two hops out. the pill up top says what you're looking at and clears it.",
      "links like [[2026-10-09]] now resolve the way obsidian does — to the note next door. diary entries stopped showing up as islands.",
    ],
  },
  {
    id: "2026-09-09-top-chrome",
    date: "2026-09-09",
    title: "nothing hides under the top edge anymore",
    items: [
      "on the phone, the installed app used to slide its first row up under the clock and the island — history, run agent now, the ? and ※ buttons all fought for the same corner. every screen now leaves room for that band, so everything up there is tappable.",
      "on desktop the ※ and ? buttons no longer sit on top of the calendar pane's header — they have their own strip above the page.",
    ],
  },
  {
    id: "2026-09-09-not-taken",
    date: "2026-09-09",
    title: "approve means now, and a straight answer when i can't",
    items: [
      "approving a plan wakes the pc: it picks the task up within about five minutes instead of waiting for 4am. the badge walks ✦ queued → ✦ working… → ✦ done.",
      "when overnight triage decides a task isn't something it can take on, the task now says so — ✦ not taken, with the reason — and the ✦ follow up box is already open so you can tell the pc what to look into instead. clear the badge and it gets a fresh look next run.",
    ],
  },
  {
    id: "2026-09-09-do-it",
    date: "2026-09-09",
    title: "hand a task to the agent",
    items: [
      "every open task on the day stream carries a ✦ do it now. tap it, type anything the agent should know, send — the pc picks it up within about five minutes and works it at full power.",
      "your note lands in the task's notes as an operator note, and the result comes back the same way. the card stays quiet while it waits, wears ✦ working… once the pc actually starts, then ✦ done.",
      "it researches, drafts, and builds. it never sends, signs, buys, or submits anything in your name — that part stays yours.",
      "it's in the task edit panel too, right beside ✦ follow up — follow up adds a new task for you; do it works this one.",
    ],
  },
  {
    id: "2026-09-09-group-trim",
    date: "2026-09-09",
    title: "a splash of group colour on every task",
    items: [
      "on the tasks page, each task now wears a thin bar in its group's colour right beside the checkbox — so in the 'all' view you can tell phil441 from cpsc330 at a glance. inbox tasks leave the slot blank.",
    ],
  },
  {
    id: "2026-09-09-task-followup",
    date: "2026-09-09",
    title: "follow up on any task",
    items: [
      "open a task and tap ✦ follow up: tell me what to look into — find the syllabus, compare prices, draft the email — and claude on your pc does the work and adds one follow-up task in the same group with the same due date. the original stays open.",
      "same feature as the watch's dictated follow-ups, now on the phone and the web. it needs your home worker running; i'll say so if it isn't set up for your account.",
    ],
  },
  {
    id: "2026-09-06-calendar-zone",
    date: "2026-09-06",
    title: "the calendar keeps your timezone",
    items: [
      "the week and month calendars now place every google event by the timezone you saved in settings, not the device you're holding. a vancouver 9am stays at 9am when you open the board from london.",
      "same for the day list labels, the now-line, and any event you drag or edit — the time you see is the time that gets saved.",
    ],
  },
  {
    id: "2026-09-06-timezone-picker",
    date: "2026-09-06",
    title: "pick your timezone from a list",
    items: [
      "settings → preferences: timezone is a real dropdown now — every zone grouped by region with its current utc offset, instead of a text field prefilled from whatever device you happened to be holding.",
      "your device's zone is still the starting pick if you've never saved one. once saved, the board's 'today', due times and free hours follow that zone on every device.",
    ],
  },
  {
    id: "2026-08-12-people-groups",
    date: "2026-08-12",
    title: "your people, in their contexts",
    items: [
      "people can live in groups now — family, school, work, whatever shapes your life. each person's row wears their group's color along the left edge, like task cards do.",
      "sort the people page a–z or by group; manage groups right there under the list, or from the ≡ groups sheet's new people tab.",
      "tap ✦ suggest groups and i read your people notes and propose contexts i actually see — places, activities, family ties. never closeness rankings, and nothing applies until you confirm the receipt.",
      "the copilot and your other ais can file people into groups too (create a group and assign in one go) — always propose-then-confirm.",
    ],
  },
  {
    id: "2026-08-12-people",
    date: "2026-08-12",
    title: "the people in your life",
    items: [
      "there's a people section now (≡ more → people): everyone from your vault's people notes plus anyone you add, each with their own page — who they are, the open questions between you, when you actually last talked.",
      "logging is one tap: 'talked today'. i never turn a note edit or a chat mention into contact on my own — only you say you talked.",
      "give someone a check-in rhythm and i'll quietly suggest reaching out when it's been too long — one person at a time, with the reason, and 'not now' actually means a week of quiet.",
      "when you mention someone in our chats, it shows up on their page as an unreviewed mention you can confirm ('we talked') or wave off ('just thinking about them').",
      "your other ais can read and log people too, over mcp — every write shows you a receipt before it lands.",
    ],
  },
  {
    id: "2026-08-11-nav-trim",
    date: "2026-08-11",
    title: "a quieter rail",
    items: [
      "the bottom rail is down to what you actually live in — now, money, inventory, brain.",
      "inbox moved in with tasks: same dashed chip, first thing on the tasks screen.",
      "week is the ▦ button up top on your phone; on desktop it's already beside the stream.",
      "learn and plans are resting, not gone — their pages still open by link, and nothing you made was touched.",
    ],
  },
  {
    id: "2026-08-08-stream-title-expand",
    date: "2026-08-08",
    title: "long task names, readable again",
    items: [
      "a task name that gets cut off in the stream now expands when you tap it — the card grows to fit the whole title, and tapping again folds it back.",
    ],
  },
  {
    id: "2026-08-02-inventory-counts-hold",
    date: "2026-08-02",
    title: "your counts stop fighting each other",
    items: [
      "the + and − on the shelf now send the change, not the total. so if your phone adds 3 eggs while this tab still shows the old number, both land — no more one screen quietly undoing the other.",
      "if a change doesn't save, the shelf says so instead of showing you a number that never made it. tap the message to dismiss it.",
      "recounting something you stopped tracking (\"12 rice\") brings that item back with its history instead of starting a second one beside it. you'll see \"restored\" on the receipt before it applies.",
      "the toolbar, the select bar, and the stop tracking / delete buttons are full-size targets now — harder to hit the wrong one with a thumb.",
    ],
  },
  {
    id: "2026-07-31-routines-drag-promote",
    date: "2026-07-31",
    title: "routines you can actually move",
    items: [
      "every timed routine on the week grid drags now — not just pinned ones. dropping it pins that day's time; the rule's usual time comes back tomorrow, and unpin undoes it.",
      "short routine blocks stopped clipping their text — under about an hour they collapse to one clean line with the time inline.",
      "a routine can become a real calendar event: pick it in the day list, tap make event →, name it (\"lunch\" → \"lunch w/ ana\"), and it lands on your google calendar — the routine steps aside for that day and the event edits and drags like any other.",
    ],
  },
  {
    id: "2026-07-22-mindshare-and-motion",
    date: "2026-07-22",
    title: "your attention, right in the stream",
    items: [
      "the day's header carries a slim mindshare bar now — a 3-day slice of what's had your attention, colored per topic. tap it to open the full mindspace board.",
      "cards wear their group's color along the edge again, so a glance tells you what's whose without reading a word.",
      "motion got quieter and smoother across the board — the bar grows in on load, and panels, sheets, and the tasks history view settle instead of snapping.",
    ],
  },
  {
    id: "2026-07-22-mindspace-m3",
    date: "2026-07-22",
    title: "mindspace hears the rest of the conversation",
    items: [
      "your claude.ai conversations can now count: mindspace → import walks you through the data export. the file parses in your browser — only compact records of your own words are stored, and re-imports dedupe.",
      "claude code sessions sync themselves — the overnight agent scans your local transcripts each night and sends per-session summaries of your prompts only. assistant output and tool dumps never leave the pc.",
      "both show up as their own trace types (claude.ai, code session) in each topic's evidence list, weighted by how long the session actually ran.",
    ],
  },
  {
    id: "2026-07-22-mindspace-m2",
    date: "2026-07-22",
    title: "mindspace learns to feel the difference",
    items: [
      "traces now get read properly — a small model (on your own api key) classifies each note, chat, task, and calendar event against your topics and scores how charged it was. a raw 2am entry now outweighs a routine changelog of the same length.",
      "each topic's expanded view shows the two halves separately: volume (how much you produced) and charge (how heavy it read) — high-volume-low-charge and low-volume-high-charge are different facts about your week.",
      "your calendar joined the sources: attended events count by duration, and events on a group-linked calendar know their topic automatically.",
      "a quiet \"noticing\" line at the top: at most three one-sentence observations about what shifted, written from the numbers alone — never from your words. noticing, not judging.",
      "classification happens in the background after the page loads and remembers its verdicts, so the board sharpens visit over visit.",
    ],
  },
  {
    id: "2026-07-22-mindspace",
    date: "2026-07-22",
    title: "mindspace — what's been on your mind",
    items: [
      "a new page (more → mindspace) showing what share of your recorded attention each of your concerns has been getting — over the last 3 days, week, or month.",
      "topics seed themselves from your vault's people, projects, and areas plus your task groups; rename, merge, pin, or mute them anytime. mute hides a topic without losing anything — an off-switch for loops you don't want fed.",
      "the percentages are honest about what they are: shares of what you captured — notes, chats, tasks, check-ins — not of your mind itself. quiet things are under-counted.",
    ],
  },
  {
    id: "2026-07-22-routines-quiet-corner",
    date: "2026-07-22",
    title: "routines settle into their own quiet corner",
    items: [
      "recurring cards no longer crowd now or next — they all sink to a new routines section at the very bottom of the stream, out of the way but still one tap from done.",
      "and they stop padding your \"to clear\" count — recurring stuff isn't a fire, so it doesn't get counted like one.",
      "a routine i've proposed a time for shows up on the week grid — tap ✓ to approve it where it sits, or drag it into a better slot. drag again to move it, or drag it off the top to unpin.",
    ],
  },
  {
    id: "2026-07-22-routines-in-place",
    date: "2026-07-22",
    title: "your routines find their own slot",
    items: [
      "give a repeating task a duration but no fixed time and i look for a free stretch in your day to fit it — a ghost block shows up on the week grid where it could land, and the stream tags it with a ~16:30-style hint.",
      "editing what repeats no longer means a trip to the tasks page — tap a repeating card right in the stream and the full editor opens in place: time, duration, how often, priority, group, or stop it entirely.",
      "the duration you set is what drives the auto-placement, so a 45m routine reserves 45m of free time.",
    ],
  },
  {
    id: "2026-07-22-missed-and-history",
    date: "2026-07-22",
    title: "nothing due-today slips past you",
    items: [
      "give a task an estimate — 2h, 20m — and the daily board sizes itself by how urgent things really are, not just a flat list.",
      "anything due today lives in now; miss it and mark it missed — an honest terminal state, done's negative twin.",
      "the new tasks → history page rolls up your last weeks: done in green, missed in red, a day-by-day timeline underneath. reopen anything you want back.",
      "set how many tasks the board shows before \"more\" in settings → preferences.",
    ],
  },
  {
    id: "2026-07-18-reel-capture",
    date: "2026-07-18",
    title: "reels become notes",
    items: [
      "share an instagram reel into mindboard and the home pc watches it for you — a full transcript, a description of what's on screen, and the caption text, all written into a new note in your brain.",
      "already saved some reels? ask the copilot to process them — or just re-share them in.",
      "runs entirely on your own pc, and never logs into instagram — it only reads reels you've shared in yourself.",
    ],
  },
  {
    id: "2026-07-17-liquid-glass",
    date: "2026-07-17",
    title: "the board turned to glass",
    items: [
      "a full liquid-glass redesign: translucent layered surfaces, specular edges, and a whisper of grain behind everything — every page, both dark and light themes.",
      "the dock floats as a frosted capsule now; chips, buttons, and pickers are pills; sheets and popovers blur what's behind them.",
      "your themes and custom palettes carry over untouched — the glass tints itself from whatever colors you've set.",
      "if your device prefers reduced transparency or motion, everything falls back to calm solid surfaces automatically.",
      "the background grain is yours to tune — settings → appearance has a texture slider, 0% to fully gritty.",
    ],
  },
  {
    id: "2026-07-17-life-agent",
    date: "2026-07-17",
    title: "the agent works your whole board now",
    items: [
      "every task — not just app ideas — gets looked at: if i can research, plan, draft, or prep it, i write my approach into the notes and the row shows ✦ plan ready.",
      "approve it and i do the work web-only: findings land in the notes, the full write-up in your brain vault. i never submit, buy, or send anything — everything's a draft for you.",
      "impatient? tap ✦ run agent now on the tasks page and the pc picks it up within minutes — no waiting for 4am.",
      "pick which models plan and build for you in settings → overnight agent — fable 5 plans and gpt-5.6-sol implements by default, opus 4.8 one tap away.",
    ],
  },
  {
    id: "2026-07-16-overnight-agent",
    date: "2026-07-16",
    title: "i build the board while you sleep",
    items: [
      "drop app ideas into the mindboard group; at 4am i read the codebase and write an implementation plan into the task notes — the row shows ✦ plan ready.",
      "open the task, read the plan, tap approve build. the next night i build it on a branch, run the tests, and leave a preview link in the notes.",
      "i never touch the live app — you review the preview and merge when it's right.",
    ],
  },
  {
    id: "2026-07-14-share-capture",
    date: "2026-07-14",
    title: "share anything to your vault",
    items: [
      "the capture endpoint now takes links and files too — share from any app and it lands in your vault's inbox with a note attached.",
      "files up to ~3 mb travel as-is; a companion note embeds them so they show up in review.",
    ],
  },
  {
    id: "2026-07-14-siri-quick-note",
    date: "2026-07-14",
    title: "quick notes by voice",
    items: [
      "say \"hey siri, quick note\" and whatever you dictate lands in your vault's inbox, word for word — filed and distilled later, on your schedule.",
    ],
  },
  {
    id: "2026-07-09-shelf-shops",
    date: "2026-07-09",
    title: "the shelf learns to shop",
    items: [
      "a shopping list that writes itself — anything out, running low, or pinned gathers in one panel on inventory.",
      "tell me your store and i'll look up prices; set a planned buy amount and i price the whole trip.",
      "set your shopping day and grocery trips land on the money forecast as ≈− lines — groceries stop being a surprise.",
    ],
  },
  {
    id: "2026-07-09-dock-rework",
    date: "2026-07-09",
    title: "the dock grew up",
    items: [
      "the rail now goes everywhere: now · inbox · money · inventory · learn · brain, with ≡ more for week, plans, groups and settings.",
      "manage task groups and spending categories from any screen — they live in a sheet under ≡ more.",
      "flip the `plan` chip on the bar and everything you type goes to the copilot; pick a cheaper model right there.",
    ],
  },
  {
    id: "2026-07-09-spend-limits",
    date: "2026-07-09",
    title: "spending limits",
    items: [
      "cap a category — or all spending — by day, week, or month on the money page.",
      "the bar fills as the ledger does; go over and it turns red.",
    ],
  },
  {
    id: "2026-07-09-auto-sort",
    date: "2026-07-09",
    title: "the inbox sorts itself",
    items: [
      "one tap on ✦ auto sort and i read each inbox task and file it into the right group.",
      "i tell you exactly what moved; anything i'm unsure about stays put.",
    ],
  },
  {
    id: "2026-07-08-fixed-income",
    date: "2026-07-08",
    title: "fixed monthly income",
    items: [
      "an income source can now be a flat amount landing on a set day each month — no calendar or hourly math needed.",
    ],
  },
  {
    id: "2026-07-08-horizon-planning",
    date: "2026-07-08",
    title: "the copilot plans ahead",
    items: [
      "ask the copilot to plan your week — it reads your calendar, tasks, money forecast and shelf days out, in your timezone.",
      "the same wide view is there when you talk to me from claude or chatgpt over mcp.",
    ],
  },
  {
    id: "2026-07-08-v0-4-0",
    date: "2026-07-08",
    title: "v0.4.0 — the board introduces itself",
    items: [
      "a proper landing page, a first-run intro, and per-screen tours — the ? up top replays any of them.",
    ],
  },
  {
    id: "2026-07-08-v0-3-0",
    date: "2026-07-08",
    title: "v0.3.0 — learn",
    items: [
      "courses turn lecture pdfs into clean notes, grounded chat with citations, flashcards, and two-host podcast episodes.",
    ],
  },
];
