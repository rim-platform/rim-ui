import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./app/App";
import { dropLegacyLocalStorage } from "./core/accountVault/sealedStorage";
import { forwardConsoleToLogFile } from "./core/logFile";
import { detectOs, detectPlatform } from "./core/runtime/runtime";
import { installTextUndoKeys } from "./shared/ui/textUndo";
import "./styles/globals.css";

// The desktop app keeps the webview's warnings and errors in its log file.
if (detectPlatform() === "desktop") forwardConsoleToLogFile();
// The Linux webview has no undo or redo keys in text fields of its own.
if (detectPlatform() === "desktop" && detectOs() === "linux") installTextUndoKeys();
// What earlier versions kept per account in localStorage now lives sealed under the account.
dropLegacyLocalStorage();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
