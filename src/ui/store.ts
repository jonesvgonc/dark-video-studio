import { create } from "zustand";
import type { ProgressEvent, RenderProgressTelemetry } from "./api";

type UIState={sidebarCollapsed:boolean;latestEvent?:ProgressEvent;renderTelemetryById:Record<string,RenderProgressTelemetry>;setRenderTelemetry:(telemetry:RenderProgressTelemetry)=>void;setSidebarCollapsed:(value:boolean)=>void;setLatestEvent:(event:ProgressEvent)=>void;clearLatestEvent:()=>void};
export const useUIStore=create<UIState>((set)=>({
  sidebarCollapsed:false,
  renderTelemetryById:{},
  setRenderTelemetry:(telemetry)=>set((state)=>({renderTelemetryById:{...state.renderTelemetryById,[telemetry.renderId]:telemetry}})),
  setSidebarCollapsed:(sidebarCollapsed)=>set({sidebarCollapsed}),
  setLatestEvent:(latestEvent)=>set({latestEvent}),
  clearLatestEvent:()=>set({latestEvent:undefined}),
}));
