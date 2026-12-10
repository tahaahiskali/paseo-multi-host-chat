import React from "react";
import { createRoot } from "react-dom/client";
import { MultiHostScreen } from "../../client/board";
import { theme } from "./sdk";
createRoot(document.getElementById("root")).render(
  <MultiHostScreen theme={theme} layout={{ compact: false }} />,
);
