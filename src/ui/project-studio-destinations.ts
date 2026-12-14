export type ProjectStudioDestination = { id: "visuals" | "timeline" | "youtube"; label: string; href: string; description: string };

export function projectStudioDestinations(projectId: string): ProjectStudioDestination[] {
  const context = `?projectId=${encodeURIComponent(projectId)}`;
  return [
    { id: "visuals", label: "Visuais", href: `/visuals${context}&tab=project`, description: "Assets e direção visual" },
    { id: "timeline", label: "Timeline e legendas", href: `/timeline${context}`, description: "Cenas, movimentos e legendas" },
    { id: "youtube", label: "Thumbnail e YouTube", href: `/youtube${context}`, description: "Thumbnail e metadados" },
  ];
}
