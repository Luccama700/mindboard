"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";

import {
  APPEARANCE_COPY,
  DEFAULT_APPEARANCE,
  isDarkBackground,
  pageAdjustment,
} from "@/app/lib/v2/view/appearance";
import {
  DENSITIES,
  DENSITY_NAMES,
  GLOWS,
  GLOW_NAMES,
  LOOK_COPY,
  MAX_PALETTES,
  PRESETS,
  TEXT_NAMES,
  TEXT_SIZES,
  activePreset,
  choosePreset,
  named,
  paletteFrom,
  pickDensity,
  pickGlow,
  pickMain,
  pickNow,
  pickPlace,
  pickText,
  placeColour,
  resolveLook,
  sameLook,
  wear,
  type LookAppearance,
} from "@/app/lib/v2/view/look";
import { readPalettes, writePalettes } from "./look-palettes";
import { boardPlaces } from "./look-places";
import { LookPreview } from "./look-preview";

const FOCUSABLE = [
  "button:not([disabled])",
  "input:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

/** One choice out of a few: a row of buttons, the one that is on pressed. */
function Segments<T extends string>({
  label,
  values,
  names,
  value,
  onPick,
}: {
  label: string;
  values: readonly T[];
  names: Record<T, string>;
  value: T;
  onPick: (value: T) => void;
}) {
  return (
    <div className="v2-panel-group" role="group" aria-label={label}>
      <p className="v2-panel-label">{label}</p>
      <div className="v2-look-segments">
        {values.map((item) => (
          <button key={item} type="button" aria-pressed={item === value} onClick={() => onPick(item)}>
            {names[item]}
          </button>
        ))}
      </div>
    </div>
  );
}

function ColourField({
  label,
  value,
  onPick,
}: {
  label: string;
  value: string;
  onPick: (value: string) => void;
}) {
  return (
    <label className="v2-field">
      <span>{label}</span>
      <input
        type="color"
        value={value.toLowerCase()}
        onChange={(event) => onPick(event.target.value)}
      />
    </label>
  );
}

/** A palette as a button: its page, its accent and its now, and its name. */
function Swatch({
  name,
  colours,
  pressed,
  onPick,
}: {
  name: string;
  colours: readonly string[];
  pressed: boolean;
  onPick: () => void;
}) {
  return (
    <button type="button" className="v2-swatch" aria-pressed={pressed} onClick={onPick}>
      {/* Marks, not text, so the palette's own colours are shown as they are. */}
      <span className="v2-swatch-colours" aria-hidden="true">
        {colours.map((colour, index) => (
          <span key={index} style={{ background: colour }} />
        ))}
      </span>
      <span className="v2-swatch-name">{name}</span>
    </button>
  );
}

/**
 * The colours panel: ready made palettes, every colour one by one, a palette
 * from one colour, glow, text size and spacing, palettes saved by name, and two
 * ways back (as it was when the panel opened, and the default).
 *
 * It is a real panel rather than a popover: a heading, labelled inputs, a close
 * button, focus kept inside while it is open and handed back to whichever
 * control opened it. It is NOT portalled to the body, because every selector and
 * every token in v2.css starts at `[data-v2-root]`: outside that element the
 * panel would have no palette at all.
 *
 * Changes apply as they are picked, which is the whole point of a colour
 * control: the page behind the panel is the preview, and a strip at the panel's
 * top is another for a phone, where the panel covers most of the page. So there
 * is no Apply, and the stored value is written on every change.
 */
export function AppearancePanel({
  appearance,
  kept,
  onChoose,
  onClose,
}: {
  appearance: LookAppearance;
  /** False when the browser would not store the last choice. */
  kept: boolean;
  onChoose: (next: LookAppearance) => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement | null>(null);
  /** What was on when the panel opened: Put back returns to it. */
  const [before] = useState(appearance);
  const [places] = useState(() => boardPlaces(document.querySelector("[data-v2-root]")));
  /** The place whose colour was changed last: the preview draws it first. */
  const [touched, setTouched] = useState<string | null>(null);
  const [palettes, setPalettes] = useState(readPalettes);
  const [name, setName] = useState("");
  const [saveNote, setSaveNote] = useState("");
  const nameField = useRef<HTMLInputElement | null>(null);
  const look = resolveLook(appearance);
  const { background, accent } = look;
  const preset = activePreset(appearance);
  /** null for every built-in scheme and every pair that can carry text. */
  const adjusted = pageAdjustment(background, accent);

  // The panel itself takes focus rather than its first control, so the heading
  // is what a screen reader reads out and Tab then lands on the first choice.
  useEffect(() => {
    panel.current?.focus();
  }, []);

  /**
   * Escape and the Tab trap listen on the DOCUMENT, not on the panel.
   *
   * On the panel they only worked while focus was inside it, and focus leaves:
   * the veil catches clicks but is not focusable, so a press on it dropped focus
   * to the body and from there Escape did nothing and Tab walked the page behind
   * a window calling itself modal. Listening on the document means Escape closes
   * from wherever focus is, and a Tab from outside brings focus back to the first
   * control (Shift+Tab to the last) instead of leaking.
   *
   * Capture phase, and the event is stopped: one Escape, one close.
   */
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const node = panel.current;
      if (node === null) return;

      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;

      const inside = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (inside.length === 0) return;
      const first = inside[0];
      const last = inside[inside.length - 1];
      const active = document.activeElement;
      const within = active instanceof Node && node.contains(active);

      // Outside the panel, or on the panel's own container: put focus on an edge
      // rather than letting the browser walk on from wherever it is.
      if (!within || active === node) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  /**
   * A press on the veil itself closes the panel, through the same path the Close
   * button takes, so focus goes back to the control that opened it.
   *
   * mouseDOWN rather than click, and only when the press lands on the veil
   * itself: a drag that starts on a control inside the panel and ends outside it
   * must not close anything, and a press inside must not bubble into a close.
   *
   * KNOWN COST, ACCEPTED: dismissing the browser's own colour popup by pressing
   * on the page also presses the veil, so the panel closes too. Colours apply as
   * they are picked, so nothing is lost by that.
   *
   * The default is prevented because a press's own default action moves focus
   * to the nearest focusable ancestor of whatever was pressed, and the veil has
   * none: left alone, the browser would drop focus on the body straight after
   * onClose handed it back to the opener.
   */
  const onVeilPress = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    onClose();
  };

  // The one colour is the accent on screen: a palette made from it keeps it as
  // its accent, so there is nothing else to remember.
  const makeFrom = (colour: string, dark: boolean) =>
    onChoose(paletteFrom(appearance, colour, dark));
  const dark = isDarkBackground(background);

  /** What is saved now, or what this panel holds where the browser refused to keep it. */
  const palettesNow = () => (saveNote === LOOK_COPY.notSaved ? palettes : readPalettes());

  const save = () => {
    const mine = named(appearance, name);
    const called = mine.look?.name;
    if (called === undefined) {
      setSaveNote(LOOK_COPY.noName);
      nameField.current?.focus();
      return;
    }
    // Read again: another tab may have saved or removed one since this opened,
    // and the whole list is written back.
    const others = palettesNow().filter((item) => item.look?.name !== called);
    if (others.length >= MAX_PALETTES) {
      setSaveNote(LOOK_COPY.full);
      return;
    }
    const next = [...others, mine];
    setSaveNote(writePalettes(next) ? "" : LOOK_COPY.notSaved);
    setPalettes(next);
    setName("");
    onChoose(mine);
  };

  const remove = (called: string) => {
    const next = palettesNow().filter((item) => item.look?.name !== called);
    setSaveNote(writePalettes(next) ? "" : LOOK_COPY.notSaved);
    setPalettes(next);
    // The button that was pressed is gone with its row.
    panel.current?.focus();
  };

  return (
    <div className="v2-sheet" role="presentation" onMouseDown={onVeilPress}>
      <div
        className="v2-panel v2-look"
        role="dialog"
        aria-modal="true"
        aria-labelledby="v2-appearance-title"
        tabIndex={-1}
        ref={panel}
      >
        <div className="v2-look-top">
          <div className="v2-panel-top">
            <h2 id="v2-appearance-title">{APPEARANCE_COPY.title}</h2>
            <div className="v2-look-tools">
              {!sameLook(before, appearance) && (
                <button
                  type="button"
                  className="v2-quiet"
                  onClick={() => {
                    onChoose(before);
                    panel.current?.focus();
                  }}
                >
                  {LOOK_COPY.undo}
                </button>
              )}
              <button type="button" className="v2-quiet" onClick={onClose}>
                {APPEARANCE_COPY.close}
              </button>
            </div>
          </div>
          <LookPreview
            places={[
              ...places.filter((place) => place.id === touched),
              ...places.filter((place) => place.id !== touched),
            ]}
          />
        </div>

        <div className="v2-panel-group" role="group" aria-labelledby="v2-appearance-schemes">
          <p className="v2-panel-label" id="v2-appearance-schemes">
            {APPEARANCE_COPY.schemes}
          </p>
          <div className="v2-swatches">
            {PRESETS.map((item) => (
              <Swatch
                key={item.id}
                name={item.name}
                colours={[item.background, item.accent, item.now ?? item.accent]}
                pressed={preset?.id === item.id}
                onPick={() => onChoose(choosePreset(appearance, item))}
              />
            ))}
          </div>
        </div>

        <div className="v2-panel-group" role="group" aria-labelledby="v2-appearance-one">
          <p className="v2-panel-label" id="v2-appearance-one">
            {LOOK_COPY.one}. {LOOK_COPY.oneHint}
          </p>
          <div className="v2-fields">
            <ColourField
              label={LOOK_COPY.oneColour}
              value={accent}
              onPick={(colour) => makeFrom(colour, dark)}
            />
          </div>
          <div className="v2-look-segments">
            <button type="button" onClick={() => makeFrom(accent, true)}>
              {LOOK_COPY.dark}
            </button>
            <button type="button" onClick={() => makeFrom(accent, false)}>
              {LOOK_COPY.light}
            </button>
          </div>
        </div>

        <div className="v2-panel-group" role="group" aria-labelledby="v2-appearance-custom">
          <p className="v2-panel-label" id="v2-appearance-custom">
            {APPEARANCE_COPY.custom}. {LOOK_COPY.guard}
          </p>
          <div className="v2-fields">
            <ColourField
              label={APPEARANCE_COPY.background}
              value={background}
              onPick={(colour) => onChoose(pickMain(appearance, "background", colour))}
            />
            <ColourField
              label={APPEARANCE_COPY.accent}
              value={accent}
              onPick={(colour) => onChoose(pickMain(appearance, "accent", colour))}
            />
            <ColourField
              label={LOOK_COPY.now}
              value={look.now ?? accent}
              onPick={(colour) => onChoose(pickNow(appearance, colour))}
            />
          </div>
          {/* Said out loud when the painted page is not the one that was picked.
              A background in the middle of the range cannot carry readable text
              at all, so the page is moved the smallest amount that lets it; the
              input above keeps showing exactly the colour he chose, and this
              line is why the page does not match it. Polite, because it appears
              while he is still dragging the picker. */}
          <p className="v2-panel-note" aria-live="polite">
            {adjusted === null ? "" : APPEARANCE_COPY[adjusted]}
          </p>
        </div>

        <div className="v2-panel-group" role="group" aria-labelledby="v2-appearance-places">
          <p className="v2-panel-label" id="v2-appearance-places">
            {LOOK_COPY.places}
          </p>
          <div className="v2-look-places">
            {places.map((place) => (
              <ColourField
                key={place.id}
                label={place.name}
                value={placeColour(look, place.id) ?? accent}
                onPick={(colour) => {
                  setTouched(place.id);
                  onChoose(pickPlace(appearance, place.id, colour));
                }}
              />
            ))}
          </div>
        </div>

        <Segments
          label={LOOK_COPY.glow}
          values={GLOWS}
          names={GLOW_NAMES}
          value={look.glow}
          onPick={(glow) => onChoose(pickGlow(appearance, glow))}
        />
        <Segments
          label={LOOK_COPY.text}
          values={TEXT_SIZES}
          names={TEXT_NAMES}
          value={look.text}
          onPick={(text) => onChoose(pickText(appearance, text))}
        />
        <Segments
          label={LOOK_COPY.density}
          values={DENSITIES}
          names={DENSITY_NAMES}
          value={look.density}
          onPick={(density) => onChoose(pickDensity(appearance, density))}
        />

        <div className="v2-panel-group" role="group" aria-labelledby="v2-appearance-saved">
          <p className="v2-panel-label" id="v2-appearance-saved">
            {LOOK_COPY.saved}
          </p>
          {palettes.map((item) => {
            const called = item.look?.name ?? "";
            const its = resolveLook(item);
            return (
              <div key={called} className="v2-look-saved">
                <Swatch
                  name={called}
                  colours={[its.background, its.accent, its.now ?? its.accent]}
                  pressed={sameLook(wear(appearance, item), appearance)}
                  onPick={() => onChoose(wear(appearance, item))}
                />
                <button
                  type="button"
                  className="v2-quiet"
                  aria-label={`${LOOK_COPY.remove} ${called}`}
                  onClick={() => remove(called)}
                >
                  {LOOK_COPY.remove}
                </button>
              </div>
            );
          })}
          <form
            className="v2-look-saved"
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <input
              ref={nameField}
              className="v2-look-name"
              aria-label={LOOK_COPY.name}
              placeholder={LOOK_COPY.name}
              maxLength={40}
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <button type="submit" className="v2-look-wide">
              {LOOK_COPY.save}
            </button>
          </form>
          <p className="v2-panel-note" role="status">
            {saveNote}
          </p>
        </div>

        <div className="v2-panel-foot">
          <button
            type="button"
            className="v2-go"
            onClick={() => onChoose({ ...DEFAULT_APPEARANCE })}
          >
            {APPEARANCE_COPY.reset}
          </button>
          <p className="v2-panel-note" aria-live="polite">
            {kept ? APPEARANCE_COPY.stored : LOOK_COPY.notSaved}
          </p>
        </div>
      </div>
    </div>
  );
}
