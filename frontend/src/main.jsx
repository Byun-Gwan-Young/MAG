import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
// C-19-16 : bundled fonts (no CDN) ; Inter for numbers and Latin, Noto Sans KR for Hangul.
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/noto-sans-kr/wght.css";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
