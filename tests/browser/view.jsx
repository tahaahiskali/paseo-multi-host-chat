import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { MultiHostScreen } from "../../client/board";
import { useThemeFixture } from "./sdk";

function Root() {
  const theme = useThemeFixture();
  // Paseo can keep a covered board mounted and open another one above it.
  const [boards, setBoards] = useState(["board"]);
  window.coverBoard = () => setBoards((prev) => [...prev, "copy"]);
  return boards.map((id, i) => (
    <div
      key={id}
      style={{
        display: i === boards.length - 1 ? "flex" : "none",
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
