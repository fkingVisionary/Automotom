import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

// Entry point of the browser bundle (index.html loads it).

const container = document.getElementById("root");
if (container === null) {
  throw new Error("index.html has no #root element.");
}

createRoot(container).render(
  <StrictMode>
    <main>
      <h1>Ecosystem command centre</h1>
    </main>
  </StrictMode>,
);
