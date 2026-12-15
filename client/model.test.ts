import assert from "node:assert/strict";
import { test } from "node:test";
import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import type { Talk } from "../shared/rpc.ts";
import { GROUP_KEY, type Group, optionSettings, type Options, RANK_KEY, UNGROUPED } from "../shared/settings.ts";
import {
  buildSections,
  contextLabel,
  countStatuses,
  defaultGroup,
  dropRanks,
  folderLabel,
  isUnfinished,
  matchesName,
  modelLabel,
  nameError,
  nextToCheck,
  ownTalks,
  type Place,
  type Row,
  slides,
  sortRows,
  type Spots,
  stepTo,
  timeLabel,
  toRow,
  type Trail,
  visit,
  withTalks,
} from "./model.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NOW = Date.parse("2026-12-03T09:00:00+09:00");
const groups: Group[] = [
  { id: "a", name: "Work", color: "blue" },
  { id: "b", name: "Personal", color: "gray" },
];

/** A workspace created `age` milliseconds ago */
function row(id: string, age: number, patch: { metadata?: object; indicator?: string; title?: string; prompt?: number } = {}): Row {
  const at = (value: number) => new Date(NOW - value).toISOString();
  return toRow({
    ref: { kind: "workspace", key: id, hostId: "mac", id },
    project: { kind: "project", key: "home", hostId: "mac", id: "home" },
    projectDisplayName: "home",
    title: patch.title ?? id,
    name: "home",
    kind: "directory",
    indicator: patch.indicator ?? "done",
    createdAt: at(age),
    lastPromptAt: patch.prompt === undefined ? null : at(patch.prompt),
    statusEnteredAt: at(age),
    metadata: patch.metadata ?? {},
  } as unknown as PluginWorkspaceSnapshot);
}

function sections(
  rows: Row[],
  patch: { options?: Partial<Options>; collapsed?: string[]; showOlder?: string[]; active?: string; only?: (row: Row) => boolean } = {},
) {
  return buildSections({
    rows,
    groups,
    options: { ...optionSettings.schema.parse({}), ...patch.options },
    collapsed: patch.collapsed ?? [],
    showOlder: patch.showOlder ?? [],
    activeKey: patch.active ?? null,
    now: NOW,
    only: patch.only,
    ungroupedName: "미지정",
  });
}
const keys = (rows: Row[]) => rows.map((item) => item.ref.key);
const inGroup = (group: string, rank?: number) => ({
  metadata: { [GROUP_KEY]: group, ...(rank === undefined ? {} : { [RANK_KEY]: rank }) },
});

test("workspaces of a deleted group show under Ungrouped", () => {
  const list = sections([row("x", 1, inGroup("gone")), row("y", 2, inGroup("a"))]);
  assert.deepEqual(list.map((section) => [section.id, keys(section.rows)]), [["a", ["y"]], ["b", []], [UNGROUPED, ["x"]]]);
});

test("Ungrouped hides when empty and follows the position option", () => {
  assert.deepEqual(sections([row("y", 1, inGroup("a"))]).map((section) => section.id), ["a", "b"]);
  assert.deepEqual(sections([row("x", 1)], { options: { ungroupedAt: "top" } }).map((section) => section.id), [UNGROUPED, "a", "b"]);
});

test("Ungrouped name color follows the option", () => {
  const rest = (options = {}) => sections([row("x", 1)], { options }).find((section) => section.id === UNGROUPED)?.color;
  assert.equal(rest(), "gray");
  assert.equal(rest({ ungroupedColor: "teal" }), "teal");
});

test("hide empty groups", () => {
  assert.deepEqual(sections([row("y", 1, inGroup("a"))], { options: { hideEmptyGroups: true } }).map((section) => section.id), ["a"]);
});

test("sort: manual order without drags matches newest first", () => {
  const rows = [row("old", 3 * DAY, { title: "가", prompt: 0 }), row("new", 1, { title: "다" }), row("mid", DAY, { title: "나" })];
  assert.deepEqual(keys(sortRows(rows, "manual")), ["new", "mid", "old"]);
  assert.deepEqual(keys(sortRows(rows, "created")), ["new", "mid", "old"]);
  assert.deepEqual(keys(sortRows(rows, "used")), ["old", "new", "mid"]);
  assert.deepEqual(keys(sortRows(rows, "name")), ["old", "mid", "new"]);
});

test("a collapsed group shows only the open workspace and its most urgent status", () => {
  const rows = [
    row("run", 1, { ...inGroup("a"), indicator: "running" }),
    row("review", 2, { ...inGroup("a"), indicator: "attention" }),
    row("open", 3, inGroup("a")),
  ];
  const [group] = sections(rows, { collapsed: ["a"], active: "open" });
  assert.deepEqual([group?.collapsed, keys(group?.rows ?? []), group?.all.length, group?.urgent], [true, ["open"], 3, "attention"]);
  const [hidden] = sections(rows, { collapsed: ["a"], active: "open", options: { showActive: false } });
  assert.deepEqual(keys(hidden?.rows ?? []), []);
  const [failed] = sections([...rows, row("bad", 4, { ...inGroup("a"), indicator: "failed" })]);
  assert.equal(failed?.urgent, "failed");
  const [input] = sections([...rows, row("ask", 5, { ...inGroup("a"), indicator: "needs_input" })]);
  assert.equal(input?.urgent, "needs_input");
});

test("folding old workspaces skips running and open ones", () => {
  const rows = [
    row("fresh", 2 * DAY),
    row("old", 4 * DAY),
    row("old-running", 5 * DAY, { indicator: "running" }),
    row("old-open", 6 * DAY),
  ];
  const options = { hideDoneAfter: "3" as const };
  const section = sections(rows, { options, active: "old-open" }).at(-1);
  assert.deepEqual([keys(section?.rows ?? []), section?.older], [["fresh", "old-running", "old-open"], 1]);
  const shown = sections(rows, { options, active: "old-open", showOlder: [UNGROUPED] }).at(-1);
  assert.deepEqual([keys(shown?.rows ?? []), shown?.older], [["fresh", "old", "old-running", "old-open"], 1]);
  assert.equal(sections(rows).at(-1)?.older, 0);
});

/** Order after applying a drop and sorting again */
function afterDrop(all: Row[], moved: Row | Row[], after: string | null): string[] {
  const list = [moved].flat();
  const ranks = new Map(dropRanks(all, list, after, NOW).map((change) => [change.row.ref.key, change.rank]));
  const next = [...all.filter((item) => !list.includes(item)), ...list].map((item) => ({ ...item, rank: ranks.get(item.ref.key) ?? item.rank }));
  return keys(sortRows(next, "manual"));
}

test("drag: between, top, bottom, and from another group", () => {
  const all = [row("1", MINUTE), row("2", 2 * MINUTE), row("3", 3 * MINUTE), row("4", 4 * MINUTE)];
  const [first, second, , last] = all as [Row, Row, Row, Row];
  assert.deepEqual(afterDrop(all, last, "1"), ["1", "4", "2", "3"]);
  assert.deepEqual(afterDrop(all, last, null), ["4", "1", "2", "3"]);
  assert.deepEqual(afterDrop(all, first, "4"), ["2", "3", "4", "1"]);
  assert.deepEqual(afterDrop(all, second, "3"), ["1", "3", "2", "4"]);
  assert.deepEqual(afterDrop(all, row("new", 9 * DAY), "2"), ["1", "2", "new", "3", "4"]);
  assert.deepEqual(afterDrop([], first, null), ["1"]);
  assert.equal(dropRanks(all, [last], "1", NOW).length, 1);
});

test("drag: dropping in place saves nothing", () => {
  const all = [row("1", 1), row("2", 2), row("3", 3)];
  const [first, second] = all as [Row, Row];
  assert.deepEqual(dropRanks(all, [second], "1", NOW), []);
  assert.deepEqual(dropRanks(all, [first], null, NOW), []);
});

test("drag: lands at the drop point even between equal ranks", () => {
  const same = NOW - DAY;
  const all = [row("1", 0, inGroup("a", same)), row("2", 0, inGroup("a", same)), row("3", 0, inGroup("a", same - 1))];
  const moved = all[2] as Row;
  assert.deepEqual(afterDrop(all, moved, "1"), ["1", "3", "2"]);
  assert.equal(dropRanks(all, [moved], "1", NOW).length, 3);
});

test("drag: repeated drops at the same point keep the order", () => {
  let all = [row("top", MINUTE), row("bottom", 2 * MINUTE)];
  for (let index = 0; index < 200; index += 1) {
    const moved = row(`n${index}`, index);
    const ranks = new Map(dropRanks(all, [moved], "top", NOW).map((change) => [change.row.ref.key, change.rank]));
    all = sortRows([...all, moved].map((item) => ({ ...item, rank: ranks.get(item.ref.key) ?? item.rank })), "manual");
    assert.deepEqual(keys(all).slice(0, 2), ["top", `n${index}`]);
  }
  assert.equal(all.at(-1)?.ref.key, "bottom");
});

test("drag: lands right below the chosen row even with a hidden one after it", () => {
  const all = [row("1", 1), row("hidden", 2), row("3", 3)];
  assert.deepEqual(afterDrop(all, all[2] as Row, "1"), ["1", "3", "hidden"]);
});

test("a workspace created after a move to the top goes above it", () => {
  const all = [row("1", 1), row("2", 2)];
  const [change] = dropRanks(all, [all[1] as Row], null, NOW);
  assert.ok((change?.rank ?? Infinity) < NOW + 1);
});

test("time labels", () => {
  const label = (age: number) => timeLabel(NOW - age, NOW);
  assert.deepEqual([label(0), label(5 * MINUTE), label(2 * 60 * MINUTE), label(3 * DAY)], ["now", "5m", "2h", "3d"]);
  assert.equal(label(8 * DAY), "11/25");
  assert.equal(label(-MINUTE), "now");
});

test("group name check", () => {
  assert.equal(nameError("New group", groups, "미지정"), null);
  assert.equal(nameError("  ", groups, "미지정"), "empty");
  assert.equal(nameError("가".repeat(41), groups, "미지정"), "long");
  assert.equal(nameError(" work ", groups, "미지정"), "taken");
  assert.equal(nameError("Work", groups, "미지정", "a"), null);
  assert.equal(nameError("미지정", groups, "미지정"), "taken");
  assert.equal(nameError("ungrouped", groups, "Ungrouped"), "taken");
});

test("default group of a new workspace", () => {
  const options = (value: string) => ({ ...optionSettings.schema.parse({}), defaultGroup: value });
  assert.equal(defaultGroup(options(UNGROUPED), "a", groups), UNGROUPED);
  assert.equal(defaultGroup(options("last"), "a", groups), "a");
  assert.equal(defaultGroup(options("last"), "gone", groups), UNGROUPED);
  assert.equal(defaultGroup(options("b"), "a", groups), "b");
  assert.equal(defaultGroup(options("gone"), "a", groups), UNGROUPED);
});

test("drag: several workspaces move together and keep their list order", () => {
  const all = [row("1", MINUTE), row("2", 2 * MINUTE), row("3", 3 * MINUTE), row("4", 4 * MINUTE)];
  const pick = (...ids: string[]) => all.filter((item) => ids.includes(item.ref.key));
  assert.deepEqual(afterDrop(all, pick("1", "3"), "4"), ["2", "4", "1", "3"]);
  assert.deepEqual(afterDrop(all, pick("2", "4"), null), ["2", "4", "1", "3"]);
  assert.deepEqual(afterDrop(all, pick("3", "4"), "1"), ["1", "3", "4", "2"]);
  assert.deepEqual(afterDrop(all, [...pick("4"), row("new", 9 * DAY)], "1"), ["1", "4", "new", "2", "3"]);
  assert.deepEqual(dropRanks(all, pick("2", "3"), "1", NOW), []);
  const same = [row("a", 0, inGroup("a", 5)), row("b", 0, inGroup("a", 5)), row("c", 0, inGroup("a", 4)), row("d", 0, inGroup("a", 3))];
  assert.deepEqual(afterDrop(same, same.slice(2), "a"), ["a", "c", "d", "b"]);
});

test("counts by status", () => {
  const rows = ["attention", "attention", "running", "done"].map((indicator, index) => row(`${index}`, index, { indicator }));
  assert.deepEqual(countStatuses(rows), { needs_input: 0, failed: 0, attention: 2, running: 1, waiting: 0 });
});

test("waiting for background work is unfinished but does not need a reply", () => {
  const waiting = row("pending", 5 * DAY, { ...inGroup("a"), indicator: "waiting" });
  const rows = [waiting, row("done", DAY, inGroup("a"))];
  assert.equal(countStatuses(rows).waiting, 1);
  assert.equal(sections(rows, { collapsed: ["a"] })[0]?.urgent, "waiting");
  assert.equal(sections(rows, { options: { hideDoneAfter: "3" } })[0]?.older, 0);
  assert.equal(isUnfinished(waiting), true);
  assert.equal(nextToCheck(rows, null, new Set()), null);
});

test("an unrecognized Paseo status never becomes a translation or color key", () => {
  const item = row("new", 5 * DAY, { ...inGroup("a"), indicator: "unrecognized" });
  assert.equal(item.indicator, "unknown");
  assert.equal(isUnfinished(item), true);
  assert.equal(sections([item], { collapsed: ["a"] })[0]?.urgent, "unknown");
  assert.equal(sections([item], { options: { hideDoneAfter: "3" } })[0]?.rows.length, 1);
  assert.equal(nextToCheck([item], null, new Set()), null);
});

test("terminal workspace status follows the claude session", () => {
  const talk = (kind: Talk["kind"], state: Talk["state"], age: number): Talk => ({ workspaceId: "1", kind, id: `${kind}${age}`, state, usedAt: NOW - age });
  const seen = (indicator: string, ...talks: Talk[]) => {
    const item = withTalks(row("1", DAY, { indicator }), talks);
    return [item.indicator, NOW - item.activeAt];
  };
  // Paseo sees a terminal showing a question as running, and one idle for 60 seconds after finishing as needing input
  assert.deepEqual(seen("running", talk("terminal", "waiting", 5)), ["needs_input", 5]);
  assert.deepEqual(seen("needs_input", talk("terminal", "idle", 70)), ["attention", 70]);
  // The time must be the same before and after 60 seconds so a visited workspace is not checked again
  assert.deepEqual(seen("attention", talk("terminal", "idle", 70)), ["attention", 70]);
  assert.deepEqual(seen("running", talk("terminal", "busy", 5)), ["running", DAY]);
  assert.deepEqual(seen("done", talk("terminal", "idle", 5)), ["done", DAY]);
  // If an agent may be the one asking, keep the Paseo status
  assert.deepEqual(seen("needs_input", talk("terminal", "idle", 5), talk("agent", "idle", 9)), ["needs_input", DAY]);
  assert.deepEqual(seen("done", talk("agent", "idle", 5), talk("terminal", "waiting", 9)), ["needs_input", 9]);
  assert.deepEqual(seen("needs_input"), ["needs_input", DAY]);
});

test("an agent started in another workspace counts there, a helper in the same workspace is left out", () => {
  const agent = (id: string, workspaceId: string, parent: string | null = null) => ({
    talk: { workspaceId, kind: "agent", id, state: "idle", usedAt: NOW } as const,
    parent,
  });
  const talks = ownTalks([agent("helper", "w1", "main"), agent("main", "w1"), agent("sent", "w2", "main")]);
  assert.deepEqual(talks.map((talk) => talk.id), ["main", "sent"]);
});

test("recent use includes typing in a terminal", () => {
  const talk = (kind: Talk["kind"], age: number): Talk => ({ workspaceId: "1", kind, id: kind, state: "idle", usedAt: NOW - age });
  const used = (item: Row, ...talks: Talk[]) => NOW - withTalks(item, talks).usedAt;
  assert.equal(used(row("1", DAY), talk("terminal", 5)), 5);
  assert.equal(used(row("1", DAY, { prompt: 3 }), talk("terminal", 5)), 3);
  // For agents, the time of the prompt, not of the reply
  assert.equal(used(row("1", DAY, { prompt: 9 }), talk("agent", 5)), 9);
  assert.equal(used(row("1", DAY)), DAY);
});

test("card labels: model, context, folder", () => {
  assert.equal(modelLabel("claude-opus-5-5", "max"), "opus 5.5 max");
  assert.equal(modelLabel("claude-sonnet-5-20260101", ""), "sonnet 5");
  assert.equal(modelLabel("claude-haiku-5-5-20260301", "low"), "haiku 5.5 low");
  assert.equal(modelLabel("kimi-code/k3.1-pro", ""), "kimi-code/k3.1-pro");
  assert.equal(modelLabel("", ""), "");
  assert.deepEqual([324_100, 8_400, 9_700, 0].map((tokens) => contextLabel(tokens, "ko")), ["32만", "8천", "1만", ""]);
  assert.deepEqual([324_100, 8_400, 0].map((tokens) => contextLabel(tokens, "en")), ["324K", "8K", ""]);
  assert.deepEqual(["/Users/me/a/b", "/Users/me", "/Users", "/tmp"].map(folderLabel), ["~/a/b", "~", "/Users", "/tmp"]);
});

test("name search matches workspaces that contain every word", () => {
  const item = row("1", 1, { title: "web-app 로그인 화면 검토" });
  for (const query of ["", "  ", "로그인", "검토 WEB-APP", " 로그 "]) assert.ok(matchesName(item, query), query);
  for (const query of ["로그인 버튼", "api-app"]) assert.ok(!matchesName(item, query), query);
});

test("filtering searches collapsed groups and old workspaces, and hides groups with no match", () => {
  const rows = [
    row("old", 9 * DAY, inGroup("a")),
    row("new", 1, inGroup("a")),
    row("other", 1, inGroup("b")),
    row("none", 1),
  ];
  const list = sections(rows, { collapsed: ["a"], options: { hideDoneAfter: "3" }, only: (item) => item.ref.key === "old" });
  assert.deepEqual(list.map((section) => [section.id, section.collapsed, keys(section.rows), section.older]), [["a", false, ["old"], 0]]);
});

test("next to check: needs input, then failed, then review, then wraps around", () => {
  const review = row("review", 1, { indicator: "attention" });
  const ask = row("ask", 2, { indicator: "needs_input" });
  const bad = row("bad", 3, { indicator: "failed" });
  const last = row("last", 4, { indicator: "attention" });
  const order = [review, ask, bad, last, row("run", 5, { indicator: "running" }), row("done", 6)];
  // Workspaces that become done when opened drop out, ones needing input stay
  const seen = new Set<string>();
  const visited: string[] = [];
  let left = order;
  let active: string | null = null;
  for (let press = 0; press < 5; press += 1) {
    const next = nextToCheck(left, active, seen);
    visited.push(next?.ref.key ?? "none");
    active = next?.ref.key ?? active;
    if (next && next !== ask) left = left.map((item) => (item === next ? { ...item, indicator: "done" as const } : item));
  }
  assert.deepEqual(visited, ["ask", "bad", "review", "last", "ask"]);
  assert.equal(nextToCheck([ask], "ask", new Set()), null);
  assert.equal(nextToCheck([row("done", 1)], null, new Set()), null);
  // A workspace whose status changed after the visit is checked again
  const again = { ...ask, activeAt: ask.activeAt + 1 };
  const once = new Set<string>();
  nextToCheck([ask, review], null, once);
  assert.equal(nextToCheck([again, review], null, once)?.ref.key, "ask");
});

test("back and forward: same rules as browser history", () => {
  const at = (value: string): Place => ({ kind: "task", value });
  const names = (trail: Trail) => trail.places.map((place) => place.value).join("");
  const any = () => true;
  let trail: Trail = { places: [], at: -1 };
  assert.equal(stepTo(trail, -1, null, any), -1);
  for (const value of ["a", "b", "b", "c"]) trail = visit(trail, at(value));
  assert.deepEqual([names(trail), trail.at], ["abc", 2]);
  assert.deepEqual([stepTo(trail, -1, at("c"), any), stepTo(trail, 1, at("c"), any)], [1, -1]);
  // From a screen that is not recorded (settings and so on), go to the last place
  assert.equal(stepTo(trail, -1, null, any), 2);
  // Archived workspaces are skipped. If the current place comes up after a skip, it is skipped too
  assert.equal(stepTo(trail, -1, at("c"), ({ value }) => value !== "b"), 0);
  assert.equal(stepTo({ places: [at("a"), at("b"), at("a")], at: 2 }, -1, at("a"), ({ value }) => value !== "b"), -1);
  // A place reached by going back is not recorded again. Opening another place from there clears the forward places
  const back = { ...trail, at: 1 };
  assert.equal(visit(back, at("b")), back);
  assert.deepEqual([names(visit(back, at("d"))), visit(back, at("d")).at], ["abd", 2]);
  for (let index = 0; index < 60; index += 1) trail = visit(trail, at(`${index}`));
  assert.deepEqual([trail.places.length, trail.at, trail.places.at(-1)?.value], [50, 49, "59"]);
});

test("moved rows and groups slide by the offset from their old spot, new ones get null", () => {
  const spots = (groups: [string, number][], rows: [string, string, number][]): Spots => ({
    groups: new Map(groups),
    rows: new Map(rows.map(([key, group, top]) => [key, { group, top }])),
  });
  const before = spots([["a", 0], ["b", 100]], [["a1", "a", 30], ["a2", "a", 60], ["b1", "b", 130]]);
  // Collapse a: b moves up 60, and b1 moves with b so it does not slide on its own
  assert.deepEqual([...slides(before, spots([["a", 0], ["b", 40]], [["b1", "b", 70]]))], [["b", 60]]);
  // Move a2 to the top of b: subtract the 30 that b moves up
  assert.deepEqual(
    [...slides(before, spots([["a", 0], ["b", 70]], [["a1", "a", 30], ["a2", "b", 100], ["b1", "b", 130]]))],
    [["b", 30], ["a2", -70], ["b1", -30]],
  );
  // Expand again
  assert.deepEqual([...slides(spots([["a", 0]], []), spots([["a", 0]], [["a1", "a", 30]]))], [["a1", null]]);
  assert.deepEqual([...slides(before, before)], []);
});
