import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { MultiHostScreen } from "../../client/board";
import { useThemeFixture } from "./sdk";

function Root() {
  const theme = useThemeFixture();
  // Paseo can keep a covered board mounted and open another one above it.
  const [boards, setBoards] = useState(["board"]);
  const [away, setAway] = useState(false);
  window.coverBoard = () => setBoards((prev) => [...prev, "copy"]);
  window.reopenBoard = () => setBoards([crypto.randomUUID()]);
  window.hideBoard = (hidden, title) => {
    setAway(Boolean(hidden));
    if (typeof title === "string") document.title = title;
  };
  return boards.map((id, i) => (
    <div
      key={id}
      style={{
        display: !away && i === boards.length - 1 ? "flex" : "none",
        flexDirection: "column",
        flex: 1,
        minHeight: 0,
      }}
    >
      <MultiHostScreen
        theme={theme}
        layout={{ compact: location.search.includes("narrow") }}
      />
    </div>
  ));
}

createRoot(document.getElementById("root")).render(<Root />);

// Only file tests install simulated per-host endpoints.
import { registerFiles } from "../../client/files-api";
if (location.search.includes("files")) {
  window.fileReads = [];
  window.changeReads = [];
  for (const serverId of ["studio", "lab"]) {
    registerFiles({
      paseo: { hosts: { list: async () => ({ self: { serverId } }) } },
      rpc: async (contract, input) => {
        if (contract.name === "files.changes") {
          window.changeReads.push({ serverId, ...input });
          if (serverId === "lab") {
            return { kind: "error", code: "not_repo" };
          }
          if (input.action === "list") {
            return {
              kind: "changes",
              branch: "main",
              truncated: false,
              entries: [
                { path: "src/main.cpp", status: "M", staged: false, unstaged: true, additions: 2, deletions: 1 },
                { path: "settings.ini", status: "A", staged: true, unstaged: false, additions: 2, deletions: 0 },
                { path: "removed.txt", status: "D", staged: false, unstaged: true, additions: 0, deletions: 1 },
              ],
            };
          }
          if (input.path === "src/main.cpp") {
            return {
              kind: "diff",
              path: "src/main.cpp",
              truncated: false,
              binary: false,
              patch: [
                "diff --git a/src/main.cpp b/src/main.cpp",
                "--- a/src/main.cpp",
                "+++ b/src/main.cpp",
                "@@ -1,2 +1,3 @@",
                " #include <vector>",
                "-int rate = 10;",
                "+int rate = 30;",
                "+int limit = 60;",
              ].join("\n"),
            };
          }
          return {
            kind: "diff",
            path: input.path,
            truncated: false,
            binary: false,
            patch: `--- a/${input.path}\n+++ /dev/null\n@@ -1 +0,0 @@\n-old line`,
          };
        }
        window.fileReads.push({ serverId, ...input });
        if (input.action === "list") return {
          kind: "directory", truncated: false,
          entries: [
            { name: "notes.md", directory: false },
            { name: "page.html", directory: false },
            { name: "settings.ini", directory: false },
            ...(input.path === "src" ? [{ name: "main.cpp", directory: false }] : []),
            ...(input.path ? [] : [{ name: "src", directory: true }]),
            ...(input.hidden ? [{ name: ".example", directory: false }] : []),
          ],
        };
        if (input.path === "src/main.cpp") {
          return {
            kind: "text",
            truncated: false,
            text: "#include <vector>\n// sample\nstatic int rate = 30;\n",
          };
        }
        if (input.path === "settings.ini") {
          return {
            kind: "text",
            truncated: false,
            text: "; sensor config\n[camera]\nfps = 30\n",
          };
        }
        return { kind: "text", text: serverId + " " + input.path + " <script>bad()</script>", truncated: false };
      },
    });
  }
}
