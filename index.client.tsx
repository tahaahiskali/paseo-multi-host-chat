import { SidebarRow } from "@getpaseo/plugin/client/ui";
import type {
  PluginClientContext,
  PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { MultiHostScreen } from "./client/board";
import { BOARD_THEMES } from "./client/themes";

const chatIcon = {
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M3 7Q3 4 6 4H11V15H7L3 19Z"/><path fill="currentColor" d="M13 6H18Q21 6 21 9V20L17 16H13Z"/></svg>`,
};

function SidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon={chatIcon}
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
  const themes =
    typeof client.addTheme === "function"
      ? BOARD_THEMES.map((theme) => client.addTheme(theme))
      : [];
  return () => {
    for (const dispose of themes) dispose();
    sidebar();
    screen();
  };
}
