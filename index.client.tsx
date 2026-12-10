import { SidebarRow } from "@getpaseo/plugin/client/ui";
import type {
  PluginClientContext,
  PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { MultiHostScreen } from "./client/board";

function SidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="LayoutGrid"
      active={currentScreen?.screenId === "board"}
      onPress={() => openScreen({ screenId: "board" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  const screen = client.addScreen({
    id: "board",
    title: "Multi-Host Chat",
    Component: MultiHostScreen,
  });
  const sidebar = client.addSidebarHeaderItem({
    id: "board",
    title: "Multi-Host Chat",
    Component: SidebarItem,
  });
  return () => {
    sidebar();
    screen();
  };
}
