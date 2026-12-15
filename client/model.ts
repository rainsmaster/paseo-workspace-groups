import type { PluginAgentSnapshot, PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { ProjectRef, WorkspaceRef } from "@getpaseo/plugin/client";
import type { Talk } from "../shared/rpc.ts";
import {
  type Group,
  GROUP_KEY,
  type GroupColor,
  LAST_GROUP,
  NAME_LIMIT,
  type Options,
  RANK_KEY,
  UNGROUPED,
} from "../shared/settings.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Statuses counted at the top of the list, most urgent first */
export const COUNTED = ["needs_input", "failed", "attention", "running", "waiting"] as const;
export type CountedStatus = (typeof COUNTED)[number];
const URGENCY = [...COUNTED, "unknown", "done"] as const;
type RowStatus = (typeof URGENCY)[number];

/** One workspace as the list draws it */
export interface Row {
  ref: WorkspaceRef;
  project: ProjectRef;
  projectName: string;
  title: string;
  /** Workspace folder */
  directory: string;
  worktree: boolean;
  indicator: RowStatus;
  /** Conversations in the workspace, most recently used first */
  talks: readonly Talk[];
  /** Saved group ID. It may name a deleted group, so screens read it through groupOf */
  group: string;
  rank: number;
  createdAt: number;
  /** When the last prompt was sent. For terminals, when the state last changed */
  usedAt: number;
  /** When the current status began. Same as the time in the default sidebar */
  activeAt: number;
}

export function toRow(workspace: PluginWorkspaceSnapshot): Row {
  const createdAt = Date.parse(workspace.createdAt ?? "") || 0;
  const usedAt = Date.parse(workspace.lastPromptAt ?? "") || createdAt;
  const group = workspace.metadata[GROUP_KEY];
  const rank = workspace.metadata[RANK_KEY];
  return {
    ref: workspace.ref,
    project: workspace.project,
    projectName: workspace.projectDisplayName,
    title: workspace.title ?? workspace.name,
    directory: workspace.directory,
    worktree: workspace.kind === "worktree",
    // A newer host can send a status the plugin has no translation or dot for.
    indicator: URGENCY.find((status) => status === workspace.indicator) ?? "unknown",
    talks: [],
    group: typeof group === "string" ? group : UNGROUPED,
    rank: typeof rank === "number" ? rank : createdAt,
    createdAt,
    usedAt,
    activeAt: Date.parse(workspace.statusEnteredAt ?? "") || usedAt,
  };
}

export function toTalk({ workspaceId, id, status, lastActivityAt }: PluginAgentSnapshot): Talk {
  const busy = status === "running" || status === "initializing";
  return { workspaceId, kind: "agent", id, state: busy ? "busy" : "idle", usedAt: Date.parse(lastActivityAt) };
}

/** Drops helper agents working for another agent in the same workspace. An agent started in another workspace counts as that workspace's conversation */
export function ownTalks(agents: readonly { talk: Talk; parent: string | null }[]): Talk[] {
  const places = new Map(agents.map(({ talk }) => [talk.id, talk.workspaceId]));
  return agents.filter(({ talk, parent }) => places.get(parent ?? "") !== talk.workspaceId).map(({ talk }) => talk);
}

/**
 * Attaches conversations to workspaces and corrects the status of terminal workspaces. Paseo reports a terminal claude
 * showing a question as running, and one idle for over 60 seconds as needing input. This turns the first into needs input
 * and the second into review. Paseo knows agent status exactly
 */
export function withTalks(row: Row, talks: readonly Talk[]): Row {
  const claudes = talks.filter((talk) => talk.kind === "terminal");
  // Paseo knows prompt times only for agents
  const joined = { ...row, talks, usedAt: Math.max(row.usedAt, ...claudes.map((talk) => talk.usedAt)) };
  const asking = claudes.find((talk) => talk.state === "waiting");
  if (asking) return { ...joined, indicator: "needs_input", activeAt: asking.usedAt };
  const last = claudes.length === talks.length ? claudes[0] : undefined;
  if (last && (row.indicator === "needs_input" || row.indicator === "attention"))
    return { ...joined, indicator: "attention", activeAt: last.usedAt };
  return joined;
}

const ORDER: Record<Options["sort"], (a: Row, b: Row) => number> = {
  manual: (a, b) => b.rank - a.rank,
  created: (a, b) => b.createdAt - a.createdAt,
  used: (a, b) => b.usedAt - a.usedAt,
  name: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }),
};

/** Ties fall back to the workspace key so rows do not jump when a status changes */
export function sortRows(rows: readonly Row[], sort: Options["sort"]): Row[] {
  return [...rows].sort((a, b) => ORDER[sort](a, b) || (a.ref.key < b.ref.key ? -1 : 1));
}

/** Workspaces of a deleted group count as Ungrouped */
export function groupOf(row: Row, groups: readonly Group[]): string {
  return groups.some((group) => group.id === row.group) ? row.group : UNGROUPED;
}

/** Metadata to save when changing the group. null removes the key */
export function groupPatch(group: string): Record<string, string | null> {
  return { [GROUP_KEY]: group === UNGROUPED ? null : group };
}

/** Keep the archive confirmation for background work and unfamiliar statuses. */
export const isUnfinished = ({ indicator }: Row) =>
  indicator === "running" || indicator === "needs_input" || indicator === "waiting" || indicator === "unknown";

export function countStatuses(rows: readonly Row[]): Record<CountedStatus, number> {
  const counts = { needs_input: 0, failed: 0, attention: 0, running: 0, waiting: 0 };
  for (const { indicator } of rows) {
    if (indicator !== "done" && indicator !== "unknown") counts[indicator]++;
  }
  return counts;
}

/** Whether the name has every word of the query. An empty query matches everything */
export function matchesName(row: Row, query: string): boolean {
  const title = row.title.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => title.includes(word));
}

/**
 * Next workspace to check: needs input, then failed, then review, and list order (`order`) within a status. Opening a
 * workspace that needs input does not clear it, so visited ones go into `seen` and are skipped. Starts over after a full
 * round. null when nothing besides the open workspace needs checking
 */
export function nextToCheck(order: readonly Row[], activeKey: string | null, seen: Set<string>): Row | null {
  // A status change after the visit makes it worth checking again
  const visit = (row: Row) => `${row.ref.key} ${row.indicator} ${row.activeAt}`;
  const queue = COUNTED.slice(0, 3).flatMap((status) => order.filter((row) => row.indicator === status && row.ref.key !== activeKey));
  let next = queue.find((row) => !seen.has(visit(row)));
  if (!next) {
    seen.clear();
    next = queue[0];
  }
  if (!next) return null;
  seen.add(visit(next));
  return next;
}

/** One visited place. `value` is the workspace key */
export interface Place {
  kind: "task";
  value: string;
}
const samePlace = (a: Place | null | undefined, b: Place) => a?.kind === b.kind && a.value === b.value;

/** Same rules as browser history. `at` is the index of the current place */
export interface Trail {
  places: readonly Place[];
  at: number;
}

const TRAIL_LIMIT = 50;

/** Drops the places after the current one and records the new place there. Unchanged when it is the current place */
export function visit(trail: Trail, place: Place): Trail {
  if (samePlace(trail.places[trail.at], place)) return trail;
  const places = [...trail.places.slice(0, trail.at + 1), place].slice(-TRAIL_LIMIT);
  return { places, at: places.length - 1 };
}

/**
 * Index to go back (-1) or forward (1) to, skipping places that cannot open (archived workspaces) and the current one
 * (`here`). -1 when there is none. On a screen that is not recorded, such as Settings (`here` is null), the current
 * place is where back goes
 */
export function stepTo(trail: Trail, by: 1 | -1, here: Place | null, canOpen: (place: Place) => boolean): number {
  let at = here === null && by < 0 ? trail.at : trail.at + by;
  for (; at >= 0 && at < trail.places.length; at += by) {
    const place = trail.places[at];
    if (place && !samePlace(here, place) && canOpen(place)) return at;
  }
  return -1;
}

export interface Section {
  id: string;
  name: string;
  color: GroupColor;
  collapsed: boolean;
  /** Most urgent status in the group */
  urgent: RowStatus;
  /** Workspace count for the header. While filtering, the number of matches */
  count: number;
  /** Every workspace of the group, sorted */
  all: Row[];
  /** Rows to draw now */
  rows: Row[];
  /** Number of old workspaces that fold away, also counted while they are shown */
  older: number;
}

export function buildSections(input: {
  rows: readonly Row[];
  groups: readonly Group[];
  options: Options;
  /** IDs of folded sections */
  collapsed: readonly string[];
  /** IDs of sections showing their old workspaces */
  showOlder: readonly string[];
  activeKey: string | null;
  now: number;
  /** Rows to keep while filtering by status or name. Folded groups and old workspaces are searched too */
  only?: ((row: Row) => boolean) | null;
  /** Name of the ungrouped section in the app language */
  ungroupedName: string;
}): Section[] {
  const { groups, options, activeKey, only } = input;
  const sorted = sortRows(input.rows, options.sort);
  const limit = Number(options.hideDoneAfter) * DAY;
  const isOlder = (row: Row) =>
    limit > 0 && row.indicator === "done" && input.now - row.activeAt >= limit && row.ref.key !== activeKey;

  const section = ({ id, name, color }: Group): Section => {
    const all = sorted.filter((row) => groupOf(row, groups) === id);
    const collapsed = !only && input.collapsed.includes(id);
    const visible = (row: Row) => {
      if (only) return only(row);
      return collapsed ? options.showActive && row.ref.key === activeKey : input.showOlder.includes(id) || !isOlder(row);
    };
    const rows = all.filter(visible);
    return {
      id,
      name,
      color,
      collapsed,
      count: (only ? rows : all).length,
      urgent: URGENCY.find((status) => all.some((row) => row.indicator === status)) ?? "done",
      all,
      rows,
      older: only ? 0 : all.filter(isOlder).length,
    };
  };

  const shown = (item: Section) => (only ? item.rows.length > 0 : item.all.length > 0 || !options.hideEmptyGroups);
  const named = groups.map(section).filter(shown);
  const rest = section({ id: UNGROUPED, name: input.ungroupedName, color: options.ungroupedColor });
  if ((only ? rest.rows : rest.all).length === 0) return named;
  return options.ungroupedAt === "top" ? [rest, ...named] : [...named, rest];
}

/**
 * Ranks to save when `moved` lands right below `after` in `all` (every sorted workspace of the target section).
 * `after` is a workspace that stays, and null is the top. Empty when nothing moves. Usually only the moved workspaces
 * change; when the new ranks cannot fit strictly between the neighbors, the whole section is ranked again
 */
export function dropRanks(
  all: readonly Row[],
  moved: readonly Row[],
  after: string | null,
  now: number,
): { row: Row; rank: number }[] {
  const rest = all.filter((row) => !moved.includes(row));
  const at = after === null ? 0 : rest.findIndex((row) => row.ref.key === after) + 1;
  const next = [...rest.slice(0, at), ...moved, ...rest.slice(at)];
  if (next.length === all.length && next.every((row, index) => row === all[index])) return [];
  const above = rest[at - 1]?.rank;
  const below = rest[at]?.rank;
  const ranks = moved.map((_, index) => {
    // A move to the top takes the current time as its rank, so workspaces created later (rank = creation time) still go above it
    if (above === undefined) return Math.max(now, (below ?? 0) + 1) + moved.length - 1 - index;
    if (below === undefined) return above - MINUTE * (index + 1);
    return above - ((above - below) * (index + 1)) / (moved.length + 1);
  });
  const line = [above ?? Infinity, ...ranks, below ?? -Infinity];
  if (line.every((rank, index) => index === 0 || (line[index - 1] ?? 0) > rank)) return moved.map((row, index) => ({ row, rank: ranks[index] ?? now }));
  return next.map((row, index) => ({ row, rank: now - index * MINUTE }));
}

/** Same units as the default sidebar: now, 5m, 2h, 3d, and month/day from 7 days */
export function timeLabel(at: number, now: number): string {
  const elapsed = now - at;
  if (elapsed < MINUTE) return "now";
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m`;
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h`;
  if (elapsed < 7 * DAY) return `${Math.floor(elapsed / DAY)}d`;
  return dayLabel(at);
}

/** 12/3 */
export function dayLabel(at: number): string {
  const date = new Date(at);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

/** 14:05 */
export function clockLabel(at: number): string {
  const date = new Date(at);
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** `claude-opus-5-5`, `max` → `opus 5.5 max`. Unknown names stay as they are */
export function modelLabel(model: string, effort: string): string {
  const name = model.replace(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/, (_, family, major, minor) => `${family} ${minor ? `${major}.${minor}` : major}`);
  return [name, effort].filter(Boolean).join(" ");
}

/** `324100` → `324K` in English, `32만` in Korean. Empty for 0 */
export function contextLabel(tokens: number, locale: string): string {
  return tokens === 0 ? "" : new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 0 }).format(tokens);
}

/** Shortens the home folder to ~ */
export const folderLabel = (path: string) => path.replace(/^\/Users\/[^/]+/, "~");

/** Why a group cannot have this name, or null when it can */
export function nameError(name: string, groups: readonly Group[], ungroupedName: string, self?: string): "empty" | "long" | "taken" | null {
  const value = name.trim();
  if (!value) return "empty";
  if (value.length > NAME_LIMIT) return "long";
  const taken = [ungroupedName, ...groups.filter((group) => group.id !== self).map((group) => group.name)];
  if (taken.some((item) => item.toLowerCase() === value.toLowerCase())) return "taken";
  return null;
}

/** Choices for picking a group */
export function groupChoices(groups: readonly Group[], ungroupedName: string): { value: string; label: string }[] {
  return [{ value: UNGROUPED, label: ungroupedName }, ...groups.map(({ id, name }) => ({ value: id, label: name }))];
}

/** Group selected when New workspace first opens */
export function defaultGroup(options: Options, lastGroup: string, groups: readonly Group[]): string {
  const wanted = options.defaultGroup === LAST_GROUP ? lastGroup : options.defaultGroup;
  return groups.some((group) => group.id === wanted) ? wanted : UNGROUPED;
}

/** Vertical positions (px) of the groups and rows shown */
export interface Spots {
  groups: Map<string, number>;
  rows: Map<string, { group: string; top: number }>;
}

/** Moved item → distance back to its old position. null for newly shown items. Rows move with their group, so that part is subtracted */
export function slides(before: Spots, after: Spots): Map<string, number | null> {
  const moved = new Map<string, number | null>();
  for (const [id, top] of after.groups) moved.set(id, before.groups.has(id) ? before.groups.get(id)! - top : null);
  for (const [key, { group, top }] of after.rows) {
    const old = before.rows.get(key);
    moved.set(key, old ? old.top - top - (moved.get(group) ?? 0) : null);
  }
  return new Map([...moved].filter(([, by]) => by !== 0));
}
