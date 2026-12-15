import { type SettingsState, useAgents, usePaseo, useRpc, useSettings, useWorkspaces } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { ZodType, z } from "zod";
import { askTerminal, openFolder, readTalk, type Talk } from "../shared/rpc.ts";
import { type Group, groupList, type Options, optionSettings, viewState } from "../shared/settings.ts";
import { clockLabel, contextLabel, dayLabel, folderLabel, modelLabel, ownTalks, type Place, type Row, toRow, toTalk, type Trail, visit, withTalks } from "./model.ts";
import { errorText, useText } from "./text.ts";
import type { Card } from "./web.ts";

/** Value kept outside components so it survives remounts. Resets when the app restarts */
function store<Value>(value: Value) {
  const watchers = new Set<() => void>();
  return {
    get: () => value,
    set(next: Value) {
      value = next;
      for (const notify of watchers) notify();
    },
    watch(notify: () => void) {
      watchers.add(notify);
      return () => void watchers.delete(notify);
    },
  };
}

const terminals = store<readonly Talk[]>([]);
/** claude running in terminals, replaced whenever the server sends it */
export const setTerminals = terminals.set;

/** Workspaces to show and their conversations, without background and archived workspaces */
export function useRows(): Row[] {
  // These queries return refs only. The values the list needs ride on the group key, so it redraws only when they change
  const workspaces = useWorkspaces({
    where: (workspace) => !workspace.background && !workspace.archivingAt,
    groupBy: (workspace) => JSON.stringify(toRow(workspace)),
  });
  const agents = useAgents({
    where: (agent) => !agent.background,
    groupBy: (agent) => JSON.stringify({ talk: toTalk(agent), parent: agent.parentAgentId }),
  });
  const claudes = useSyncExternalStore(terminals.watch, terminals.get);
  return useMemo(() => {
    const talks = [...ownTalks(agents.map((item) => JSON.parse(item.key))), ...claudes].sort((a, b) => b.usedAt - a.usedAt);
    return workspaces.map((item) => {
      const row = JSON.parse(item.key) as Row;
      return withTalks(
        row,
        talks.filter((talk) => talk.workspaceId === row.ref.id),
      );
    });
  }, [workspaces, agents, claudes]);
}

/** Content of the hover card. Workspace details and the reason when the conversation cannot be read */
export function useCard(): (row: Row) => Promise<Card> {
  const read = useRpc(readTalk);
  const { t, locale } = useText();
  return async ({ title, directory, createdAt, talks }) => {
    const count = (kind: Talk["kind"]) => talks.filter((talk) => talk.kind === kind).length;
    const card: Card = {
      title,
      facts: "",
      talk: [],
      footer: [
        folderLabel(directory),
        t("card.started", { day: dayLabel(createdAt), time: clockLabel(createdAt) }),
        count("agent") ? t("card.agents", { count: count("agent") }) : "",
        count("terminal") ? t("card.terminals", { count: count("terminal") }) : "",
      ].filter(Boolean),
    };
    const [last] = talks;
    if (!last) return card;
    try {
      const { ask, answer, model, effort, context } = await read({ kind: last.kind, id: last.id });
      const tokens = contextLabel(context, locale);
      return {
        ...card,
        facts: [modelLabel(model, effort), tokens ? t("card.context", { tokens }) : ""].filter(Boolean).join(" · "),
        talk: [
          { label: t("card.prompt"), text: ask, lines: 2 },
          { label: t("card.reply"), text: answer, lines: 5 },
        ].filter(({ text }) => text),
      };
    } catch (error) {
      return { ...card, talk: [{ label: t("card.error"), text: t("card.readFailed", { error: errorText(error, t) }), lines: 5 }] };
    }
  };
}

const trail = store<Trail>({ places: [], at: -1 });
/** Places visited */
export const useTrail = () => useSyncExternalStore(trail.watch, trail.get);
export const moveTrail = trail.set;

/** Records the current place in the trail. `value` is null on screens that are not recorded */
export function useVisit(kind: Place["kind"], value: string | null) {
  useEffect(() => {
    if (value) moveTrail(visit(trail.get(), { kind, value }));
  }, [kind, value]);
}

/** Current time, refreshed every minute to redraw relative times */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Workspace commands. On failure they show a toast and return false */
export function useCommands() {
  const paseo = usePaseo();
  const toast = useToast();
  const { t } = useText();
  const ask = useRpc(askTerminal);
  const show = useRpc(openFolder);
  const run = async (failure: string, work: () => Promise<unknown>): Promise<boolean> => {
    try {
      await work();
      return true;
    } catch (error) {
      toast.error(`${failure} ${errorText(error, t)}`);
      return false;
    }
  };
  return {
    /** Metadata (group, rank) */
    saveRows: (patches: Iterable<readonly [Row, Record<string, string | number | null>]>) =>
      run(t("failed.move"), () =>
        Promise.all(Array.from(patches, ([row, patch]) => paseo.workspaces.ref(row.ref).setMetadata(patch))),
      ),
    rename: (row: Row, title: string) => run(t("failed.rename"), () => paseo.workspaces.ref(row.ref).setTitle(title)),
    archive: (rows: readonly Row[]) =>
      run(t("failed.archive"), () =>
        Promise.all(
          rows.map(async (row) => {
            const { error } = await paseo.workspaces.ref(row.ref).archive();
            if (error) throw new Error(`${row.title}: ${error}`);
          }),
        ),
      ),
    /** A prompt to a running agent waits until its current turn finishes */
    send: ({ kind, id }: Talk, text: string) =>
      run(t("failed.send"), () =>
        kind === "terminal" ? ask({ id, text }) : paseo.agents.ref(id).send(text, { activeTurnBehavior: "queue" }),
      ),
    openFolder: (row: Row) => run(t("failed.folder"), () => show({ workspaceId: row.ref.id })),
  };
}

const DEFAULT_OPTIONS = optionSettings.schema.parse({});
const DEFAULT_VIEW = viewState.schema.parse({});

/** Group list, options and device state. Values that cannot be read fall back to defaults with the reason in `error` */
export function useGroupData() {
  const toast = useToast();
  const { t } = useText();
  const list = useSettings(groupList);
  const options = useSettings(optionSettings);
  const view = useSettings(viewState);

  async function save<Schema extends ZodType>(settings: SettingsState<Schema>, values: z.output<Schema>) {
    if (settings.status === "ready" && (await settings.save(values, settings.revision))) return true;
    // Usually another screen or device changed it first, so read the latest value again
    toast.error(t("failed.save"));
    await settings.reload();
    return false;
  }

  const failed = [list, options, view].find((item) => item.status === "error" || item.status === "invalid");
  const currentGroups = list.status === "ready" ? list.values.items : [];
  const currentOptions = options.status === "ready" ? options.values : DEFAULT_OPTIONS;
  const currentView = view.status === "ready" ? view.values : DEFAULT_VIEW;
  return {
    loading: [list, options, view].some((item) => item.status === "loading"),
    saving: list.saving || options.saving,
    error: failed && "error" in failed ? failed.error : null,
    retry: () => void failed?.reload(),
    groups: currentGroups,
    options: currentOptions,
    view: currentView,
    saveGroups: (items: Group[]) => save(list, { items }),
    saveOptions: (patch: Partial<Options>) => save(options, { ...currentOptions, ...patch }),
    resetOptions: async () => {
      if (!(await options.reset())) toast.error(t("failed.save"));
    },
    saveView: (patch: Partial<typeof currentView>) => save(view, { ...currentView, ...patch }),
  };
}
