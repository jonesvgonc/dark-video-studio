import {useSyncExternalStore} from "react";
import {localizedInterfaceStrings} from "./ui-translations.ts";
import {commonStrings} from "./ui-common.ts";
import {messageStrings,eventTranslationKeys,validationMessageKey,type UserMessage} from "./ui-messages.ts";
import {dynamicStrings} from "./ui-dynamic-translations.ts";
import {displayLabel} from "./ui-labels.ts";
import {noticeStrings} from "./ui-notices.ts";
import {semanticKeys} from "./ui-semantic-keys.ts";
import {productionStrings} from "./production-locales.ts";

export const locales=["en-US","pt-BR","es-ES","fr-FR"] as const;
export type InterfaceLocale=typeof locales[number];
export const languageNames:Record<InterfaceLocale,string>={"en-US":"English","pt-BR":"Português (Brasil)","es-ES":"Español","fr-FR":"Français"};
export function supportedLocale(value:unknown):InterfaceLocale|undefined {
  if(typeof value!=="string")return;
  const normalized=value.toLowerCase().replace("_","-");
  return locales.find(locale=>locale.toLowerCase()===normalized)??locales.find(locale=>locale.slice(0,2)===normalized.split("-")[0]);
}
export function resolveInterfaceLocale(selected:unknown,saved:unknown,preferences:readonly string[]):InterfaceLocale {
  return supportedLocale(selected)??supportedLocale(saved)??preferences.map(supportedLocale).find(Boolean)??"en-US";
}

const messages={
  "en-US":{
    "navigation.dashboard":"Dashboard","navigation.projects":"Projects","navigation.scripts":"Script Studio","navigation.audio":"Audio Studio","navigation.silenceEditor":"Silence Editor","navigation.voiceStudio":"Voice Studio","navigation.visuals":"Visual Studio","navigation.presenterStudio":"Presenter Studio","navigation.prompts":"Visual Prompt Studio","navigation.timeline":"Timeline & subtitles","navigation.youtube":"Thumbnail & YouTube","navigation.queue":"Production queue","navigation.providers":"Providers","navigation.settings":"Settings",
    "shell.studio":"Studio","shell.workspace":"My studio","shell.localWorkspace":"Local workspace","shell.help":"Help and status","shell.localDescription":"Your projects stay on this device.","shell.localProject":"Local project","shell.openMenu":"Open menu","shell.collapseMenu":"Collapse menu","shell.search":"Search projects…","shell.active":"Local application active",
    "settings.interfaceLanguage":"Interface language","settings.languageHelp":"Changes the interface immediately. Project languages remain unchanged.",
  },
  "pt-BR":{
    "navigation.dashboard":"Visão geral","navigation.projects":"Projetos","navigation.scripts":"Script Studio","navigation.audio":"Audio Studio","navigation.silenceEditor":"Editor de Silêncio","navigation.voiceStudio":"Voice Studio","navigation.visuals":"Visual Studio","navigation.presenterStudio":"Presenter Studio","navigation.prompts":"Visual Prompt Studio","navigation.timeline":"Timeline e legendas","navigation.youtube":"Thumbnail e YouTube","navigation.queue":"Fila de produção","navigation.providers":"Provedores","navigation.settings":"Configurações",
    "shell.studio":"Estúdio","shell.workspace":"Meu estúdio","shell.localWorkspace":"Workspace local","shell.help":"Ajuda e status","shell.localDescription":"Seus projetos ficam neste dispositivo.","shell.localProject":"Projeto local","shell.openMenu":"Abrir menu","shell.collapseMenu":"Recolher menu","shell.search":"Buscar projetos…","shell.active":"Aplicação local ativa",
    "settings.interfaceLanguage":"Idioma da interface","settings.languageHelp":"Altera a interface imediatamente. Os idiomas dos projetos permanecem iguais.",
  },
  "es-ES":{
    "navigation.dashboard":"Panel principal","navigation.projects":"Proyectos","navigation.scripts":"Estudio de guiones","navigation.audio":"Estudio de audio","navigation.silenceEditor":"Editor de silencios","navigation.voiceStudio":"Estudio de voz","navigation.visuals":"Estudio visual","navigation.presenterStudio":"Estudio de presentador","navigation.prompts":"Estudio de prompts visuales","navigation.timeline":"Línea de tiempo y subtítulos","navigation.youtube":"Miniatura y YouTube","navigation.queue":"Cola de producción","navigation.providers":"Proveedores","navigation.settings":"Configuración",
    "shell.studio":"Estudio","shell.workspace":"Mi estudio","shell.localWorkspace":"Espacio local","shell.help":"Ayuda y estado","shell.localDescription":"Tus proyectos permanecen en este dispositivo.","shell.localProject":"Proyecto local","shell.openMenu":"Abrir menú","shell.collapseMenu":"Contraer menú","shell.search":"Buscar proyectos…","shell.active":"Aplicación local activa",
    "settings.interfaceLanguage":"Idioma de la interfaz","settings.languageHelp":"Cambia la interfaz inmediatamente. Los idiomas de los proyectos se mantienen.",
  },
  "fr-FR":{
    "navigation.dashboard":"Tableau de bord","navigation.projects":"Projets","navigation.scripts":"Studio de scénarisation","navigation.audio":"Studio audio","navigation.silenceEditor":"Éditeur des silences","navigation.voiceStudio":"Studio vocal","navigation.visuals":"Studio visuel","navigation.presenterStudio":"Studio présentateur","navigation.prompts":"Studio de prompts visuels","navigation.timeline":"Chronologie et sous-titres","navigation.youtube":"Miniature et YouTube","navigation.queue":"File de production","navigation.providers":"Fournisseurs","navigation.settings":"Paramètres",
    "shell.studio":"Studio","shell.workspace":"Mon studio","shell.localWorkspace":"Espace local","shell.help":"Aide et état","shell.localDescription":"Vos projets restent sur cet appareil.","shell.localProject":"Projet local","shell.openMenu":"Ouvrir le menu","shell.collapseMenu":"Réduire le menu","shell.search":"Rechercher des projets…","shell.active":"Application locale active",
    "settings.interfaceLanguage":"Langue de l’interface","settings.languageHelp":"La langue de l’interface change immédiatement. Les langues des projets restent inchangées.",
  },
};
export type TranslationKey=keyof typeof messages["en-US"];
let current:InterfaceLocale="en-US";
const listeners=new Set<()=>void>();
export function setInterfaceLocale(locale:InterfaceLocale){
  current=locale;
  if(typeof document!=="undefined")document.documentElement.lang=locale;
  listeners.forEach(listener=>listener());
}
export function getInterfaceLocale(){return current;}
export function label(value:string){return displayLabel(value,current);}
export function t(key:TranslationKey|string,params:Record<string,string|number>={}){
  const original=key;
  key=semanticKeys[key]??key;
  const value=productionStrings[original]?.[current]??messageStrings[original]?.[current]??commonStrings[original]?.[current]??(messages[current] as Record<string,string>)[key]??(key.startsWith("status.")?statusLabels[current][key.slice(7)]:undefined)??messageStrings[key]?.[current]??commonStrings[key]?.[current]??noticeStrings[key]?.[current]??dynamicStrings[key]?.[current]??localizedInterfaceStrings[key]?.[current];
  const formatted=(value??(messages["en-US"] as Record<string,string>)[key]??key).replace(/\{(\w+)\}/gu,(match,name:string)=>String(params[name]??match));
  return typeof window!=="undefined"&&(import.meta as ImportMeta & {env?:{DEV?:boolean}}).env?.DEV&&new URLSearchParams(window.location.search).has("pseudoLocale")?pseudoLocalize(formatted):formatted;
}
export function pluralSelected(count:number){
  const category=new Intl.PluralRules(current).select(count);
  return t(category==="one"?"common.selectedOne":"common.selectedOther",{count:formatInterfaceNumber(count)});
}
export function localizeEvent(type:string){return eventTranslationKeys[type]?t(eventTranslationKeys[type]!):undefined;}
export function localizeUserMessage(message:UserMessage|undefined){return message&&messageStrings[message.translationKey]?t(message.translationKey,message.params):undefined;}
export function localizeValidation(code:string){return t(validationMessageKey(code));}
export function useInterfaceLocale(){return useSyncExternalStore(listener=>{listeners.add(listener);return()=>listeners.delete(listener);},getInterfaceLocale,getInterfaceLocale);}
export function translationResources(){return messages;}

export const statusLabels:Record<InterfaceLocale,Record<string,string>>={
  "en-US":{Pending:"Pending",Ready:"Ready",Running:"Running",Paused:"Paused",Completed:"Completed",Failed:"Failed",Cancelled:"Cancelled",Waiting:"Waiting",WaitingForGpu:"Waiting for GPU resources",WaitingForConfiguration:"Waiting for configuration",WaitingForAuthorization:"Waiting for authorization",WaitingForQuota:"Waiting for quota",WaitingForProvider:"Waiting for provider",AwaitingApproval:"Awaiting approval",Draft:"Draft",Archived:"Archived"},
  "pt-BR":{Pending:"Pendente",Ready:"Pronto",Running:"Em execução",Paused:"Pausado",Completed:"Concluído",Failed:"Falhou",Cancelled:"Cancelado",WaitingForConfiguration:"Aguardando configuração",WaitingForAuthorization:"Aguardando autorização",WaitingForQuota:"Aguardando cota",WaitingForProvider:"Aguardando provedor",AwaitingApproval:"Aguardando aprovação",Draft:"Rascunho",Archived:"Arquivado"},
  "es-ES":{Pending:"Pendiente",Ready:"Listo",Running:"En ejecución",Paused:"En pausa",Completed:"Completado",Failed:"Falló",Cancelled:"Cancelado",WaitingForConfiguration:"Esperando configuración",WaitingForAuthorization:"Esperando autorización",WaitingForQuota:"Esperando cuota",WaitingForProvider:"Esperando proveedor",AwaitingApproval:"Esperando aprobación",Draft:"Borrador",Archived:"Archivado"},
  "fr-FR":{Pending:"En attente",Ready:"Prêt",Running:"En cours",Paused:"En pause",Completed:"Terminé",Failed:"Échec",Cancelled:"Annulé",WaitingForConfiguration:"En attente de configuration",WaitingForAuthorization:"En attente d’autorisation",WaitingForQuota:"En attente de quota",WaitingForProvider:"En attente du fournisseur",AwaitingApproval:"En attente d’approbation",Draft:"Brouillon",Archived:"Archivé"},
};
export function localizeStatus(status:string,locale:InterfaceLocale=current){
  if(status==="WaitingForGpu")return messageStrings["production.status.waitingForGpu"]![locale];
  if(status==="Waiting")return ({"en-US":"Waiting","pt-BR":"Aguardando","es-ES":"En espera","fr-FR":"En attente"} as const)[locale];
  return statusLabels[locale][status]??status;
}
export function formatInterfaceNumber(value:number,locale:InterfaceLocale=current){return new Intl.NumberFormat(locale).format(value);}
export function formatInterfaceDuration(seconds:number,locale:InterfaceLocale=current){
  if(!Number.isFinite(seconds)||seconds<0)return "—";
  const parts=[{unit:"minute",value:Math.floor(seconds/60)},{unit:"second",value:Math.floor(seconds%60)}] as const;
  return parts.filter(part=>part.value>0||part.unit==="second"&&seconds<60)
    .map(part=>new Intl.NumberFormat(locale,{style:"unit",unit:part.unit,unitDisplay:"short"}).format(part.value)).join(" ");
}
export function formatInterfaceDate(value:Date|string,locale:InterfaceLocale=current,options?:Intl.DateTimeFormatOptions){return new Intl.DateTimeFormat(locale,options??{dateStyle:"medium",timeStyle:"short"}).format(new Date(value));}
export function pseudoLocalize(value:string){
  const protectedParts=/(\{\w+\}|Dark Video Studio|ComfyUI|Ollama|Remotion|FFmpeg|Gemini|Piper|YouTube|[A-Za-z]+:\/\/\S+)/gu;
  return "［"+value.split(protectedParts).map((part,index)=>index%2?part:part.replace(/[aeiou]/giu,c=>({a:"áá",e:"éé",i:"íí",o:"óó",u:"úú"}[c.toLowerCase()]??c))).join("")+"］";
}
