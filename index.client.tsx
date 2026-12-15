import type { PluginClientContext } from "@getpaseo/plugin/client";
import { setTerminals } from "./client/data.ts";
import { GroupsScreen } from "./client/groups-screen.tsx";
import { GroupField } from "./client/new-workspace.tsx";
import { OptionsScreen } from "./client/options.tsx";
import { GroupSidebar } from "./client/sidebar.tsx";
import { messages } from "./client/text.ts";
import { watchTerminals } from "./shared/rpc.ts";

export default function contribute(client: PluginClientContext) {
  const openGroups = () => client.openScreen({ screenId: "groups" });
  client.addSidebarView({
    id: "groups",
    title: messages.message("app.view"),
    description: messages.message("app.viewHint"),
    Component: (props) => <GroupSidebar {...props} openGroups={openGroups} />,
  });
  client.addNewWorkspaceItem({ id: "group", Component: GroupField });
  client.addScreen({ id: "groups", title: messages.message("app.manage"), Component: GroupsScreen });
  client.addSettingsScreen({ id: "options", title: messages.message("app.options"), icon: "SlidersHorizontal", Component: OptionsScreen });
  client.addCommandCenterItem({
    id: "groups",
    title: messages.message("app.manage"),
    icon: "FolderTree",
    keywords: ["group", "groups", "workspace", "sidebar", "options", "simple groupy", "그룹", "작업 그룹", "옵션"],
    context: "global",
    onSelect: openGroups,
  });
  let loaded = true;
  const watch = () => {
    if (!loaded) return;
    // A daemon restart stops the plugin for a moment and ends or refuses the stream. Until it is back, use the status Paseo reports, then subscribe again
    let retried = false;
    const retry = () => {
      if (retried) return;
      retried = true;
      setTerminals([]);
      setTimeout(watch, 5000);
    };
    client.subscribe(watchTerminals, {}, ({ talks }) => setTerminals(talks), { onClosed: retry }).ready.catch(retry);
  };
  watch();
  return () => {
    loaded = false;
  };
}
