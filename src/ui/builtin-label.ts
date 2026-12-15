import {label} from "./i18n.ts";
const builtins:Record<string,string>={
  "historical-documentary":"Historical Documentary","mystery-documentary":"Mystery Documentary",
  "technology-explained":"Technology Explained","crazydev-opinion":"CrazyDev Opinion",
  "personal-experience":"Personal Experience","tutorial":"Tutorial","top-10":"Top 10",
  "news-analysis":"News Analysis","storytelling":"Storytelling","youtube-shorts":"YouTube Shorts","custom":"Custom",
  "documentary":"Documentary","clean-visual-commentary":"Clean Visual Commentary",
  "crazydev-visual-commentary":"CrazyDev Visual Commentary","educational-explainer":"Educational Explainer","short-form":"Short Form",
};
export function builtinLabel(id:string,name:string,version:number){
  return version===1&&builtins[id]===name?label(name):name;
}
