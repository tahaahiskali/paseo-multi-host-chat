import { registerFiles } from "./client/files-api";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { defineTranslations } from "@getpaseo/plugin/client";
import type {
  PluginClientContext,
  PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { MultiHostScreen } from "./client/board";
import { BOARD_THEMES } from "./client/themes";
import { clearSessions } from "./client/session";
import {
  forgetBoard,
  installReturnButtons,
  returnToBoard,
} from "./client/return";

const labels = defineTranslations({
  resources: {
    en: { back: "Back to board" },
    tr: { back: "Panoya dön" },
    "zh-CN": { back: "返回看板" },
  },
});

const chatIcon = {
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M3 7Q3 4 6 4H11V15H7L3 19Z"/><path fill="currentColor" d="M13 6H18Q21 6 21 9V20L17 16H13Z"/></svg>`,
};

function SidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon={chatIcon}
      active={currentScreen?.screenId === "board"}
      // The sidebar follows the current workspace host. Drafts belong to
      // the installation that opened the board, even for remote chats.
      onPress={() => returnToBoard(() => openScreen({ screenId: "board" }))}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  const detachFiles = registerFiles(client);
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
  const back = labels.message("back");
  const action = client.addAction({
    id: "return-to-board",
    title: back,
    icon: chatIcon,
    context: "global",
    run: (context) =>
      returnToBoard(() => context.openScreen({ screenId: "board" })),
  });
  const keys = client.addKeybinding({
    action: "return-to-board",
    combo: "Mod+Shift+H",
  });
  const buttons = installReturnButtons((workspaceId) =>
    client.addHeaderButton({
      id: "return-to-board",
      workspaceId,
      button: {
        title: back,
        label: back,
        icon: chatIcon,
        behavior: { kind: "action", onPress: () => returnToBoard(() => {}) },
      },
    }),
  );
  return () => {
    detachFiles();
    buttons();
    keys();
    action();
    forgetBoard();
    clearSessions();
    for (const dispose of themes) dispose();
    sidebar();
    screen();
  };
}
