import { create } from "zustand";
import type { ProgressEvent } from "./api";

type UIState={sidebarCollapsed:boolean;latestEvent?:ProgressEvent;setSidebarCollapsed:(value:boolean)=>void;setLatestEvent:(event:ProgressEvent)=>void;clearLatestEvent:()=>void};
export const useUIStore=create<UIState>((set)=>({
  sidebarCollapsed:false,
  setSidebarCollapsed:(sidebarCollapsed)=>set({sidebarCollapsed}),
  setLatestEvent:(latestEvent)=>set({latestEvent}),
  clearLatestEvent:()=>set({latestEvent:undefined}),
}));
