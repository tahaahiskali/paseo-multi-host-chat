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
  for (const serverId of ["studio", "lab"]) {
    registerFiles({
      paseo: { hosts: { list: async () => ({ self: { serverId } }) } },
      rpc: async (_, input) => {
        window.fileReads.push({ serverId, ...input });
        if (input.action === "list") return {
          kind: "directory", truncated: false,
          entries: [
            { name: "notes.md", directory: false },
            { name: "page.html", directory: false },
            ...(input.path ? [] : [{name: "src", directory: true}]),
            ...(input.hidden ? [{name: ".example", directory: false}] : []),
          ],
        };
        return { kind: "text", text: serverId + " " + input.path + " <script>bad()</script>", truncated: false };
      },
    });
  }
}
