import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { preloadLanguage } from "./i18n";
import "./styles/global.css";

// The last chosen language is cached on this device. Load it before the first screen so nothing flashes in English.
void preloadLanguage().finally(() => {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
});
