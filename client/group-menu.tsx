import { useEffect, useState } from "react";
import { Modal, Pressable, Text, useWindowDimensions, View } from "react-native";
import { GROUP_COLORS, type GroupColor } from "../shared/settings.ts";
import { useText } from "./text.ts";
import { groupColor, type Themed, tint } from "./ui.tsx";
import { captureEscape, contextMenu, passContextMenu } from "./web.ts";

/** Screen position of a group name. The menu opens right below it, or above when there is no room below */
export interface Anchor {
  x: number;
  top: number;
  bottom: number;
}

/** Menu for right-clicking or long-pressing a group name. Colors apply at once; name and delete go to the group editor */
export function GroupMenu({
  theme,
  anchor,
  color,
  onColor,
  onEdit,
  onClose,
}: Themed & {
  anchor: Anchor;
  color: GroupColor;
  onColor(color: GroupColor): void;
  /** Absent for Ungrouped, which cannot be renamed or deleted */
  onEdit?(): void;
  onClose(): void;
}) {
  const { foreground, border, surface1, accent } = theme.colors;
  const { t } = useText();
  const [hovered, setHovered] = useState(false);
  // Hidden until measured so it does not flicker while moving into place
  const [height, setHeight] = useState(0);
  const screen = useWindowDimensions();
  const below = anchor.bottom + 2 + height <= screen.height - 8;
  useEffect(() => captureEscape(onClose), [onClose]);
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <Pressable accessibilityLabel={t("groups.closeMenu")} onPress={onClose} {...passContextMenu(onClose)} style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }} />
      <View
        role="menu"
        // No browser context menu over the menu
        {...contextMenu(() => {})}
        onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
        style={{
          position: "absolute",
          top: below ? anchor.bottom + 2 : anchor.top - height - 2,
          opacity: height ? 1 : 0,
          left: anchor.x,
          padding: 6,
          gap: 2,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: border,
          backgroundColor: surface1,
          shadowColor: "#000",
          shadowOpacity: 0.18,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
          elevation: 8,
        }}
      >
        <View style={{ flexDirection: "row", gap: 4, padding: 4 }}>
          {GROUP_COLORS.map((item) => (
            <Pressable
              key={item}
              role="radio"
              aria-checked={item === color}
              accessibilityLabel={t(`colors.${item}`)}
              onPress={() => onColor(item)}
              style={{
                width: 26,
                height: 26,
                borderRadius: 13,
                alignItems: "center",
                justifyContent: "center",
                borderWidth: 2,
                borderColor: item === color ? foreground : "transparent",
              }}
            >
              <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: groupColor(theme, item) }} />
            </Pressable>
          ))}
        </View>
        {onEdit ? (
          <Pressable
            role="menuitem"
            accessibilityLabel={t("groups.editMenu")}
            onPress={onEdit}
            onHoverIn={() => setHovered(true)}
            onHoverOut={() => setHovered(false)}
            style={{
              minHeight: 32,
              justifyContent: "center",
              paddingHorizontal: 8,
              borderRadius: 6,
              backgroundColor: hovered ? tint(theme, 0.08, accent) : "transparent",
            }}
          >
            <Text style={{ fontSize: 14, color: foreground }}>{t("groups.editMenu")}</Text>
          </Pressable>
        ) : null}
      </View>
    </Modal>
  );
}
