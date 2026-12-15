import type { PluginServerContext } from "@getpaseo/plugin/server";
import { followTerminals, readLast, showFolder, typeInto } from "./server/conversations.ts";
import { askTerminal, openFolder, readTalk, watchTerminals } from "./shared/rpc.ts";
import { GROUP_KEY, groupList, optionSettings } from "./shared/settings.ts";

export default function contribute(server: PluginServerContext) {
  server.registerSettings(groupList);
  const options = server.registerSettings(optionSettings);
  // Option "Workspaces made by agents": a workspace created without a group takes the group of the workspace whose agent made it
  server.addHook("workspace.create.after", async ({ workspace }, { paseo }) => {
    if (GROUP_KEY in workspace.metadata) return;
    const state = await options.read();
    if (state.status !== "ready" || state.values.childGroup !== "parent") return;
    const created = paseo.workspaces.ref(workspace.id);
    const parentId = (await created.refresh())?.parentWorkspaceId;
    if (!parentId) return;
    const group = (await paseo.workspaces.ref(parentId).refresh())?.metadata?.[GROUP_KEY];
    if (typeof group === "string") await created.setMetadata({ [GROUP_KEY]: group });
  });
  server.handle(watchTerminals, (_input, { push, signal }) => followTerminals((talks) => push({ talks }), signal));
  server.handle(readTalk, (talk, { paseo }) => readLast(paseo, talk));
  server.handle(askTerminal, async ({ id, text }, { paseo }) => {
    await typeInto(paseo, id, text);
    return {};
  });
  server.handle(openFolder, async ({ workspaceId }, { paseo }) => {
    await showFolder(paseo, workspaceId);
    return {};
  });
  return () => {};
}
