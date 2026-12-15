import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View, type ViewStyle } from "react-native";
import type { GroupColor } from "../shared/settings.ts";
import type { CountedStatus, Row } from "./model.ts";
import { useText } from "./text.ts";
import { eased, pulse, titled } from "./web.ts";

export interface Themed {
  theme: PluginTheme;
}

/** Theme colors are always #rgb, #rrggbb or #rrggbbaa */
function channels(color: string): [number, number, number] {
  const hex = color.length === 4 ? color.replace(/[0-9a-f]/gi, "$&$&") : color;
  const at = (index: number) => Number.parseInt(hex.slice(index, index + 2), 16);
  return [at(1), at(3), at(5)];
}

function isDark(theme: PluginTheme): boolean {
  const [red, green, blue] = channels(theme.colors.surface0);
  return red * 0.299 + green * 0.587 + blue * 0.114 < 128;
}

/** Faint highlight that works on any background. The plugin theme has no sidebar background color */
export function tint(theme: PluginTheme, opacity: number, color: string = theme.colors.foreground): string {
  return `rgba(${channels(color).join(", ")}, ${opacity})`;
}

/** [light theme, dark theme]. Text contrast of at least 4.8:1 on the sidebar and screen backgrounds */
const GROUP_TONES: Record<Exclude<GroupColor, "gray">, readonly [string, string]> = {
  red: ["#9c433f", "#ea9891"],
  orange: ["#974c12", "#e49f75"],
  yellow: ["#805d00", "#ccae63"],
  green: ["#21763c", "#82c38f"],
  teal: ["#007778", "#57c5c5"],
  blue: ["#2e64a6", "#85b4f0"],
  purple: ["#6e519d", "#bba3e8"],
  pink: ["#94436d", "#e297ba"],
};

export function groupColor(theme: PluginTheme, color: GroupColor): string {
  return color === "gray" ? theme.colors.foregroundMuted : GROUP_TONES[color][isDark(theme) ? 1 : 0];
}

/** Same colors as the status dots of the default sidebar. Done has no dot */
const WORK_TONES = ["#268ae0", "#5caaf6"] as const;
const STATUS_TONES: Record<CountedStatus, readonly [string, string]> = {
  needs_input: ["#b37824", "#db932e"],
  failed: ["#f12e2f", "#f7796d"],
  running: WORK_TONES,
  waiting: WORK_TONES,
  attention: ["#299f51", "#35c264"],
};

export function StatusDot({ theme, status }: Themed & { status: Row["indicator"] }) {
  const dot = useRef<View>(null);
  // Only the running dot pulses
  useEffect(() => (status === "running" ? pulse(dot.current) : undefined), [status]);
  return (
    <View style={{ width: 16, alignItems: "center" }}>
      {status === "done" || status === "unknown" ? null : (
        <View ref={dot} style={{ ...eased("background-color"), width: 6, height: 6, borderRadius: 3, backgroundColor: STATUS_TONES[status][isDark(theme) ? 1 : 0] }} />
      )}
    </View>
  );
}

export function Button({
  theme,
  label,
  spokenLabel = label,
  onPress,
  tone = "normal",
  disabled = false,
}: Themed & {
  label: string;
  /** Name for screen readers when several buttons share a label */
  spokenLabel?: string;
  onPress(): void;
  tone?: "normal" | "primary" | "danger";
  disabled?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const { accent, accentForeground, border, foreground, statusDanger } = theme.colors;
  const primary = tone === "primary";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spokenLabel}
      disabled={disabled}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={{
        ...eased("background-color", "opacity"),
        minHeight: 32,
        paddingHorizontal: 12,
        justifyContent: "center",
        alignItems: "center",
        borderRadius: 8,
        borderWidth: 1,
        borderColor: primary ? accent : border,
        backgroundColor: primary ? accent : hovered ? tint(theme, 0.06) : "transparent",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ fontSize: 13, color: primary ? accentForeground : tone === "danger" ? statusDanger : foreground }}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({
  theme,
  icon,
  label,
  hint = "",
  onPress,
  disabled = false,
  size,
}: Themed & {
  icon: string;
  label: string;
  /** Tooltip shown on hover */
  hint?: string;
  onPress(): void;
  disabled?: boolean;
  size: number;
}) {
  const [hovered, setHovered] = useState(false);
  const { foreground, foregroundMuted } = theme.colors;
  return (
    <Pressable
      {...titled(hint)}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={{
        ...eased("background-color", "opacity"),
        width: size,
        height: size,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 6,
        backgroundColor: hovered && !disabled ? tint(theme, 0.08) : "transparent",
        opacity: disabled ? 0.35 : 1,
      }}
    >
      <Icon name={icon} size={16} color={hovered && !disabled ? foreground : foregroundMuted} />
    </Pressable>
  );
}

/** Small text button without a border */
export function TextButton({
  theme,
  label,
  spokenLabel = label,
  onPress,
  style,
}: Themed & { label: string; spokenLabel?: string; onPress(): void; style?: ViewStyle }) {
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spokenLabel}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={[{ justifyContent: "center", borderRadius: 6 }, style]}
    >
      <Text style={{ fontSize: 12, color: hovered ? theme.colors.foreground : theme.colors.foregroundMuted }}>{label}</Text>
    </Pressable>
  );
}

/** Notice when settings could not be read. In the sidebar the list keeps showing with defaults */
export function LoadError({ theme, message, onRetry }: Themed & { message: string; onRetry(): void }) {
  const { t } = useText();
  return (
    <View accessibilityRole="alert" style={{ padding: 8, gap: 8 }}>
      <Text style={{ fontSize: 12, color: theme.colors.statusDanger }}>{t("load.failed", { error: message })}</Text>
      <Button theme={theme} label={t("load.retry")} onPress={onRetry} />
    </View>
  );
}
