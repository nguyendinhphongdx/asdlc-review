import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "../index.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RangeProvider } from "../kernel/range.js";
import { App } from "./App.js";
import { SessionGate } from "./session-gate.js";

const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });
createRoot(document.getElementById("root")!).render(
  <StrictMode><QueryClientProvider client={qc}><RangeProvider><TooltipProvider><SessionGate><BrowserRouter><App /></BrowserRouter></SessionGate></TooltipProvider></RangeProvider></QueryClientProvider></StrictMode>,
);
