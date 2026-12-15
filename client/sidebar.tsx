import { type PluginSidebarViewProps, useProjects } from "@getpaseo/plugin/client";
import { Icon, Loading, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { RANK_KEY, UNGROUPED } from "../shared/settings.ts";
import { moveTrail, useCommands, useGroupData, useNow, useRows, useTrail, useVisit } from "./data.ts";
import {
  buildSections,
  COUNTED,
  type CountedStatus,
  countStatuses,
  dropRanks,
  groupOf,
  groupPatch,
  isUnfinished,
  matchesName,
  nextToCheck,
  type Place,
  type Row,
  type Section,
  stepTo,
} from "./model.ts";
import { type Anchor, GroupMenu } from "./group-menu.tsx";
import { GroupEditor } from "./groups-screen.tsx";
import { startInGroup } from "./new-workspace.tsx";
import { SectionHeader, TaskRow } from "./task-row.tsx";
import { useText } from "./text.ts";
import { Button, groupColor, IconButton, LoadError, StatusDot, TextButton, type Themed, tint } from "./ui.tsx";
import { captureEscape, type DropTarget, eased, enableListDrag, enableMoveKeys, fadeIn, mark, modifierSign, revealRow, useSlides } from "./web.ts";
import { WorkspaceMenu } from "./workspace-menu.tsx";

/** Grouped sidebar that replaces the default list. The user selects it in Settings > Sidebar > View */
export function GroupSidebar({
  theme,
  layout,
  active,
  navigation,
  dismiss,
  openGroups,
}: PluginSidebarViewProps & { openGroups(): void }) {
  const data = useGroupData();
  const rows = useRows();
  const projects = useProjects();
  const now = useNow();
  const commands = useCommands();
  const toast = useToast();
  const { t } = useText();
  const [showOlder, setShowOlder] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<CountedStatus | null>(null);
  const [pickedKeys, setPicked] = useState<string[]>([]);
  const [numbered, setNumbered] = useState(false);
  const [menu, setMenu] = useState<{ keys: string[]; confirming: boolean } | null>(null);
  const [editingGroup, setEditingGroup] = useState<string | null>(null);
  const [groupMenu, setGroupMenu] = useState<{ section: Section; anchor: Anchor } | null>(null);
  const [dragging, setDrag] = useState<{ keys: readonly string[]; target: DropTarget; dropped?: Row[] } | null>(null);
  // After a drop, keep showing it until the saved value reaches the list. Clearing it earlier makes the row flash in place before moving
  const drag = dragging?.dropped && dragging.dropped !== rows ? null : dragging;
  const list = useRef<ScrollView>(null);

  const { groups, options, view } = data;
  const touch = layout.compact || layout.platform !== "web";
  const activeKey = active.workspace?.key ?? null;
  const manual = options.sort === "manual";
  const trail = useTrail();
  useVisit("task", activeKey);

  const counts = countStatuses(rows);
  // Return to the full list when the filtered status drops to zero or the counts are hidden
  if (chosen && (counts[chosen] === 0 || !options.showCounts)) setChosen(null);
  // Opening a workspace to review clears its Review status at once, so the open workspace is never filtered out by status
  const matches = (row: Row) => matchesName(row, query) && (!chosen || row.indicator === chosen || row.ref.key === activeKey);
  const base = { rows, groups, options, activeKey, now, ungroupedName: t("ungrouped") };
  const filtering = Boolean(chosen || query.trim());
  const sections = buildSections({ ...base, collapsed: view.collapsed, showOlder, only: filtering ? matches : null });
  /** Order on screen */
  const order = sections.flatMap((section) => section.rows);
  const picked = order.filter((row) => pickedKeys.includes(row.ref.key));
  const menuRows = rows.filter((row) => menu?.keys.includes(row.ref.key));
  const edited = groups.find((group) => group.id === editingGroup);

  const toggle = ({ id, collapsed }: Section) => {
    const others = sections.map((section) => section.id).filter((other) => other !== id);
    const kept = view.collapsed.filter((other) => other !== id);
    void data.saveView({ collapsed: !collapsed ? [...kept, id] : options.accordion ? others : kept });
  };
  const manage = () => {
    openGroups();
    dismiss();
  };
  /** The section + button. New workspace needs a project: the group's first workspace, then the open workspace, then the first project */
  const adder = (section: Section) => {
    const project = section.all[0]?.project ?? rows.find((row) => row.ref.key === activeKey)?.project ?? projects[0];
    if (!project) return undefined;
    return () => {
      void data.saveView({ lastGroup: section.id });
      startInGroup(section.id, () => navigation.openProject(project));
    };
  };

  const open = (row: Row) => {
    setPicked([]);
    navigation.openWorkspace(row.ref);
  };
  const press = (row: Row, add: boolean) => {
    const { key } = row.ref;
    if (!add) open(row);
    else setPicked(pickedKeys.includes(key) ? pickedKeys.filter((other) => other !== key) : [...pickedKeys, key]);
  };
  const rowAt = (place: Place) => (place.kind === "task" ? rows.find((row) => row.ref.key === place.value) : undefined);
  /** Current place. null on screens that are not recorded, such as Settings */
  const here: Place | null = activeKey ? { kind: "task", value: activeKey } : null;
  /** Place to go back (-1) or forward (1) to, or null */
  const beyond = (by: 1 | -1) => {
    const at = stepTo(trail, by, here, (place) => Boolean(rowAt(place)));
    const row = trail.places[at] && rowAt(trail.places[at]);
    if (!row) return null;
    const go = () => {
      moveTrail({ ...trail, at });
      open(row);
    };
    return { title: row.title, go };
  };
  const back = beyond(-1);
  const forward = beyond(1);
  /** All selected workspaces when this one is selected, otherwise just this one */
  const together = (row: Row) => (picked.includes(row) ? picked : [row]);
  const openMenu = (targets: readonly Row[], confirming = false) => setMenu({ keys: targets.map((row) => row.ref.key), confirming });

  const archive = (targets: readonly Row[]) => {
    setMenu(null);
    setPicked([]);
    const gone = targets.filter((row) => !row.worktree);
    // Archiving the open workspace moves to a neighbor, like the default sidebar
    const at = order.findIndex((row) => row.ref.key === activeKey);
    const stays = (row: Row) => !gone.includes(row);
    const next = order.slice(at + 1).find(stays) ?? order.slice(0, Math.max(at, 0)).findLast(stays);
    if (gone.some((row) => row.ref.key === activeKey) && next) navigation.openWorkspace(next.ref);
    void commands.archive(gone).then((done) => {
      if (done && gone.length < targets.length) toast.show(t("sidebar.worktreeLeft", { count: targets.length - gone.length }));
    });
  };
  const askArchive = (targets: readonly Row[]) => {
    const risky = targets.length > 1 || targets.some(isUnfinished);
    if (options.confirmArchive === "always" || (options.confirmArchive === "running" && risky)) openMenu(targets, true);
    else archive(targets);
  };

  const drop = async (keys: readonly string[], target: DropTarget | null) => {
    const moved = order.filter((row) => keys.includes(row.ref.key));
    const section = sections.find((item) => item.id === target?.group);
    if (!target || moved.length === 0 || !section) return setDrag(null);
    const patches = new Map<Row, Record<string, string | number | null>>();
    if (manual)
      for (const { row, rank } of dropRanks(section.all, moved, target.after, Date.now())) patches.set(row, { [RANK_KEY]: rank });
    for (const row of moved)
      if (groupOf(row, groups) !== section.id) patches.set(row, { ...patches.get(row), ...groupPatch(section.id) });
    if (patches.size === 0) return setDrag(null);
    setDrag({ keys, target, dropped: rows });
    if (!(await commands.saveRows(patches))) setDrag(null);
  };

  const seen = useRef(new Set<string>());
  // Lets listeners registered once always see the current list
  const latest = useRef({ drop, together: (_key: string): readonly string[] => [], next() {}, openAt(_index: number) {}, go(_by: 1 | -1) {} });
  latest.current = {
    drop,
    together: (key) => (pickedKeys.includes(key) ? picked.map((row) => row.ref.key) : [key]),
    next() {
      // Searches everything, folded groups included, even while filtering
      const all = buildSections({ ...base, collapsed: [], showOlder: [] }).flatMap((section) => section.all);
      const row = nextToCheck(all, activeKey, seen.current);
      if (row) open(row);
      else toast.show(t("sidebar.nothingToCheck"));
    },
    openAt(index) {
      const row = order[index];
      if (row) open(row);
    },
    go: (by) => (by < 0 ? back : forward)?.go(),
  };
  useEffect(
    () =>
      enableListDrag(list.current, {
        together: (key) => latest.current.together(key),
        move: (keys, target) => setDrag({ keys, target }),
        end: (keys, target) => void latest.current.drop(keys, target),
      }),
    [data.loading],
  );
  useEffect(
    () =>
      enableMoveKeys(options.listKeys, {
        next: () => latest.current.next(),
        open: (index) => latest.current.openAt(index),
        go: (by) => latest.current.go(by),
        hold: setNumbered,
      }),
    [options.listKeys],
  );
  const picking = picked.length > 0;
  useEffect(() => (picking && !menu ? captureEscape(() => setPicked([])) : undefined), [picking, menu]);
  // Runs before useSlides, since a row mid-slide would scroll to its old position
  useLayoutEffect(() => revealRow(list.current, activeKey), [activeKey]);
  useSlides(list);

  const hintOf = (name: string, place: { title: string } | null, key: string) =>
    [place ? `${name}: ${place.title}` : name, options.listKeys ? `(${modifierSign()}${key})` : ""].join(" ").trim();

  if (data.loading) return <Loading />;
  return (
    <View {...mark("list")} style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", minHeight: 40, paddingLeft: touch ? 12 : 8, paddingRight: 8, gap: 4 }}>
        {touch ? null : (
          <View style={{ flexDirection: "row" }}>
            <IconButton theme={theme} icon="ArrowLeft" label={t("sidebar.back")} hint={hintOf(t("sidebar.back"), back, "[")} size={28} disabled={!back} onPress={() => back?.go()} />
            <IconButton theme={theme} icon="ArrowRight" label={t("sidebar.forward")} hint={hintOf(t("sidebar.forward"), forward, "]")} size={28} disabled={!forward} onPress={() => forward?.go()} />
          </View>
        )}
        <SearchField theme={theme} touch={touch} query={query} onChange={setQuery} />
        <TextButton
          theme={theme}
          label={t("sidebar.manage")}
          spokenLabel={t("app.manage")}
          onPress={manage}
          style={{ minHeight: touch ? 44 : 28, paddingHorizontal: 8 }}
        />
      </View>
      {options.showCounts ? (
        <StatusCounts theme={theme} touch={touch} counts={counts} chosen={chosen} onChoose={(status) => setChosen(status === chosen ? null : status)} />
      ) : null}
      <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 16 }}>
        {data.error ? <LoadError theme={theme} message={data.error} onRetry={data.retry} /> : null}
        {groups.length === 0 && !data.error ? (
          <View style={{ padding: 12, gap: 12, marginBottom: 8, borderRadius: 8, backgroundColor: tint(theme, 0.04) }}>
            <Text style={{ fontSize: 13, lineHeight: 18, color: theme.colors.foreground }}>{t("sidebar.empty")}</Text>
            <Button theme={theme} label={t("sidebar.firstGroup")} tone="primary" onPress={manage} />
          </View>
        ) : null}
        <View style={{ gap: 8 }}>
          {sections.map((section) => {
            const olderShown = showOlder.includes(section.id);
            return (
              <View
                key={section.id}
                {...mark("group", section.id)}
                // Drop target group. With manual order, the drop line also marks the spot inside it
                style={{ ...eased("background-color"), borderRadius: 8, backgroundColor: drag?.target.group === section.id ? tint(theme, 0.06) : "transparent" }}
              >
                <SectionHeader
                  theme={theme}
                  section={section}
                  touch={touch}
                  onToggle={filtering ? undefined : () => toggle(section)}
                  onAdd={adder(section)}
                  onMenu={(anchor) => setGroupMenu({ section, anchor })}
                />
                {section.rows.map((row) => {
                  const index = order.indexOf(row);
                  return (
                    <TaskRow
                      key={row.ref.key}
                      theme={theme}
                      row={row}
                      options={options}
                      now={now}
                      touch={touch}
                      active={row.ref.key === activeKey}
                      picked={picked.includes(row)}
                      number={numbered && index < 9 ? index + 1 : null}
                      dragged={drag?.keys.includes(row.ref.key) ?? false}
                      onPress={(add) => press(row, add)}
                      onMenu={() => openMenu(together(row))}
                      onArchive={() => askArchive([row])}
                    />
                  );
                })}
                {section.older > 0 && !section.collapsed ? (
                  <TextButton
                    theme={theme}
                    label={olderShown ? t("sidebar.foldOld") : t("sidebar.moreOld", { count: section.older })}
                    spokenLabel={
                      olderShown
                        ? t("sidebar.foldOldSpoken", { group: section.name })
                        : t("sidebar.moreOldSpoken", { group: section.name, count: section.older })
                    }
                    onPress={() => setShowOlder(olderShown ? showOlder.filter((id) => id !== section.id) : [...showOlder, section.id])}
                    style={{ minHeight: touch ? 44 : 28, paddingLeft: 48 }}
                  />
                ) : null}
              </View>
            );
          })}
        </View>
        {query.trim() && order.length === 0 ? (
          <Text style={{ marginTop: 8, paddingHorizontal: 8, paddingVertical: 4, fontSize: 13, color: theme.colors.foregroundMuted }}>{t("sidebar.noMatch")}</Text>
        ) : null}
        {manual && drag ? (
          <View
            style={{
              ...eased("top"),
              position: "absolute",
              left: 8,
              right: 8,
              top: drag.target.y,
              height: 2,
              backgroundColor: groupColor(theme, sections.find((section) => section.id === drag.target.group)?.color ?? "gray"),
              pointerEvents: "none",
            }}
          />
        ) : null}
      </ScrollView>
      {picking ? (
        <View
          ref={fadeIn}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingVertical: 8,
            paddingLeft: 16,
            paddingRight: 8,
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
          }}
        >
          <Text accessibilityRole="alert" style={{ flex: 1, fontSize: 13, color: theme.colors.foreground }}>{t("selected", { count: picked.length })}</Text>
          <Button theme={theme} label={t("sidebar.menu")} spokenLabel={t("sidebar.menuSpoken")} onPress={() => openMenu(picked)} />
          <Button theme={theme} label={t("sidebar.unpick")} spokenLabel={t("sidebar.unpickSpoken")} onPress={() => setPicked([])} />
        </View>
      ) : null}
      {menu && menuRows.length > 0 ? (
        <WorkspaceMenu
          theme={theme}
          rows={menuRows}
          groups={groups}
          confirming={menu.confirming}
          onAskArchive={() => askArchive(menuRows)}
          onArchive={() => archive(menuRows)}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {groupMenu ? (
        <GroupMenu
          theme={theme}
          anchor={groupMenu.anchor}
          color={groupMenu.section.color}
          onColor={(color) => {
            setGroupMenu(null);
            const { id } = groupMenu.section;
            void (id === UNGROUPED
              ? data.saveOptions({ ungroupedColor: color })
              : data.saveGroups(groups.map((group) => (group.id === id ? { ...group, color } : group))));
          }}
          onEdit={
            groupMenu.section.id === UNGROUPED
              ? undefined
              : () => {
                  setEditingGroup(groupMenu.section.id);
                  setGroupMenu(null);
                }
          }
          onClose={() => setGroupMenu(null)}
        />
      ) : null}
      {edited ? (
        <GroupEditor
          theme={theme}
          group={edited}
          groups={groups}
          count={rows.filter((row) => groupOf(row, groups) === edited.id).length}
          saving={data.saving}
          onSave={async (group) => {
            if (await data.saveGroups(groups.map((item) => (item.id === group.id ? group : item)))) setEditingGroup(null);
          }}
          onDelete={async () => {
            if (await data.saveGroups(groups.filter((item) => item.id !== edited.id))) setEditingGroup(null);
          }}
          onClose={() => setEditingGroup(null)}
        />
      ) : null}
    </View>
  );
}

function SearchField({
  theme,
  touch,
  query,
  onChange,
}: Themed & { touch: boolean; query: string; onChange(query: string): void }) {
  const { foreground, foregroundMuted, accent } = theme.colors;
  const { t } = useText();
  const [focused, setFocused] = useState(false);
  return (
    <View
      style={{
        flex: 1,
        minWidth: 0,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        height: touch ? 40 : 30,
        paddingLeft: 8,
        paddingRight: 4,
        borderRadius: 8,
        ...eased("border-color"),
        borderWidth: 1,
        borderColor: focused ? accent : "transparent",
        backgroundColor: tint(theme, 0.05),
      }}
    >
      <Icon name="Search" size={14} color={foregroundMuted} />
      <TextInput
        accessibilityLabel={t("sidebar.search")}
        placeholder={t("sidebar.search")}
        placeholderTextColor={foregroundMuted}
        value={query}
        onChangeText={onChange}
        onKeyPress={({ nativeEvent }) => (nativeEvent.key === "Escape" ? onChange("") : undefined)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{ flex: 1, minWidth: 0, height: "100%", fontSize: 13, color: foreground, outlineWidth: 0 }}
      />
      {query ? <IconButton theme={theme} icon="X" label={t("sidebar.clearSearch")} size={touch ? 32 : 22} onPress={() => onChange("")} /> : null}
    </View>
  );
}

/** Counts by status. Press one to show only that status, press again for all */
function StatusCounts({
  theme,
  touch,
  counts,
  chosen,
  onChoose,
}: Themed & { touch: boolean; counts: Record<CountedStatus, number>; chosen: CountedStatus | null; onChoose(status: CountedStatus): void }) {
  const { t } = useText();
  const [hovered, setHovered] = useState<CountedStatus | null>(null);
  const shown = COUNTED.filter((status) => counts[status] > 0);
  const height = touch ? 44 : 26;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 2, paddingHorizontal: 12, paddingBottom: 8 }}>
      {shown.length === 0 ? (
        <Text style={{ fontSize: 12, lineHeight: height, paddingLeft: 4, color: theme.colors.foregroundMuted }}>{t("sidebar.nothingToCheck")}</Text>
      ) : null}
      {shown.map((status) => (
        <Pressable
          key={status}
          accessibilityRole="button"
          accessibilityLabel={t("sidebar.onlyStatus", { status: t(`status.${status}`), count: counts[status] })}
          aria-pressed={status === chosen}
          onPress={() => onChoose(status)}
          onHoverIn={() => setHovered(status)}
          onHoverOut={() => setHovered(null)}
          style={{
            ...eased("background-color"),
            height,
            flexDirection: "row",
            alignItems: "center",
            paddingRight: 8,
            borderRadius: 6,
            backgroundColor: status === chosen ? tint(theme, 0.12) : status === hovered ? tint(theme, 0.05) : "transparent",
          }}
        >
          <StatusDot theme={theme} status={status} />
          <Text style={{ fontSize: 12, color: status === chosen ? theme.colors.foreground : theme.colors.foregroundMuted }}>
            {`${t(`status.${status}`)} ${counts[status]}`}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
