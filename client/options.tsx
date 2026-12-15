import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  Loading,
  SettingsAction,
  SettingsCard,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import { LAST_GROUP, type Options, UNGROUPED } from "../shared/settings.ts";
import { useGroupData } from "./data.ts";
import { useText } from "./text.ts";
import { LoadError, type Themed } from "./ui.tsx";

type Flag = { [Key in keyof Options]: Options[Key] extends boolean ? Key : never }[keyof Options];
type Choice = Exclude<keyof Options, Flag>;

/** Shared by the Options tab of Manage groups and Settings > Plugins. Saves on every change */
export function OptionsForm({ theme }: Themed) {
  const data = useGroupData();
  const { t } = useText();
  const { options, groups, saving } = data;
  if (data.loading) return <Loading />;
  if (data.error) return <LoadError theme={theme} message={data.error} onRetry={data.retry} />;

  const toggle = (key: Flag, label: string, hint?: string) => (
    <SettingsSwitch
      key={key}
      label={label}
      hint={hint}
      value={options[key]}
      disabled={saving}
      onValueChange={(value) => void data.saveOptions({ [key]: value })}
    />
  );
  const select = <Key extends Choice>(
    key: Key,
    label: string,
    choices: Record<Options[Key], string>,
    hint?: string,
    value: Options[Key] = options[key],
  ) => (
    <SettingsSelect
      key={key}
      label={label}
      hint={hint}
      value={value as string}
      disabled={saving}
      options={Object.entries<string>(choices).map(([choice, text]) => ({ value: choice, label: text }))}
      onValueChange={(choice) => void data.saveOptions({ [key]: choice })}
    />
  );
  // A deleted group left as the default group counts as Ungrouped
  const groupNames: Record<string, string> = {
    [UNGROUPED]: t("ungrouped"),
    [LAST_GROUP]: t("options.lastGroup"),
    ...Object.fromEntries(groups.map((group) => [group.id, group.name])),
  };
  const startGroup = options.defaultGroup in groupNames ? options.defaultGroup : UNGROUPED;

  return (
    <View>
      <SettingsSection title={t("options.list")}>
        <SettingsCard>
          {select(
            "sort",
            t("options.sort"),
            {
              manual: t("options.sorts.manual"),
              created: t("options.sorts.created"),
              used: t("options.sorts.used"),
              name: t("options.sorts.name"),
            },
            t("options.sortHint"),
          )}
          {select("density", t("options.density"), { normal: t("options.densities.normal"), compact: t("options.densities.compact") })}
          {toggle("showTime", t("options.showTime"))}
          {toggle("showTools", t("options.showTools"), t("options.showToolsHint"))}
          {toggle("showProject", t("options.showProject"))}
          {toggle("showCounts", t("options.showCounts"), t("options.showCountsHint"))}
          {select(
            "hoverCard",
            t("options.hoverCard"),
            {
              "0": t("options.hoverCards.0"),
              "300": t("options.hoverCards.300"),
              "500": t("options.hoverCards.500"),
              "1000": t("options.hoverCards.1000"),
            },
            t("options.hoverCardHint"),
          )}
          {select(
            "hideDoneAfter",
            t("options.hideDone"),
            // Numeric-looking object keys always enumerate in ascending order
            { "0": t("options.hideDones.0"), "3": t("options.hideDones.3"), "7": t("options.hideDones.7"), "14": t("options.hideDones.14") },
            t("options.hideDoneHint"),
          )}
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t("options.groups")}>
        <SettingsCard>
          {select("ungroupedAt", t("options.ungroupedAt"), { bottom: t("options.ungroupedAts.bottom"), top: t("options.ungroupedAts.top") })}
          {toggle("hideEmptyGroups", t("options.hideEmptyGroups"))}
          {toggle("accordion", t("options.accordion"))}
          {toggle("showActive", t("options.showActive"))}
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t("options.newWorkspace")}>
        <SettingsCard>
          {select("defaultGroup", t("options.defaultGroup"), groupNames, t("options.defaultGroupHint"), startGroup)}
          {select(
            "childGroup",
            t("options.childGroup"),
            { none: t("ungrouped"), parent: t("options.parentGroup") },
            t("options.childGroupHint"),
          )}
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t("options.archive")}>
        <SettingsCard>
          {select("confirmArchive", t("options.confirmArchive"), {
            running: t("options.confirmArchives.running"),
            always: t("options.confirmArchives.always"),
            never: t("options.confirmArchives.never"),
          })}
          {toggle("archiveButton", t("options.archiveButton"))}
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t("options.keys")}>
        <SettingsCard>{toggle("listKeys", t("options.listKeys"), t("options.listKeysHint"))}</SettingsCard>
      </SettingsSection>
      <SettingsCard>
        <SettingsAction
          label={t("options.reset")}
          hint={t("options.resetHint")}
          actionLabel={t("options.resetAction")}
          disabled={saving}
          onPress={data.resetOptions}
        />
      </SettingsCard>
    </View>
  );
}

/** The gear screen in Settings > Plugins */
export function OptionsScreen({ theme }: PluginSurfaceProps) {
  return <OptionsForm theme={theme} />;
}
