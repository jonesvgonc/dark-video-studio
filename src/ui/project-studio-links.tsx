import { Film, Rows3, Clapperboard } from "lucide-react";
import { projectStudioDestinations } from "./project-studio-destinations";

export function ProjectStudioLinks({ projectId }: { projectId: string }) {
  const icons = { visuals: Film, timeline: Rows3, youtube: Clapperboard };
  return <nav className="project-studio-links" aria-label="Abrir projeto em um Studio">
    {projectStudioDestinations(projectId).map(({ id, label, href, description }) => {
      const Icon = icons[id];
      return <a className="project-studio-link" data-studio={id} href={href} key={id}>
        <Icon size={16} /><span><strong>{label}</strong><small>{description}</small></span>
      </a>;
    })}
  </nav>;
}
