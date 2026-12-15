import {useMutation} from "@tanstack/react-query";
import {api} from "./api";
import {languageNames,locales,setInterfaceLocale,t,useInterfaceLocale,type InterfaceLocale} from "./i18n";

export function InterfaceLanguageSetting(){
  const locale=useInterfaceLocale();
  const save=useMutation({mutationFn:async(value:InterfaceLocale)=>{
    setInterfaceLocale(value);
    try{localStorage.setItem("dvs.interfaceLocale",value);}catch{/* storage unavailable */}
    await api("general-settings",{method:"PUT",body:JSON.stringify({interfaceLocale:value})});
  }});
  return <label className="form-label">{t("settings.interfaceLanguage")}
    <select value={locale} onChange={event=>save.mutate(event.target.value as InterfaceLocale)}>
      {locales.map(item=><option key={item} value={item}>{languageNames[item]}</option>)}
    </select><small>{t("settings.languageHelp")}</small>
    {save.isError&&<small role="alert">{save.error.message}</small>}
  </label>;
}
