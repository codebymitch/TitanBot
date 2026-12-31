import React from "react";
import { createRoot } from "react-dom/client";
import "lenis/dist/lenis.css";
import "./styles/tokens.css";
import "./styles/motion.css";
import "./styles.css";
import "./styles/landing.css";
import "./styles/sapphire.css";
import App from "./App";
import SmoothScroll from "./components/SmoothScroll";
import { ToastProvider } from "./components/motion/MotionPrimitives";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <SmoothScroll>
      <ToastProvider>
        <App />
      </ToastProvider>
    </SmoothScroll>
  </React.StrictMode>
);