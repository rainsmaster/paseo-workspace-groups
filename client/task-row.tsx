import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Options } from "../shared/settings.ts";
import { useCard } from "./data.ts";
import type { Anchor } from "./group-menu.tsx";
import { type Row, type Section, timeLabel } from "./model.ts";
import { useText } from "./text.ts";
import { groupColor, IconButton, StatusDot, type Themed, tint } from "./ui.tsx";
import { closeCard, contextMenu, eased, mark, openCardSoon, withCommand } from "./web.ts";

export function SectionHeader({
  theme,
  section,
  touch,
  onToggle,
  onAdd,
  onMenu,
}: Themed & {
  section: Section;
  touch: boolean;
  /** Absent while filtering, since every group is expanded then */
  onToggle?(): void;
  onAdd?(): void;
  /** Right-click or long press */
  onMenu?(anchor: Anchor): void;
}) {
  const { foregroundMuted } = theme.colors;
  const { t } = useText();
  const [hovered, setHovered] = useState(false);
  // A folded group hides its rows' states, so show the most urgent one instead
  const urgent = section.collapsed ? section.urgent : null;
  const box = useRef<View>(null);
  const openMenu = () => box.current?.measureInWindow((x, y, _width, height) => onMenu?.({ x, top: y, bottom: y + height }));
  return (
    <View ref={box} {...(onMenu ? contextMenu(openMenu) : {})} style={{ flexDirection: "row", alignItems: "center" }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[section.name, t("workspaces", { count: section.count }), urgent && t(`status.${urgent}`)].filter(Boolean).join(", ")}
        aria-expanded={!section.collapsed}
        disabled={!onToggle}
        onPress={onToggle}
        onLongPress={onMenu ? openMenu : undefined}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        style={{
          ...eased("background-color"),
          flex: 1,
          minWidth: 0,
          minHeight: touch ? 44 : 32,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 8,
          borderRadius: 8,
          backgroundColor: hovered && onToggle ? tint(theme, 0.05) : "transparent",
        }}
      >
        <View style={{ ...eased("transform"), width: 16, alignItems: "center", transform: [{ rotate: section.collapsed ? "0deg" : "90deg" }] }}>
          <Icon name="ChevronRight" size={14} color={foregroundMuted} />
        </View>
        <Text numberOfLines={1} style={{ flex: 1, fontSize: 15, fontWeight: "700", color: groupColor(theme, section.color) }}>
          {section.name}
        </Text>
        {urgent ? <StatusDot theme={theme} status={urgent} /> : null}
        <Text style={{ fontSize: 12, color: foregroundMuted }}>{section.count}</Text>
      </Pressable>
      {onAdd ? (
        <IconButton theme={theme} icon="Plus" label={t("row.add", { group: section.name })} size={touch ? 44 : 28} onPress={onAdd} />
      ) : (
        <View style={{ width: touch ? 44 : 28 }} />
      )}
    </View>
  );
}

export function TaskRow({
  theme,
  row,
  options,
  now,
  touch,
  active,
  picked,
  number,
  dragged,
  onPress,
  onMenu,
  onArchive,
}: Themed & {
  row: Row;
  options: Options;
  now: number;
  touch: boolean;
  active: boolean;
  /** Selected by multi-select */
  picked: boolean;
  /** Shortcut number, present only while the modifier is held */
  number: number | null;
  dragged: boolean;
  /** `add`: ⌘-click */
  onPress(add: boolean): void;
  onMenu(): void;
  onArchive(): void;
}) {
  const { foreground, foregroundMuted, accent, border, surface0 } = theme.colors;
  const { t } = useText();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  // Buttons show on hover or keyboard focus, and always on touch screens or with the always-show option
  const tools = number === null && (touch || options.showTools || hovered || focused);
  const quickArchive = options.archiveButton && !row.worktree;
  const toolSize = touch ? 44 : 24;
  const toolsWidth = toolSize * (quickArchive ? 2 : 1);
  const status = row.indicator === "done" ? null : t(`status.${row.indicator}`);
  const readCard = useCard();
  // The workspace may change between hover and the card showing
  const latest = useRef(row);
  latest.current = row;
  // A row that disappears under the pointer never gets a leave event
  useEffect(() => closeCard, []);
  return (
    <View
      {...mark("row", row.ref.key)}
      {...contextMenu(onMenu)}
      onPointerEnter={(event) => {
        setHovered(true);
        openCardSoon(event, Number(options.hoverCard), () => readCard(latest.current), { surface: surface0, border, text: foreground, muted: foregroundMuted });
      }}
      onPointerLeave={() => {
        setHovered(false);
        closeCard();
      }}
      style={{
        ...eased("background-color", "opacity"),
        justifyContent: "center",
        marginLeft: 16,
        marginBottom: 2,
        borderRadius: 8,
        opacity: dragged ? 0.4 : 1,
        backgroundColor: picked ? tint(theme, 0.28, accent) : active ? tint(theme, 0.1) : hovered ? tint(theme, 0.05) : "transparent",
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[row.title, status, options.showProject ? row.projectName : null].filter(Boolean).join(", ")}
        aria-selected={active}
        aria-pressed={picked}
        onPress={(event) => onPress(withCommand(event))}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          minHeight: (touch ? 44 : 36) - (options.density === "compact" ? 8 : 0),
          paddingVertical: options.density === "compact" ? 2 : 6,
          paddingLeft: 8,
          paddingRight: tools ? toolsWidth + 8 : 12,
        }}
      >
        <StatusDot theme={theme} status={row.indicator} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ fontSize: 14, lineHeight: 20, color: foreground, opacity: active || hovered || picked ? 1 : 0.76 }}>
            {row.title}
          </Text>
          {options.showProject ? (
            <Text numberOfLines={1} style={{ fontSize: 12, lineHeight: 16, color: foregroundMuted }}>
              {row.projectName}
            </Text>
          ) : null}
        </View>
        {number !== null ? (
          <View style={{ width: 18, height: 18, alignItems: "center", justifyContent: "center", borderRadius: 4, borderWidth: 1, borderColor: border }}>
            <Text style={{ fontSize: 11, lineHeight: 14, color: foreground }}>{number}</Text>
          </View>
        ) : options.showTime && (touch || options.showTools || !tools) ? (
          <Text style={{ fontSize: 12, color: foregroundMuted }}>{timeLabel(row.activeAt, now)}</Text>
        ) : null}
      </Pressable>
      <View
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        // Sits in the same column as the section's + button
        style={{ ...eased("opacity"), position: "absolute", right: touch ? 0 : 2, flexDirection: "row", opacity: tools ? 1 : 0 }}
      >
        {quickArchive ? <IconButton theme={theme} icon="Archive" label={t("row.archive", { title: row.title })} size={toolSize} onPress={onArchive} /> : null}
        <IconButton theme={theme} icon="Ellipsis" label={t("row.menu", { title: row.title })} size={toolSize} onPress={onMenu} />
      </View>
    </View>
  );
}
