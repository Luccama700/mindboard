"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";

import {
  APPEARANCE_COPY,
  APPEARANCE_STORAGE_KEY,
  DEFAULT_APPEARANCE,
  isDarkBackground,
  resolveAppearance,
  tokensFor,
} from "@/app/lib/v2/view/appearance";
import {
  LOOK_COOKIE,
  encodeLook,
  lookAttributes,
  lookTokens,
  parseLook,
  sameLook,
  type LookAppearance,
} from "@/app/lib/v2/view/look";
import { AppearancePanel } from "./appearance-panel";

/**
 * The scheme, for anything under it that needs a colour computed rather than a
 * class: the stops, whose identity colours are the user's own data and have to
 * be lifted until they read on whatever scheme is on.
 */
interface AppearanceHandle {
  appearance: LookAppearance;
  tokens: Record<string, string>;
  choose: (next: LookAppearance) => void;
  /** Opens the panel, remembering which control did it so focus can go back. */
  openPanel: (trigger: HTMLElement | null) => void;
}

/**
 * Black and purple, with both actions inert.
 *
 * It is a real default rather than a thrown error on purpose: the screen renders
 * in tests (and could render in a story) without this provider, and a palette
 * that works without a provider is one less way for the page to come up blank.
 */
const FALLBACK: AppearanceHandle = {
  appearance: DEFAULT_APPEARANCE,
  tokens: tokensFor(DEFAULT_APPEARANCE),
  choose: () => {},
  openPanel: () => {},
};

const AppearanceContext = createContext<AppearanceHandle>(FALLBACK);

export function useAppearance(): AppearanceHandle {
  return useContext(AppearanceContext);
}

/**
 * The stored choice, as an external store.
 *
 * It is a store rather than a piece of state seeded in an effect so that the
 * snapshot React hydrates with (`initial`) is the one the server rendered, from
 * the cookie, and the browser's own value arrives as a store change immediately
 * after, which changes nothing on screen when the two agree. That is the same "applied after hydration" behaviour
 * app/_components/theme-initializer.tsx has, without an effect that calls
 * setState during the first commit.
 *
 * `read` caches, because useSyncExternalStore needs the same reference back
 * until the value actually changes. parseLook returns DEFAULT_APPEARANCE
 * itself when there is nothing stored, so the common case is reference equal to
 * the server snapshot and causes no second render at all.
 */
let cached: LookAppearance | null = null;
/** The last choice is this page's alone: the browser would not store it. */
let refused = false;
const listeners = new Set<() => void>();

function read(initial: LookAppearance): LookAppearance {
  if (cached !== null) return cached;
  if (typeof window === "undefined") return initial;
  try {
    const stored = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    // Storage that was emptied while the cookie was not: what the server painted
    // stands, rather than the page changing colour under the reader.
    const kept = stored === null ? initial : parseLook(stored);
    cached = sameLook(kept, initial) ? initial : kept;
  } catch {
    // Private mode, blocked site data, a disabled storage API: the page works
    // without it and keeps what the server painted.
    cached = initial;
  }
  return cached;
}

/**
 * Whether an element is actually on screen, walking up for a hidden ancestor.
 *
 * Computed style rather than `offsetParent`, which is always null in a test
 * environment that lays nothing out, and rather than `checkVisibility`, which
 * not every engine has. It catches the case this exists for: the two appearance
 * triggers hide each other by `display: none` at their own widths.
 */
function onScreen(element: HTMLElement | null): boolean {
  if (element === null || !element.isConnected) return false;
  let node: HTMLElement | null = element;
  while (node !== null) {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return false;
    node = node.parentElement;
  }
  return true;
}

function subscribe(listener: () => void): () => void {
  // Another tab chose something: this one follows.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== APPEARANCE_STORAGE_KEY && event.key !== null) return;
    cached = event.newValue === null ? DEFAULT_APPEARANCE : parseLook(event.newValue);
    listener();
  };
  // A tab that slept (a phone's, most of the time) is never told. Left alone it
  // showed the old colours, and the next choice made there saved them over the
  // new ones.
  const onReturn = () => {
    if (document.visibilityState === "hidden" || refused || cached === null) return;
    try {
      const stored = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
      if (stored === null) return;
      const kept = parseLook(stored);
      if (sameLook(kept, cached)) return;
      cached = kept;
      listener();
    } catch {
      // Storage that cannot be read: what is on stays on.
    }
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  window.addEventListener("pageshow", onReturn);
  document.addEventListener("visibilitychange", onReturn);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("pageshow", onReturn);
    document.removeEventListener("visibilitychange", onReturn);
  };
}

/**
 * The cookie the server paints the next first frame from, and the colour the
 * phone draws around the page. Written again on every visit, because Safari
 * forgets a cookie a script wrote after seven days. A browser that never chose
 * anything is given no cookie.
 */
function mirror(appearance: LookAppearance, page: string): void {
  try {
    const secure = window.location.protocol === "https:" ? "; secure" : "";
    // Always written, never looked for first: the sample's page lives outside
    // /v2 and cannot see the cookie it has to take away.
    const age = sameLook(appearance, DEFAULT_APPEARANCE) ? 0 : 31536000;
    document.cookie = `${LOOK_COOKIE}=${encodeLook(appearance)}; path=/v2; max-age=${age}; samesite=lax${secure}`;
  } catch {
    // No cookies: the next first frame is the default, then the stored choice.
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", page);
}

/** False when the browser refused to keep it: the panel then says so. */
function write(next: LookAppearance): boolean {
  cached = next;
  let kept = true;
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // The choice still applies to this page.
    kept = false;
  }
  refused = !kept;
  for (const listener of listeners) listener();
  return kept;
}

/**
 * The v2 root element, and the scheme on it.
 *
 * WHY THE TOKENS ARE INLINE AND IN THE STYLESHEET BOTH. The stylesheet declares
 * the black and purple tokens on `[data-v2-root]`, so the very first paint is
 * already right even before any script has run. This component then writes the
 * same tokens inline, which is what a chosen scheme changes. For a user who has
 * chosen nothing the two agree exactly (a test asserts it), so there is nothing
 * to flash.
 *
 * NOTHING TO FLASH FOR A CHOSEN LOOK EITHER. The choice is mirrored into a
 * cookie, the layout reads it and hands it in as `initial`, and the server's
 * markup already has the chosen colours, the stops' own ones included. The
 * hydrating client starts from the same value. Storage stays the choice itself:
 * it arrives as a store change straight after, and only a browser whose cookie
 * is missing or behind sees one frame of the older look.
 */
export function AppearanceRoot({
  className,
  initial = DEFAULT_APPEARANCE,
  children,
}: {
  className?: string;
  /** What the server painted, from the cookie. */
  initial?: LookAppearance;
  children: ReactNode;
}) {
  const appearance = useSyncExternalStore(
    subscribe,
    () => read(initial),
    () => initial,
  );
  const [open, setOpen] = useState(false);
  const [kept, setKept] = useState(true);
  const opener = useRef<HTMLElement | null>(null);
  const root = useRef<HTMLDivElement | null>(null);

  const choose = useCallback((next: LookAppearance) => {
    setKept(write(next));
  }, []);

  const openPanel = useCallback((trigger: HTMLElement | null) => {
    opener.current = trigger;
    setOpen(true);
  }, []);

  /**
   * Close, and put focus back on a control the user can see.
   *
   * Normally that is the one that opened the panel. It is NOT always: both
   * triggers are always mounted and each is hidden at the other's width, so a
   * panel opened at phone width and closed after the window grew past 1024px
   * handed focus to a `display: none` button, and focus was simply lost. So the
   * opener is used while it is on screen, and otherwise whichever trigger is.
   */
  const close = useCallback(() => {
    setOpen(false);
    if (onScreen(opener.current)) {
      opener.current?.focus();
      return;
    }
    const triggers = Array.from(
      root.current?.querySelectorAll<HTMLElement>("[data-v2-appearance]") ?? [],
    );
    triggers.find(onScreen)?.focus();
  }, []);

  const tokens = useMemo(() => lookTokens(appearance), [appearance]);
  useEffect(() => mirror(appearance, tokens["--v2-page"]), [appearance, tokens]);
  const handle = useMemo<AppearanceHandle>(
    () => ({ appearance, tokens, choose, openPanel }),
    [appearance, tokens, choose, openPanel],
  );

  return (
    <div
      ref={root}
      data-v2-root
      // Always present and always in step with the choice: a built-in scheme's
      // id, or "custom" for a pair the user picked. It is `data-v2-scheme`, with
      // the same v2- prefix every class and token on this screen carries.
      data-v2-scheme={appearance.schemeId}
      {...lookAttributes(appearance)}
      className={className}
      style={tokens as CSSProperties}
    >
      {/* What shows where the desk ends: past the edge of a pulled page, behind
          the phone's bars, and the browser's own scroll bars and fields. It is
          <html>, which the old app's theme owns, so it is said only while the
          desk is on the page. A checked #RRGGBB and one of two words. */}
      <style>
        {`html:has([data-v2-root]){background:${tokens["--v2-page"]};color-scheme:${isDarkBackground(tokens["--v2-page"]) ? "dark" : "light"}}`}
      </style>
      <AppearanceContext.Provider value={handle}>
        {children}
        {open && (
          <AppearancePanel appearance={appearance} kept={kept} onChoose={choose} onClose={close} />
        )}
      </AppearanceContext.Provider>
    </div>
  );
}

/**
 * The control that opens the panel. There are two of them, one per layout: the
 * rail's foot on desktop and a small swatch in the header on the phone. Each
 * hides at the other's width, and the one that was pressed is the one focus
 * returns to.
 */
export function AppearanceTrigger({ variant }: { variant: "rail" | "header" }) {
  const { appearance, openPanel } = useAppearance();
  const { accent } = resolveAppearance(appearance);

  if (variant === "header") {
    return (
      <button
        type="button"
        className="v2-appearance-dot"
        data-v2-appearance
        aria-label={APPEARANCE_COPY.open}
        title={APPEARANCE_COPY.open}
        onClick={(event) => openPanel(event.currentTarget)}
      >
        {/* The current accent, so the control says what it is about. It is a
            mark rather than text, so the raw accent is right here. */}
        <span style={{ background: accent }} />
      </button>
    );
  }

  return (
    <button
      type="button"
      className="v2-rail-appearance"
      data-v2-appearance
      onClick={(event) => openPanel(event.currentTarget)}
    >
      {APPEARANCE_COPY.open}
    </button>
  );
}
