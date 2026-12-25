// Where everything in the old Mindboard is now: one list, so nothing is lost
// when the desk is the front page (PLAN.md section 7).
//
// Three things read it: the Elsewhere links, the "Where did it go?" list in the
// ? panel, and the one line of links at the foot of each pane. The test
// (__tests__/v2-old-pages.test.ts) checks every link against the pages in app/,
// so a page that is renamed or taken away fails there and not on a phone.
//
// Plain addresses only, opened as plain links: a full page load is what gives
// the old page its own chrome back, capture bar included.
//
// Pure data. No DOM, no clock, no account.

import type { PaneId } from "../tiles/types";

export interface OldLink {
  title: string;
  href: string;
}

/** The old pages the desk links to, once each. */
export const OLD_PAGE = {
  home: { title: "Old app", href: "/" },
  week: { title: "Old week page", href: "/week" },
  tasks: { title: "Tasks", href: "/tasks" },
  history: { title: "Task history", href: "/tasks/history" },
  money: { title: "Old money page", href: "/finance" },
  moneySetup: { title: "Finance setup", href: "/finance/setup" },
  approvals: { title: "Approvals", href: "/approvals" },
  brain: { title: "Brain", href: "/brain" },
  graph: { title: "Brain graph", href: "/brain/graph" },
  people: { title: "People", href: "/people" },
  inventory: { title: "Inventory", href: "/inventory" },
  learn: { title: "Learn", href: "/learn" },
  plan: { title: "Copilot", href: "/plan" },
  mindspace: { title: "Mindspace", href: "/mindspace" },
  settings: { title: "Settings", href: "/settings" },
  shareLinks: { title: "Share links", href: "/settings#share-links" },
  yourData: { title: "Your data", href: "/settings#your-data" },
} as const satisfies Record<string, OldLink>;

/** The links on the rail, and in the ? panel on a phone. */
export const ELSEWHERE: readonly OldLink[] = [
  OLD_PAGE.home,
  OLD_PAGE.tasks,
  OLD_PAGE.approvals,
  OLD_PAGE.money,
  OLD_PAGE.moneySetup,
  OLD_PAGE.inventory,
  OLD_PAGE.people,
  OLD_PAGE.brain,
  OLD_PAGE.graph,
  OLD_PAGE.learn,
  OLD_PAGE.plan,
  OLD_PAGE.mindspace,
  OLD_PAGE.settings,
];

/** One thing the old app did, and where it is now. */
export interface OldFeature {
  id: string;
  /** What it was called, in the old app's words. */
  was: string;
  /** Where it is now, in one plain sentence. */
  now: string;
  /** The panes of the desk that show it. Empty when only the old page does. */
  panes: readonly PaneId[];
  /** The old page that still does it. */
  link: OldLink;
}

/**
 * Every feature of the old app, in the order a person would look for them. The
 * desk reads; whatever changes something says the old page does it.
 */
export const OLD_FEATURES: readonly OldFeature[] = [
  {
    id: "now",
    was: "Now",
    now: "The day pane. The old page still opens too.",
    panes: ["today", "status"],
    link: OLD_PAGE.home,
  },
  {
    id: "capture",
    was: "The bar at the bottom (a task, $ or ?)",
    now: "On every old page, as before. A thought can also go in the Mind's own field, and lands in your notes' Inbox.",
    panes: [],
    link: OLD_PAGE.home,
  },
  {
    id: "week",
    was: "Week",
    now: "The Calendar pane shows it. Move or edit events on the old page.",
    panes: ["calendar"],
    link: OLD_PAGE.week,
  },
  {
    id: "tasks",
    was: "Tasks",
    now: "Lanes, Steps and Side quests show them. Add, edit, finish or delete one on the old page.",
    panes: ["lanes", "steps", "side-quests", "not-today"],
    link: OLD_PAGE.tasks,
  },
  {
    id: "overdue",
    was: "Overdue",
    now: "The Past their date pane. Change a date on the old page.",
    panes: ["past-due"],
    link: OLD_PAGE.tasks,
  },
  {
    id: "groups",
    was: "Task groups, inbox and auto sort",
    now: "A task shows its group's name and colour. Manage groups on the old page.",
    panes: [],
    link: OLD_PAGE.tasks,
  },
  {
    id: "routines",
    was: "Routines",
    now: "Under the day, in the day pane. Tick today's off on the old page. Change any of them under Tasks.",
    panes: ["today"],
    link: OLD_PAGE.home,
  },
  {
    id: "history",
    was: "Task history",
    now: "Done lately shows the last weeks. The old page has all of it.",
    panes: ["done"],
    link: OLD_PAGE.history,
  },
  {
    id: "agents",
    was: "Do it now, and follow up",
    now: "On each task on the old page.",
    panes: [],
    link: OLD_PAGE.home,
  },
  {
    id: "approvals",
    was: "Approvals",
    now: "The line at the top says how many wait. You approve them on the old page, with your own tap.",
    panes: [],
    link: OLD_PAGE.approvals,
  },
  {
    id: "money",
    was: "Money",
    now: "Forecast, Accounts, Coming up and Transactions. Log or fix a spend on the old page.",
    panes: ["forecast", "accounts", "coming-up", "ledger"],
    link: OLD_PAGE.money,
  },
  {
    id: "limits",
    was: "Spending limits",
    now: "Still on the old Money page.",
    panes: [],
    link: OLD_PAGE.money,
  },
  {
    id: "finance-setup",
    was: "Finance setup",
    now: "Bills, income and categories are set up on the old page.",
    panes: [],
    link: OLD_PAGE.moneySetup,
  },
  {
    id: "inventory",
    was: "Inventory and the shopping list",
    now: "Still on the old page.",
    panes: [],
    link: OLD_PAGE.inventory,
  },
  {
    id: "people",
    was: "People",
    now: "People notes are cards on the Mind. The full page for each person is the old one.",
    panes: ["mind"],
    link: OLD_PAGE.people,
  },
  {
    id: "brain",
    was: "Brain",
    now: "Projects, areas and topics are cards on the Mind. Read whole notes on the old page.",
    panes: ["mind"],
    link: OLD_PAGE.brain,
  },
  {
    id: "graph",
    was: "Brain graph",
    now: "Still on the old page.",
    panes: [],
    link: OLD_PAGE.graph,
  },
  {
    id: "mindspace",
    was: "Mindspace",
    now: "The Mind took its place. The old page still opens.",
    panes: ["mind"],
    link: OLD_PAGE.mindspace,
  },
  {
    id: "learn",
    was: "Learn",
    now: "Still on the old page.",
    panes: [],
    link: OLD_PAGE.learn,
  },
  {
    id: "plan",
    was: "Plan, the copilot",
    now: "Still on the old page.",
    panes: [],
    link: OLD_PAGE.plan,
  },
  {
    id: "settings",
    was: "Settings, keys and connected apps",
    now: "Still on the old page. The desk's own colours are under Appearance here.",
    panes: [],
    link: OLD_PAGE.settings,
  },
  {
    id: "share",
    was: "Taiga share links",
    now: "In the old settings.",
    panes: [],
    link: OLD_PAGE.shareLinks,
  },
  {
    id: "export",
    was: "Export or delete your data",
    now: "At the end of the old settings.",
    panes: [],
    link: OLD_PAGE.yourData,
  },
  {
    id: "tours",
    was: "Tours and what's new",
    now: "Here, under ?. The old pages keep their own.",
    panes: [],
    link: OLD_PAGE.home,
  },
];

/**
 * The links at the foot of each pane: the old page that changes what the pane
 * shows, one tap away. The Mind has none: its cards are moved on the desk
 * itself, a phone's first screen has no room to spare, and every old page is
 * under Elsewhere already.
 */
export const PANE_LINKS: Readonly<Record<PaneId, readonly OldLink[]>> = {
  mind: [],
  today: [OLD_PAGE.home, OLD_PAGE.tasks],
  status: [OLD_PAGE.approvals, OLD_PAGE.settings],
  "past-due": [OLD_PAGE.tasks],
  "not-today": [OLD_PAGE.tasks],
  calendar: [OLD_PAGE.week],
  lanes: [OLD_PAGE.tasks],
  steps: [OLD_PAGE.tasks],
  "side-quests": [OLD_PAGE.tasks],
  done: [OLD_PAGE.history],
  forecast: [OLD_PAGE.money, OLD_PAGE.moneySetup],
  accounts: [OLD_PAGE.money],
  "coming-up": [OLD_PAGE.moneySetup],
  hours: [OLD_PAGE.moneySetup],
  ledger: [OLD_PAGE.money],
};

export const OLD_PAGES_COPY = {
  /** Before a pane's links. */
  foot: "Change it in",
  whereHead: "Where did it go?",
  whereLine: "The desk shows your things. To change them, use the old page: everything there works as before.",
} as const;
