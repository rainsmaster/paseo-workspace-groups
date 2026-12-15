import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** Workspace metadata key: ID of its group */
export const GROUP_KEY = "workspace-groups.group";
/** Workspace metadata key: rank for manual order. Larger is higher */
export const RANK_KEY = "workspace-groups.rank";

/** Section for workspaces without a group. Not saved in the group list */
export const UNGROUPED = "none";
/** Default group option value: the group chosen last */
export const LAST_GROUP = "last";

export const NAME_LIMIT = 40;
export const GROUP_COLORS = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"] as const;

const groupSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(NAME_LIMIT),
  color: z.enum(GROUP_COLORS).default("gray"),
});

/** Group list. Array order is screen order */
export const groupList = defineSettings({
  id: "groups",
  scope: "host",
  version: 1,
  schema: z.object({ items: z.array(groupSchema).default([]) }),
});

export const optionSettings = defineSettings({
  id: "options",
  scope: "host",
  version: 1,
  schema: z.object({
    sort: z.enum(["manual", "created", "used", "name"]).default("manual"),
    density: z.enum(["normal", "compact"]).default("normal"),
    showTime: z.boolean().default(true),
    /** Shows the row buttons (···, and Archive when that option is on) without hovering */
    showTools: z.boolean().default(false),
    showProject: z.boolean().default(false),
    showCounts: z.boolean().default(true),
    /** Milliseconds of hover before the card shows. 0 never shows it */
    hoverCard: z.enum(["0", "300", "500", "1000"]).default("500"),
    /** Folds workspaces finished more than this many days ago. 0 never folds */
    hideDoneAfter: z.enum(["0", "3", "7", "14"]).default("0"),
    ungroupedAt: z.enum(["bottom", "top"]).default("bottom"),
    ungroupedColor: z.enum(GROUP_COLORS).default("gray"),
    hideEmptyGroups: z.boolean().default(false),
    accordion: z.boolean().default(false),
    showActive: z.boolean().default(true),
    /** UNGROUPED, LAST_GROUP or a group ID */
    defaultGroup: z.string().default(UNGROUPED),
    childGroup: z.enum(["none", "parent"]).default("none"),
    confirmArchive: z.enum(["running", "always", "never"]).default("running"),
    archiveButton: z.boolean().default(false),
    /** Numbers open workspaces in this list's order, brackets go back and forward. The Paseo default shortcuts must be removed first */
    listKeys: z.boolean().default(false),
  }),
});

/** Values kept per device */
export const viewState = defineSettings({
  id: "view",
  scope: "device",
  version: 1,
  schema: z.object({
    collapsed: z.array(z.string()).default([]),
    lastGroup: z.string().default(UNGROUPED),
  }),
});

export type Group = z.infer<typeof groupSchema>;
export type GroupColor = Group["color"];
export type Options = z.infer<typeof optionSettings.schema>;
