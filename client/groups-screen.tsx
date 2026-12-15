import type { PluginScreenProps } from "@getpaseo/plugin/client";
import {
  Loading,
  Modal,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  TextInput,
} from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { type Group, GROUP_COLORS, NAME_LIMIT } from "../shared/settings.ts";
import { useCommands, useGroupData, useNow, useRows } from "./data.ts";
import { buildSections, groupChoices, groupOf, groupPatch, nameError, timeLabel } from "./model.ts";
import { OptionsForm } from "./options.tsx";
import { useText } from "./text.ts";
import { Button, groupColor, IconButton, LoadError, type Themed, tint } from "./ui.tsx";
import { eased, fadeIn } from "./web.ts";

const TABS = [
  ["groups", "groups.tabGroups"],
  ["options", "groups.tabOptions"],
] as const;

export function GroupsScreen({ theme, layout }: PluginScreenProps) {
  const { t } = useText();
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("groups");
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 16 : 24, alignItems: "center" }}
    >
      <View style={{ width: "100%", maxWidth: 720, gap: 24 }}>
        <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: 4 }}>
          {TABS.map(([id, label]) => (
            <Pressable
              key={id}
              accessibilityRole="tab"
              aria-selected={tab === id}
              onPress={() => setTab(id)}
              style={{
                ...eased("background-color"),
                minHeight: 32,
                paddingHorizontal: 12,
                justifyContent: "center",
                borderRadius: 8,
                backgroundColor: tab === id ? tint(theme, 0.08) : "transparent",
              }}
            >
              <Text style={{ fontSize: 14, color: tab === id ? theme.colors.foreground : theme.colors.foregroundMuted }}>{t(label)}</Text>
            </Pressable>
          ))}
        </View>
        <View key={tab} ref={fadeIn}>
          {tab === "groups" ? <GroupsTab theme={theme} /> : <OptionsForm theme={theme} />}
        </View>
      </View>
    </ScrollView>
  );
}

const NEW_GROUP: Group = { id: "", name: "", color: "gray" };

function GroupsTab({ theme }: Themed) {
  const data = useGroupData();
  const rows = useRows();
  const now = useNow();
  const { saveRows } = useCommands();
  const { t } = useText();
  const [editing, setEditing] = useState<Group | null>(null);
  if (data.loading) return <Loading />;
  if (data.error) return <LoadError theme={theme} message={data.error} onRetry={data.retry} />;
  const { groups, saving } = data;
  const countOf = (id: string) => rows.filter((row) => groupOf(row, groups) === id).length;

  const move = (group: Group, step: -1 | 1) => {
    const items = groups.filter((item) => item !== group);
    items.splice(groups.indexOf(group) + step, 0, group);
    void data.saveGroups(items);
  };
  const saveGroup = async (group: Group) => {
    const items = group.id
      ? groups.map((item) => (item.id === group.id ? group : item))
      : [...groups, { ...group, id: Date.now().toString(36) }];
    if (await data.saveGroups(items)) setEditing(null);
  };
  const deleteGroup = async (group: Group) => {
    if (await data.saveGroups(groups.filter((item) => item.id !== group.id))) setEditing(null);
  };

  // Ungrouped workspaces first since they still need a group, then by group order
  const tasks = buildSections({
    rows,
    groups,
    options: { ...data.options, sort: "created", ungroupedAt: "top" },
    collapsed: [],
    showOlder: [],
    activeKey: null,
    now,
    ungroupedName: t("ungrouped"),
  }).flatMap((section) => section.all);

  return (
    <View>
      <SettingsSection
        title={t("groups.tabGroups")}
        trailing={<Button theme={theme} label={t("groups.add")} tone="primary" disabled={saving} onPress={() => setEditing(NEW_GROUP)} />}
      >
        <SettingsCard>
          {groups.length === 0 ? (
            <SettingsRow label={t("groups.none")} hint={t("groups.noneHint")} />
          ) : (
            groups.map((group, index) => (
              <SettingsRow key={group.id} label={group.name} hint={t("workspaces", { count: countOf(group.id) })}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, marginRight: 8, backgroundColor: groupColor(theme, group.color) }} />
                  <IconButton
                    theme={theme}
                    icon="ArrowUp"
                    label={t("groups.up", { group: group.name })}
                    size={32}
                    disabled={saving || index === 0}
                    onPress={() => move(group, -1)}
                  />
                  <IconButton
                    theme={theme}
                    icon="ArrowDown"
                    label={t("groups.down", { group: group.name })}
                    size={32}
                    disabled={saving || index === groups.length - 1}
                    onPress={() => move(group, 1)}
                  />
                  <Button theme={theme} label={t("groups.edit")} spokenLabel={t("groups.editSpoken", { group: group.name })} disabled={saving} onPress={() => setEditing(group)} />
                </View>
              </SettingsRow>
            ))
          )}
        </SettingsCard>
      </SettingsSection>
      {groups.length > 0 && tasks.length > 0 ? (
        <SettingsSection title={t("groups.perWorkspace")}>
          <SettingsCard>
            {tasks.map((row) => (
              <SettingsSelect
                key={row.ref.key}
                label={row.title}
                hint={[t(`status.${row.indicator}`), timeLabel(row.activeAt, now), row.projectName].join(" · ")}
                value={groupOf(row, groups)}
                options={groupChoices(groups, t("ungrouped"))}
                onValueChange={(group) => void saveRows([[row, groupPatch(group)]])}
              />
            ))}
          </SettingsCard>
        </SettingsSection>
      ) : null}
      {editing ? (
        <GroupEditor
          theme={theme}
          group={editing}
          groups={groups}
          count={countOf(editing.id)}
          saving={saving}
          onSave={(group) => void saveGroup(group)}
          onDelete={() => void deleteGroup(editing)}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </View>
  );
}

/** Adds a group (empty `group.id`) or edits one */
export function GroupEditor({
  theme,
  group,
  groups,
  count,
  saving,
  onSave,
  onDelete,
  onClose,
}: Themed & {
  group: Group;
  groups: Group[];
  count: number;
  saving: boolean;
  onSave(group: Group): void;
  onDelete(): void;
  onClose(): void;
}) {
  const { foreground, foregroundMuted, statusDanger, border } = theme.colors;
  const { t } = useText();
  const [name, setName] = useState(group.name);
  const [color, setColor] = useState(group.color);
  const [error, setError] = useState<ReturnType<typeof nameError>>(null);
  const [deleting, setDeleting] = useState(false);
  const submit = () => {
    const reason = nameError(name, groups, t("ungrouped"), group.id);
    setError(reason);
    if (!reason) onSave({ ...group, name: name.trim(), color });
  };
  const caption = { fontSize: 13, color: foregroundMuted };
  return (
    <Modal title={group.id ? t("groups.editTitle") : t("groups.add")} open onOpenChange={(open) => (open ? undefined : onClose())}>
      <Modal.Content>
        <View style={{ gap: 8 }}>
          <Text style={caption}>{t("groups.name")}</Text>
          <TextInput
            autoFocus
            accessibilityLabel={t("groups.nameSpoken")}
            value={name}
            onChangeText={setName}
            onSubmitEditing={submit}
            placeholder={t("groups.placeholder")}
            placeholderTextColor={foregroundMuted}
            style={{ height: 40, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: border, fontSize: 14, color: foreground }}
          />
          {error ? (
            <Text accessibilityRole="alert" style={{ fontSize: 13, color: statusDanger }}>
              {t(`nameError.${error}`, { max: NAME_LIMIT })}
            </Text>
          ) : null}
        </View>
        <View style={{ gap: 8 }}>
          <Text style={caption}>{t("groups.color")}</Text>
          <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {GROUP_COLORS.map((item) => (
              <Pressable
                key={item}
                accessibilityRole="radio"
                accessibilityLabel={t(`colors.${item}`)}
                aria-checked={item === color}
                onPress={() => setColor(item)}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  alignItems: "center",
                  justifyContent: "center",
                  borderWidth: 2,
                  borderColor: item === color ? foreground : "transparent",
                }}
              >
                <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: groupColor(theme, item) }} />
              </Pressable>
            ))}
          </View>
        </View>
        {deleting ? (
          <Text accessibilityRole="alert" style={{ fontSize: 14, lineHeight: 20, color: foreground }}>
            {count > 0 ? t("groups.moveOut", { count }) : t("groups.empty")}
          </Text>
        ) : null}
        <View style={{ flexDirection: "row", gap: 8 }}>
          {deleting ? (
            <>
              <Button theme={theme} label={t("groups.deleteGroup")} tone="danger" disabled={saving} onPress={onDelete} />
              <Button theme={theme} label={t("groups.cancel")} onPress={() => setDeleting(false)} />
            </>
          ) : (
            <>
              <Button theme={theme} label={t("groups.save")} tone="primary" disabled={saving} onPress={submit} />
              <Button theme={theme} label={t("groups.cancel")} onPress={onClose} />
              <View style={{ flex: 1 }} />
              {group.id ? <Button theme={theme} label={t("groups.delete")} tone="danger" disabled={saving} onPress={() => setDeleting(true)} /> : null}
            </>
          )}
        </View>
      </Modal.Content>
    </Modal>
  );
}
