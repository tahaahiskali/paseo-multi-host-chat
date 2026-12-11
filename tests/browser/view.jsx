import React from "react";
import { createRoot } from "react-dom/client";
import { MultiHostScreen } from "../../client/board";
import { useThemeFixture } from "./sdk";

function Root() {
  const theme = useThemeFixture();
  return <MultiHostScreen theme={theme} layout={{ compact: false }} />;
}

createRoot(document.getElementById("root")).render(<Root />);
