import type {InterfaceLocale} from "./i18n";

export const messageRows:Record<string,[string,string,string,string]>={
  "errors.requestFailed":["The local request could not be completed.","Não foi possível concluir a solicitação local.","No se pudo completar la solicitud local.","La requête locale n’a pas pu aboutir."],
  "errors.validation":["Check the supplied values and try again.","Confira os valores informados e tente novamente.","Revisa los valores e inténtalo de nuevo.","Vérifiez les valeurs saisies et réessayez."],
  "validation.invalidType":["Enter a value of the expected type.","Informe um valor do tipo esperado.","Introduce un valor del tipo esperado.","Saisissez une valeur du type attendu."],
  "validation.tooSmall":["The value is below the permitted minimum.","O valor está abaixo do mínimo permitido.","El valor está por debajo del mínimo permitido.","La valeur est inférieure au minimum autorisé."],
  "validation.tooBig":["The value exceeds the permitted maximum.","O valor excede o máximo permitido.","El valor supera el máximo permitido.","La valeur dépasse le maximum autorisé."],
  "validation.invalidFormat":["Enter a value in the required format.","Informe um valor no formato exigido.","Introduce un valor con el formato requerido.","Saisissez une valeur au format requis."],
  "validation.invalidValue":["Select a supported value.","Selecione um valor aceito.","Selecciona un valor admitido.","Sélectionnez une valeur prise en charge."],
  "errors.notFound":["The requested resource was not found.","O recurso solicitado não foi encontrado.","No se encontró el recurso solicitado.","La ressource demandée est introuvable."],
  "errors.authorization":["Authorization is required before continuing.","É necessário autorizar antes de continuar.","Se requiere autorización para continuar.","Une autorisation est nécessaire pour continuer."],
  "errors.quota":["The provider quota is exhausted. Resume when capacity is available.","A cota do provedor foi esgotada. Retome quando houver capacidade.","Se agotó la cuota del proveedor. Reanuda cuando haya capacidad.","Le quota du fournisseur est épuisé. Reprenez lorsque la capacité sera disponible."],
  "errors.provider":["The provider is unavailable. Check its configuration and try again.","O provedor está indisponível. Confira a configuração e tente novamente.","El proveedor no está disponible. Revisa su configuración e inténtalo de nuevo.","Le fournisseur est indisponible. Vérifiez sa configuration et réessayez."],
  "errors.credentials":["Check the provider credentials in Settings.","Confira as credenciais do provedor nas Configurações.","Revisa las credenciales del proveedor en Configuración.","Vérifiez les identifiants du fournisseur dans les paramètres."],
  "errors.apiOffline":["Check that the local API is running.","Verifique se a API local está ativa.","Comprueba que la API local esté activa.","Vérifiez que l’API locale est en cours d’exécution."],
  "notifications.stageStarted":["Production stage started.","Etapa de produção iniciada.","Etapa de producción iniciada.","Étape de production démarrée."],
  "notifications.stageCompleted":["Production stage completed.","Etapa de produção concluída.","Etapa de producción completada.","Étape de production terminée."],
  "notifications.stageFailed":["Production stage failed.","Falha na etapa de produção.","Falló la etapa de producción.","Échec de l’étape de production."],
  "notifications.waitingConfiguration":["Waiting for configuration.","Aguardando configuração.","Esperando configuración.","En attente de configuration."],
  "notifications.waitingQuota":["Waiting for quota.","Aguardando cota.","Esperando cuota.","En attente de quota."],
  "notifications.waitingProvider":["Waiting for the provider.","Aguardando provedor.","Esperando al proveedor.","En attente du fournisseur."],
  "notifications.awaitingApproval":["Approval is required.","É necessária aprovação.","Se requiere aprobación.","Une approbation est nécessaire."],
  "notifications.artifactGenerated":["Artifact generated.","Artefato gerado.","Recurso generado.","Élément généré."],
  "notifications.jobCompleted":["Production completed.","Produção concluída.","Producción completada.","Production terminée."],
  "production.status.waitingForGpu":["Waiting for GPU resources","Aguardando recursos de GPU","Esperando recursos de GPU","En attente de ressources GPU"],
  "visual-studio.72e381d05989":["Use variables {environment}, {lighting}, etc.","Use variáveis {environment}, {lighting}, etc.","Usa las variables {environment}, {lighting}, etc.","Utilisez les variables {environment}, {lighting}, etc."],
  "common.selectedOne":["{count} item selected","{count} item selecionado","{count} elemento seleccionado","{count} élément sélectionné"],
  "common.selectedOther":["{count} items selected","{count} itens selecionados","{count} elementos seleccionados","{count} éléments sélectionnés"],
};
export const messageStrings=Object.fromEntries(Object.entries(messageRows).map(([key,row])=>[key,{"en-US":row[0],"pt-BR":row[1],"es-ES":row[2],"fr-FR":row[3]}])) as Record<string,Record<InterfaceLocale,string>>;

export type UserMessage={code:string;translationKey:string;params?:Record<string,string|number>;severity:"error"|"warning"|"info";recoveryAction?:string};
export function validationMessageKey(code:string){
  return ({invalid_type:"validation.invalidType",too_small:"validation.tooSmall",too_big:"validation.tooBig",invalid_format:"validation.invalidFormat",invalid_value:"validation.invalidValue"} as Record<string,string>)[code]??"errors.validation";
}
export function classifyUserError(message:string,status=500):UserMessage{
  const text=message.toLowerCase();
  const key=status===422||status===400?"errors.validation":status===404?"errors.notFound":
    /credential|api.?key|credencial|unauthenticated|invalid key/u.test(text)?"errors.credentials":
    /quota|rate.limit|resource.exhausted|\b429\b/u.test(text)?"errors.quota":
    /authorization|authoriz|permission|autoriz/u.test(text)?"errors.authorization":
    /provider|unavailable|connection|conexão|indisponível/u.test(text)?"errors.provider":"errors.requestFailed";
  const codes:Record<string,string>={"errors.validation":"VALIDATION_FAILED","errors.notFound":"RESOURCE_NOT_FOUND","errors.credentials":"INVALID_CREDENTIALS","errors.quota":"PROVIDER_QUOTA_EXCEEDED","errors.authorization":"AUTHORIZATION_REQUIRED","errors.provider":"PROVIDER_UNAVAILABLE","errors.requestFailed":"REQUEST_FAILED"};
  return {code:codes[key]!,translationKey:key,severity:"error"};
}
export const eventTranslationKeys:Record<string,string>={
  "stage-started":"notifications.stageStarted","stage-completed":"notifications.stageCompleted","stage-failed":"notifications.stageFailed",
  "waiting-for-configuration":"notifications.waitingConfiguration","waiting-for-quota":"notifications.waitingQuota",
  "waiting-for-provider":"notifications.waitingProvider","awaiting-approval":"notifications.awaitingApproval",
  "artifact-generated":"notifications.artifactGenerated","job-completed":"notifications.jobCompleted",
};
