import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ToastProvider } from "@/components/ui/toast";
// Fonts are bundled, so the app works offline and where Google Fonts is blocked.
import "@fontsource-variable/vazirmatn";
import "@fontsource-variable/noto-naskh-arabic";
import "./index.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ToastProvider position="top-start">
      <App />
    </ToastProvider>
  </StrictMode>,
);
