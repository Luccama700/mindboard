// The shell of the two pages a stranger may open: the new landing (/welcome)
// and the sample board (/try). They look like the desk, so this loads the same
// tokens, fonts and pane styles as app/v2/layout.tsx, whose notes explain them.
//
// NOTHING HERE READS ANYBODY'S DATA. Every file these pages import, and every
// file those import, is walked by __tests__/front-import-graph.test.ts, which
// fails if one of them is a source, a loader, a database client or a server
// action. The desk's own gate (app/lib/v2/source.ts) is not asked, because the
// only thing behind these pages is the invented sample.

import type { Metadata } from "next";
import { Atkinson_Hyperlegible, Chakra_Petch } from "next/font/google";

import { AppearanceRoot } from "@/app/v2/_components/appearance-root";
import "@/app/v2/v2.css";
import "@/app/v2/calendar.css";
import "@/app/v2/desk.css";
import "@/app/v2/_desk/tutorial/tutorial.css";
// What a chosen look changes, and the larger text: after every sheet they answer to.
import "@/app/v2/colors.css";
import "@/app/v2/text-size.css";
// Last: the two pages' own rules.
import "./front.css";

const display = Chakra_Petch({
  weight: ["500", "600", "700"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-v2-display",
});

const text = Atkinson_Hyperlegible({
  weight: ["400", "700"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-v2-text",
});

// Not for search engines. The landing lifts this for itself once it is the
// front page (app/lib/front-page.ts); the sample board never does.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function FrontLayout({ children }: { children: React.ReactNode }) {
  return <AppearanceRoot className={`${display.variable} ${text.variable}`}>{children}</AppearanceRoot>;
}
