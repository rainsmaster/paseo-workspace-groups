import { copyText, Icon, Modal, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import type { Talk } from "../shared/rpc.ts";
import type { Group } from "../shared/settings.ts";
import { useCommands } from "./data.ts";
import { groupChoices, groupOf, groupPatch, isUnfinished, type Row } from "./model.ts";
import { errorText, type T, useText } from "./text.ts";
import { Button, groupColor, type Themed, tint } from "./ui.tsx";

/** Dialog for a workspace's prompt, group, name, path and archive. With several selected, only group and archive */
export function WorkspaceMenu({
  theme,
  rows,
  groups,
  confirming,
  onAskArchive,
  onArchive,
  onClose,
}: Themed & {
  /** At least one */
  rows: Row[];
  groups: Group[];
  /** Shows only the archive confirmation */
  confirming: boolean;
  /** Archive button. The sidebar decides whether to confirm */
  onAskArchive(): void;
  onArchive(): void;
  onClose(): void;
}) {
  const { foreground, foregroundMuted } = theme.colors;
  const commands = useCommands();
  const toast = useToast();
  const { t } = useText();
  const [busy, setBusy] = useState(false);
  /** Closes the dialog when the work succeeds */
  const run = async (work: () => Promise<boolean>) => {
    setBusy(true);
    const done = await work();
    setBusy(false);
    if (done) onClose();
  };
  const [first] = rows;
  const single = rows.length === 1 ? first : undefined;
  const outside = (group: string) => rows.filter((row) => groupOf(row, groups) !== group);
  const copyPath = async (row: Row) => {
    try {
      await copyText(row.directory);
      toast.show(t("menu.copied"));
      onClose();
    } catch (error) {
      toast.error(t("menu.copyFailed", { error: errorText(error, t) }));
    }
  };
  const caption = { fontSize: 13, color: foregroundMuted };

  return (
    <Modal title={single?.title ?? t("selected", { count: rows.length })} open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Modal.Content>
        {confirming ? (
          <>
            <Text accessibilityRole="alert" style={{ fontSize: 14, lineHeight: 20, color: foreground }}>
              {confirmText(rows, t)}
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button theme={theme} label={t("menu.archive")} tone="danger" onPress={onArchive} />
              <Button theme={theme} label={t("menu.cancel")} onPress={onClose} />
            </View>
          </>
        ) : (
          <>
            {single ? (
              <Instruction
                theme={theme}
                row={single}
                busy={busy}
                onSend={(talk, text) =>
                  void run(async () => {
                    if (!(await commands.send(talk, text))) return false;
                    toast.show(waitText(single, talk, t) || t("menu.sent"));
                    return true;
                  })
                }
              />
            ) : null}
            <Field theme={theme} label={t("menu.group")}>
              <View accessibilityRole="radiogroup" accessibilityLabel={t("menu.group")}>
                {groupChoices(groups, t("ungrouped")).map(({ value, label }) => {
                  const checked = outside(value).length === 0;
                  return (
                    <Pressable
                      key={value}
                      accessibilityRole="radio"
                      aria-checked={checked}
                      disabled={busy}
                      onPress={() =>
                        void run(async () => checked || commands.saveRows(outside(value).map((row) => [row, groupPatch(value)] as const)))
                      }
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                        minHeight: 34,
                        paddingHorizontal: 8,
                        borderRadius: 8,
                        backgroundColor: checked ? tint(theme, 0.06) : "transparent",
                      }}
                    >
                      <View style={{ width: 16 }}>{checked ? <Icon name="Check" size={16} color={foreground} /> : null}</View>
                      <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, color: groupColor(theme, groups.find((group) => group.id === value)?.color ?? "gray") }}>
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </Field>
            {single ? (
              <LineForm
                theme={theme}
                label={t("menu.name")}
                spokenLabel={t("menu.nameSpoken")}
                initial={single.title}
                action={t("menu.save")}
                busy={busy}
                onSubmit={(title) => void run(async () => title === single.title || commands.rename(single, title))}
              />
            ) : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {single ? (
                <>
                  <Button theme={theme} label={t("menu.copyPath")} onPress={() => void copyPath(single)} />
                  {Platform.OS === "web" ? (
                    <Button theme={theme} label={t("menu.finder")} disabled={busy} onPress={() => void run(() => commands.openFolder(single))} />
                  ) : null}
                </>
              ) : null}
              {rows.some((row) => !row.worktree) ? (
                <Button theme={theme} label={t("menu.archive")} tone="danger" disabled={busy} onPress={onAskArchive} />
              ) : null}
            </View>
            {rows.some((row) => row.worktree) ? (
              <Text style={caption}>{t("menu.worktreeNote")}</Text>
            ) : null}
          </>
        )}
      </Modal.Content>
    </Modal>
  );
}

function confirmText(rows: readonly Row[], t: T): string {
  const running = rows.filter(isUnfinished).length;
  const history = t("menu.history");
  if (rows.length === 1) return running > 0 ? t("menu.unfinishedOne") : `${t("menu.archiveOne")} ${history}`;
  return [t("menu.archiveMany", { n: rows.length }), running > 0 ? t("menu.unfinishedMany", { count: running }) : "", history]
    .filter(Boolean)
    .join(" ");
}

/** When a prompt sent to a running conversation will run. Empty for an idle one */
function waitText(row: Row, talk: Talk, t: T): string {
  // Terminal state changes a few seconds late. With one conversation, use the workspace status, which changes at once
  const busy = row.talks.length === 1 ? row.indicator === "running" : talk.state === "busy";
  if (!busy) return "";
  return talk.kind === "terminal" ? t("menu.waitTerminal") : t("menu.waitAgent");
}

/** Sends one line to the conversation used last, without opening the workspace */
function Instruction({ theme, row, busy, onSend }: Themed & { row: Row; busy: boolean; onSend(talk: Talk, text: string): void }) {
  const { t } = useText();
  const [talk] = row.talks;
  if (!talk) return null;
  // Keeps the text from becoming the answer to a question. With agents there is no telling which one asked, so sending is blocked while the workspace needs input
  if (talk.kind === "terminal" ? talk.state === "waiting" : row.indicator === "needs_input")
    return (
      <Field theme={theme} label={t("menu.prompt")}>
        <Text style={{ fontSize: 14, lineHeight: 20, color: theme.colors.foreground }}>{t("errors.terminal-asking")}</Text>
      </Field>
    );
  const wait = waitText(row, talk, t);
  const notes = [wait ? t("menu.running", { wait }) : "", row.talks.length > 1 ? t("menu.lastTalk") : ""].filter(Boolean);
  return (
    <LineForm
      theme={theme}
      label={t("menu.prompt")}
      placeholder={t("menu.placeholder")}
      action={t("menu.send")}
      busy={busy}
      focused
      note={notes.join(". ")}
      onSubmit={(text) => onSend(talk, text)}
    />
  );
}

function Field({ theme, label, children }: Themed & { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: 13, color: theme.colors.foregroundMuted }}>{label}</Text>
      {children}
    </View>
  );
}

/** One-line input and button. Empty text is not sent */
function LineForm({
  theme,
  label,
  spokenLabel = label,
  placeholder,
  initial = "",
  action,
  busy,
  focused = false,
  note,
  onSubmit,
}: Themed & {
  label: string;
  spokenLabel?: string;
  placeholder?: string;
  initial?: string;
  action: string;
  busy: boolean;
  focused?: boolean;
  note?: string;
  onSubmit(value: string): void;
}) {
  const { foreground, foregroundMuted, border } = theme.colors;
  const [value, setValue] = useState(initial);
  const submit = () => {
    if (value.trim() && !busy) onSubmit(value.trim());
  };
  return (
    <Field theme={theme} label={label}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <TextInput
          autoFocus={focused}
          accessibilityLabel={spokenLabel}
          placeholder={placeholder}
          placeholderTextColor={foregroundMuted}
          value={value}
          onChangeText={setValue}
          onSubmitEditing={submit}
          style={{ flex: 1, minWidth: 0, height: 36, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: border, fontSize: 14, color: foreground }}
        />
        <Button theme={theme} label={action} disabled={busy || !value.trim()} onPress={submit} />
      </View>
      {note ? <Text style={{ fontSize: 12, color: foregroundMuted }}>{note}</Text> : null}
    </Field>
  );
}
