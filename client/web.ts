import { type RefObject, useLayoutEffect, useRef } from "react";
import { type GestureResponderEvent, Platform, type PointerEvent, type ScrollView, type ViewStyle } from "react-native";
import { slides, type Spots } from "./model.ts";

/** Where a dragged workspace will land */
export interface DropTarget {
  /** Section ID */
  group: string;
  /** Right below this workspace. null is the top of the section */
  after: string | null;
  /** Position of the line that marks the spot, in px from the top of the list content */
  y: number;
}

/** Marks elements this file looks up. On the web they become data-list, data-group and data-row attributes */
export function mark(name: "list" | "group" | "row", value = "") {
  return { dataSet: { [name]: value } };
}

// Just the DOM shapes this file uses. Adding DOM to tsconfig would let code that crashes on phones compile
interface DomEvent {
  readonly type: string;
  readonly target: DomNode;
  readonly button: number;
  readonly buttons: number;
  readonly pointerId: number;
  readonly pointerType: string;
  readonly clientX: number;
  readonly clientY: number;
  readonly key: string;
  readonly code: string;
  readonly repeat: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}
interface DomTarget {
  addEventListener(type: string, listener: (event: DomEvent) => void, capture?: boolean): void;
  removeEventListener(type: string, listener: (event: DomEvent) => void, capture?: boolean): void;
}
interface DomNode extends DomTarget {
  readonly dataset: Record<string, string | undefined>;
  readonly firstElementChild: DomNode | null;
  readonly style: Record<string, string>;
  popover: string;
  scrollTop: number;
  readonly offsetTop: number;
  textContent: string | null;
  title: string;
  animate(frames: object[], options: object): { startTime: number; cancel(): void };
  append(...children: DomNode[]): void;
  remove(): void;
  /** Missing in older browsers */
  showPopover?(): void;
  closest(selector: string): DomNode | null;
  dispatchEvent(event: object): boolean;
  querySelectorAll(selector: string): Iterable<DomNode>;
  getBoundingClientRect(): { top: number; bottom: number; right: number; height: number };
  scrollIntoView(options: { block: "nearest" }): void;
  setPointerCapture(pointerId: number): void;
}
declare const window: DomTarget & {
  matchMedia(query: string): { readonly matches: boolean };
  readonly innerWidth: number;
  readonly innerHeight: number;
};
declare const document: { readonly body: DomNode; createElement(tag: string): DomNode; elementFromPoint(x: number, y: number): DomNode | null };
declare const MouseEvent: new (type: string, init: object) => object;
declare const navigator: { readonly userAgent: string };

/** Registers capture-phase listeners on the window. Returns the remover */
function listen(listeners: Record<string, (event: DomEvent) => void>): () => void {
  for (const [type, listener] of Object.entries(listeners)) window.addEventListener(type, listener, true);
  return () => {
    for (const [type, listener] of Object.entries(listeners)) window.removeEventListener(type, listener, true);
  };
}

/** No motion in the phone app or when the OS has Reduce motion on */
const canMove = () => Platform.OS === "web" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Style that briefly animates changes of the given properties */
export function eased(...properties: string[]): ViewStyle {
  return canMove() ? ({ transitionProperty: properties.join(", "), transitionDuration: "140ms", transitionTimingFunction: "ease-out" } as ViewStyle) : {};
}

/** Fades in when it appears */
export function fadeIn(node: unknown): void {
  if (canMove()) (node as DomNode | null)?.animate([{ opacity: 0, offset: 0 }], { duration: 140, easing: "ease-out" });
}

/** Pulses slowly between faint and full. Returns the stopper */
export function pulse(node: unknown): () => void {
  if (!canMove() || !node) return () => {};
  const beat = (node as DomNode).animate([{ opacity: 1 }, { opacity: 0.35 }], { duration: 900, easing: "ease-in-out", direction: "alternate", iterations: Infinity });
  // Starting at 0 keeps every running dot pulsing in step
  beat.startTime = 0;
  return () => beat.cancel();
}

/** Slides groups and rows moved by folding, sorting, dragging or archiving from the old position to the new one */
export function useSlides(list: RefObject<ScrollView | null>): void {
  const before = useRef<Spots | null>(null);
  useLayoutEffect(() => {
    const root = Platform.OS === "web" ? (list.current?.getScrollableNode() as DomNode | undefined) : undefined;
    if (!root) return;
    const nodes = new Map<string, DomNode>();
    const now: Spots = { groups: new Map(), rows: new Map() };
    for (const section of root.querySelectorAll("[data-group]")) {
      const id = section.dataset.group ?? "";
      nodes.set(id, section);
      now.groups.set(id, section.offsetTop);
      for (const row of section.querySelectorAll("[data-row]")) {
        const key = row.dataset.row ?? "";
        nodes.set(key, row);
        now.rows.set(key, { group: id, top: section.offsetTop + row.offsetTop });
      }
    }
    if (before.current && canMove())
      for (const [key, by] of slides(before.current, now)) {
        const node = nodes.get(key);
        if (by === null) fadeIn(node);
        // A change during a slide adds to the remaining motion instead of jumping
        else node?.animate([{ transform: `translateY(${by}px)` }, { transform: "translateY(0)" }], { duration: 180, easing: "ease-out", composite: "add" });
      }
    before.current = now;
  });
}

/** Pointer travel needed before a press counts as a drag */
const START_DISTANCE = 4;
/** Scrolls when the pointer is this close to the top or bottom edge */
const SCROLL_EDGE = 48;
const SCROLL_STEP = 8;

/**
 * Makes list workspaces draggable with the mouse. `move` runs whenever the drop spot changes, `end` once on drop
 * (`target`) or cancel (`null`). `together` gives the workspaces that move along. Returns the remover
 */
export function enableListDrag(
  list: ScrollView | null,
  on: {
    together(key: string): readonly string[];
    move(keys: readonly string[], target: DropTarget): void;
    end(keys: readonly string[], target: DropTarget | null): void;
  },
): () => void {
  if (Platform.OS !== "web" || !list) return () => {};
  const root = list.getScrollableNode() as DomNode;
  let release = () => {};

  const press = (down: DomEvent) => {
    const row = down.target.closest("[data-row]");
    const key = row?.dataset.row;
    if (!row || !key || down.button !== 0 || down.pointerType !== "mouse") return;
    release();
    let releaseEscape = () => {};
    let phase: "pressed" | "dragging" | "cancelled" = "pressed";
    let y = down.clientY;
    let keys: readonly string[] = [key];
    let target: DropTarget | null = null;

    const track = () => {
      const next = targetAt(root, keys, y);
      if (!next || next.y === target?.y) return;
      target = next;
      on.move(keys, next);
    };
    const move = (event: DomEvent) => {
      // The button was released outside the window, so pointerup never came
      if (event.buttons === 0) return finish(event);
      y = event.clientY;
      if (phase !== "pressed" || Math.hypot(event.clientX - down.clientX, y - down.clientY) < START_DISTANCE) return;
      phase = "dragging";
      keys = on.together(key);
      // Keeps other rows from reacting as hovered during a drag
      row.setPointerCapture(down.pointerId);
      releaseEscape = claimEscape();
    };
    const keydown = (event: DomEvent) => {
      if (event.key !== "Escape" || phase === "pressed") return;
      event.stopPropagation();
      if (phase === "dragging") on.end(keys, null);
      phase = "cancelled";
    };
    const finish = (event: DomEvent) => {
      release();
      if (phase === "pressed") return;
      // Keeps the click the browser sends right after release from opening the workspace
      const swallow = (click: DomEvent) => click.stopPropagation();
      window.addEventListener("click", swallow, true);
      setTimeout(() => window.removeEventListener("click", swallow, true));
      if (phase !== "dragging") return;
      track();
      on.end(keys, event.type === "pointerup" ? target : null);
    };
    // Scrolling changes the drop spot even with a still pointer, so track on a timer, not on pointer moves
    const follow = setInterval(() => {
      if (phase !== "dragging") return;
      const { top, bottom } = root.getBoundingClientRect();
      if (y < top + SCROLL_EDGE) root.scrollTop -= SCROLL_STEP;
      else if (y > bottom - SCROLL_EDGE) root.scrollTop += SCROLL_STEP;
      track();
    }, 16);

    const unlisten = listen({ pointermove: move, pointerup: finish, pointercancel: finish, keydown });
    release = () => {
      releaseEscape();
      clearInterval(follow);
      unlisten();
    };
  };

  // Keeps text from being selected as the pointer crosses rows during a drag
  root.style.userSelect = "none";
  root.addEventListener("pointerdown", press);
  return () => {
    release();
    root.removeEventListener("pointerdown", press);
  };
}

/** Scrolls the open workspace's row into view, such as after a shortcut or back and forward */
export function revealRow(list: ScrollView | null, key: string | null): void {
  if (Platform.OS !== "web" || !list) return;
  for (const row of (list.getScrollableNode() as DomNode).querySelectorAll("[data-row]"))
    if (row.dataset.row === key) row.scrollIntoView({ block: "nearest" });
}

/** Drop spot for the pointer's vertical position `y`. Positions are measured each time, so it stays right if the list changes mid-drag */
function targetAt(root: DomNode, keys: readonly string[], y: number): DropTarget | null {
  // Between sections or outside the list, the nearest section
  let section: DomNode | null = null;
  let nearest = Infinity;
  for (const item of root.querySelectorAll("[data-group]")) {
    const { top, bottom } = item.getBoundingClientRect();
    const distance = Math.max(top - y, y - bottom, 0);
    if (distance < nearest) [section, nearest] = [item, distance];
  }
  const header = section?.firstElementChild;
  if (!section || !header) return null;
  let after: string | null = null;
  let line = header.getBoundingClientRect().bottom;
  for (const row of section.querySelectorAll("[data-row]")) {
    if (keys.includes(row.dataset.row ?? "")) continue;
    const { top, bottom, height } = row.getBoundingClientRect();
    if (y < top + height / 2) break;
    [after, line] = [row.dataset.row ?? null, bottom];
  }
  return { group: section.dataset.group ?? "", after, y: line - root.getBoundingClientRect().top + root.scrollTop };
}

/**
 * Keeps Esc for this list. Otherwise the Paseo shortcut takes it first and interrupts the open workspace's agent.
 * Paseo passes Esc on only while a popover is open, so an invisible popover is shown. Returns the remover
 */
function claimEscape(): () => void {
  const claim = document.createElement("div");
  claim.popover = "manual";
  claim.style.display = "none";
  document.body.append(claim);
  claim.showPopover?.();
  return () => claim.remove();
}

/** Calls `run` on Esc instead of interrupting the open workspace's agent. Returns the remover */
export function captureEscape(run: () => void): () => void {
  if (Platform.OS !== "web") return () => {};
  const release = claimEscape();
  const unlisten = listen({
    keydown: (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      run();
    },
  });
  return () => {
    release();
    unlisten();
  };
}

/** Tooltip in the OS default style, shown on hover */
export function titled(text: string) {
  return {
    ref: (node: unknown) => {
      if (Platform.OS === "web" && node) (node as DomNode).title = text;
    },
  };
}


/** Whether the click had ⌘ (Ctrl on Windows and Linux) held */
export function withCommand(event: GestureResponderEvent): boolean {
  const { metaKey, ctrlKey } = event as unknown as Partial<DomEvent>;
  return Boolean(metaKey || ctrlKey);
}

/** Props that call `open` on right-click instead of the browser menu */
export function contextMenu(open: () => void) {
  return {
    onContextMenu: (event: DomEvent) => {
      event.preventDefault();
      open();
    },
  };
}

/** A right-click on the area under the menu closes it and passes the right-click to what was below */
export function passContextMenu(close: () => void) {
  if (Platform.OS !== "web") return {};
  return {
    onContextMenu: (event: DomEvent) => {
      event.preventDefault();
      const { clientX, clientY } = event;
      close();
      // Find the element at that spot after the menu is gone
      requestAnimationFrame(() =>
        document
          .elementFromPoint(clientX, clientY)
          ?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX, clientY, button: 2 })),
      );
    },
  };
}

/** Content of the hover card. Empty fields are not drawn */
export interface Card {
  title: string;
  /** Model, effort, context size */
  facts: string;
  talk: { label: string; text: string; lines: number }[];
  /** Folder, start time, number of conversations */
  footer: string[];
}
export interface CardColors {
  surface: string;
  border: string;
  text: string;
  muted: string;
}
const CARD_WIDTH = 360;

let dropCard = () => {};
/** Removes the card that is shown or about to show */
export const closeCard = () => dropCard();

/**
 * Shows a card beside the hovered row after `delay` ms. Pressing, typing or scrolling removes it.
 * The sidebar cannot draw outside itself, so the card is attached to body. A popover would keep Paseo from
 * receiving Esc, so the open workspace's agent could not be interrupted
 */
export function openCardSoon(event: PointerEvent, delay: number, read: () => Promise<Card>, colors: CardColors): void {
  closeCard();
  const { currentTarget: row, pointerType } = event as unknown as { currentTarget: DomNode; pointerType: string };
  if (Platform.OS !== "web" || pointerType !== "mouse" || delay === 0) return;
  let node: DomNode | null = null;
  let closed = false;
  const timer = setTimeout(async () => {
    const card = await read();
    // The card was closed while loading
    if (closed) return;
    node = drawCard(card, colors);
    document.body.append(node);
    fadeIn(node);
    const { height } = node.getBoundingClientRect();
    const right = (row.closest("[data-list]") ?? row).getBoundingClientRect().right;
    node.style.left = `${Math.min(right + 8, window.innerWidth - CARD_WIDTH - 8)}px`;
    node.style.top = `${Math.max(8, Math.min(row.getBoundingClientRect().top, window.innerHeight - height - 8))}px`;
  }, delay);
  const close = () => {
    closed = true;
    clearTimeout(timer);
    node?.remove();
    unlisten();
    dropCard = () => {};
  };
  const unlisten = listen({ pointerdown: close, keydown: close, wheel: close });
  dropCard = close;
}

function drawCard({ title, facts, talk, footer }: Card, colors: CardColors): DomNode {
  const box = (style: Record<string, string>, text?: string) => {
    const node = document.createElement("div");
    Object.assign(node.style, style);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const clamp = (lines: number) => ({ display: "-webkit-box", webkitBoxOrient: "vertical", webkitLineClamp: String(lines), overflow: "hidden" });
  const card = box({
    position: "fixed",
    zIndex: "1000",
    boxSizing: "border-box",
    width: `${CARD_WIDTH}px`,
    padding: "12px 14px",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    pointerEvents: "none",
    borderRadius: "10px",
    border: `1px solid ${colors.border}`,
    background: colors.surface,
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.18)",
    color: colors.text,
    font: "13px/19px system-ui, sans-serif",
    overflowWrap: "anywhere",
  });
  const heading = box({ display: "flex", flexDirection: "column", gap: "2px" });
  heading.append(box({ fontSize: "14px", lineHeight: "20px", fontWeight: "500" }, title));
  if (facts) heading.append(box({ fontSize: "12px", lineHeight: "16px", color: colors.muted }, facts));
  card.append(heading);
  for (const { label, text, lines } of talk) {
    const line = box({ display: "flex", gap: "10px" });
    line.append(box({ flex: "none", fontSize: "12px", color: colors.muted }, label), box(clamp(lines), text));
    card.append(line);
  }
  // No line breaks inside an item
  const last = box({ display: "flex", flexWrap: "wrap", columnGap: "5px", fontSize: "12px", lineHeight: "16px", color: colors.muted });
  last.append(...footer.map((text, index) => box({ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }, index < footer.length - 1 ? `${text} ·` : text)));
  card.append(last);
  return card;
}

/** How long the modifier is held before rows show numbers. Same as the Paseo default list */
const HOLD_DELAY = 150;

/** Modifier for numbers and brackets. Like Paseo: ⌘ in the desktop app, ⌥ in a browser (where ⌘1 switches tabs) */
const onDesktop = () => Platform.OS === "web" && navigator.userAgent.includes("Electron");
export const modifierSign = () => (onDesktop() ? "⌘" : "⌥");

/**
 * Shortcuts for moving between workspaces. ⌘J and the mouse side buttons (back, forward) always work; numbers and
 * brackets only with `moveKeys`. Returns the remover
 */
export function enableMoveKeys(
  moveKeys: boolean,
  on: { next(): void; open(index: number): void; go(by: 1 | -1): void; hold(held: boolean): void },
): () => void {
  if (Platform.OS !== "web") return () => {};
  const desktop = onDesktop();
  const modifier = desktop ? "Meta" : "Alt";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const letGo = () => {
    clearTimeout(timer);
    on.hold(false);
  };
  const keydown = (event: DomEvent) => {
    const take = (run: () => void) => {
      event.preventDefault();
      event.stopPropagation();
      run();
    };
    if (event.code === "KeyJ" && event.metaKey && !event.altKey && !event.ctrlKey && !event.shiftKey) return take(on.next);
    if (!moveKeys) return;
    if (event.key === modifier && !event.repeat) timer = setTimeout(() => on.hold(true), HOLD_DELAY);
    const pressed = desktop ? event.metaKey && !event.altKey : event.altKey && !event.metaKey;
    if (!pressed || event.ctrlKey || event.shiftKey) return;
    const digit = /^Digit([1-9])$/.exec(event.code)?.[1];
    if (digit) take(() => on.open(Number(digit) - 1));
    else if (event.code === "BracketLeft") take(() => on.go(-1));
    else if (event.code === "BracketRight") take(() => on.go(1));
  };
  const sideButton = (event: DomEvent) => {
    if (event.button !== 3 && event.button !== 4) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.type === "mouseup") on.go(event.button === 3 ? -1 : 1);
  };
  const unlisten = listen({
    keydown,
    keyup: (event) => (event.key === modifier ? letGo() : undefined),
    blur: letGo,
    mousedown: sideButton,
    mouseup: sideButton,
  });
  return () => {
    clearTimeout(timer);
    unlisten();
  };
}
