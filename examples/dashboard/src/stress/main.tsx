import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import StressPage from "./StressPage"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <StressPage />
  </StrictMode>
)
