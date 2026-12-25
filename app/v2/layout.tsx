// The v2 shell. It nests INSIDE app/layout.tsx, which owns <html> and <body>,
// sets a monospace font and a theme class, and loads globals.css. None of that
// can be changed from here, so [data-v2-root] paints its own background and
// declares its own fonts and colours (see v2.css) and everything v2 renders
// lives under it.
//
// The root element itself is rendered by AppearanceRoot, a client component,
// because the scheme is a runtime choice: it writes the colour tokens on that
// element. This layout stays a server component and hands it the two font class
// names, so next/font is still resolved on the server, and the look the browser
// mirrored into a cookie, so the first paint is already in the chosen colours.
// The cookie holds colours and sizes and nothing else.
//
// The two fonts come through next/font/google, which self hosts them: the
// prototype linked fonts.googleapis.com, which would be a third party request
// on every page load and a layout shift while it resolves.

import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible, Chakra_Petch } from "next/font/google";
import { cookies } from "next/headers";

import { LOOK_COOKIE, decodeLook, lookTokens } from "@/app/lib/v2/view/look";
import { AppearanceRoot } from "./_components/appearance-root";
import "./v2.css";
// After v2.css, whose tokens it reads and whose frame it sits in.
import "./calendar.css";
// The box a pane is drawn in, around the leaves of both sheets above.
import "./desk.css";
// Last: what each group of panes draws inside that box.
import "./money.css";
import "./quests.css";
// What a chosen look changes: place colours, now, glow, spacing, the panel.
import "./colors.css";
import "./text-size.css";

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

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

async function chosenLook() {
  return decodeLook((await cookies()).get(LOOK_COOKIE)?.value);
}

/** The phone's own bars take the desk's page colour, not the old app's. */
export async function generateViewport(): Promise<Viewport> {
  return { themeColor: lookTokens(await chosenLook())["--v2-page"] };
}

export default async function V2Layout({ children }: { children: React.ReactNode }) {
  return (
    <AppearanceRoot
      className={`${display.variable} ${text.variable}`}
      initial={await chosenLook()}
    >
      {children}
    </AppearanceRoot>
  );
}
