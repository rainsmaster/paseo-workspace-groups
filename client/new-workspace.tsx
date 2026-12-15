import { useNewWorkspace } from "@getpaseo/plugin/client";
import { Select, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef } from "react";
import { GROUP_KEY, UNGROUPED } from "../shared/settings.ts";
import { useGroupData } from "./data.ts";
import { defaultGroup, groupChoices, groupPatch } from "./model.ts";
import { errorText, useText } from "./text.ts";

/** Group the next group field uses instead of the default group. Ignored after `until` */
let request = { group: UNGROUPED, until: 0 };

/** The sidebar +. Opens New workspace with that group */
export function startInGroup(group: string, open: () => void): void {
  request = { group, until: Date.now() + 3_000 };
  open();
}

/** Group field beside the project picker on New workspace */
export function GroupField() {
  const newWorkspace = useNewWorkspace();
  const toast = useToast();
  const { t } = useText();
  const { loading, groups, options, view, saveView } = useGroupData();
  const stored = newWorkspace.metadata[GROUP_KEY];
  const chosen = useRef(UNGROUPED);
  const choose = (group: string) => {
    chosen.current = group;
    return newWorkspace.setMetadata(groupPatch(group));
  };

  // This field mounts again whenever New workspace opens or the project changes
  useEffect(() => {
    if (loading) return;
    const asked = Date.now() < request.until;
    choose(asked ? request.group : defaultGroup(options, view.lastGroup, groups)).catch((error) =>
      toast.error(t("newWorkspace.failed", { error: errorText(error, t) })),
    );
    // A project change mounts the next field right away, so hand the chosen group over
    return () => {
      request = { group: chosen.current, until: Date.now() + 100 };
    };
  }, [loading]);

  if (groups.length === 0) return null;
  return (
    <Select
      title={t("menu.group")}
      icon="FolderTree"
      value={groups.some((group) => group.id === stored) ? (stored as string) : UNGROUPED}
      options={groupChoices(groups, t("ungrouped"))}
      onValueChange={async ({ value }) => {
        await choose(value);
        await saveView({ lastGroup: value });
      }}
    />
  );
}
