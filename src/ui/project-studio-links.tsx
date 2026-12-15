import { Film, Rows3, Clapperboard } from "lucide-react";
import { projectStudioDestinations } from "./project-studio-destinations";

export function ProjectStudioLinks({ projectId }: { projectId: string }) {
  const icons = { visuals: Film, timeline: Rows3, youtube: Clapperboard };
  return <nav className="project-studio-links" aria-label={t("projects.openProjectStudio")}>
    {projectStudioDestinations(projectId).map(({ id, href }) => {
      const Icon = icons[id];
      return <a className="project-studio-link" data-studio={id} href={href} key={id}>
        <Icon size={16} /><span><strong>{t("navigation."+id)}</strong><small>{t("projectLinks."+id)}</small></span>
      </a>;
    })}
  </nav>;
}
import {t} from "./i18n";
