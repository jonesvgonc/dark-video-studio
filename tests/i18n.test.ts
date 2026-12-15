import assert from "node:assert/strict";
import {test} from "node:test";
import {locales,localizeStatus,resolveInterfaceLocale,supportedLocale,translationResources,formatInterfaceDate,formatInterfaceNumber,pseudoLocalize,setInterfaceLocale,t,pluralSelected,localizeEvent,localizeUserMessage,label} from "../src/ui/i18n.ts";
import {classifyUserError} from "../src/ui/ui-messages.ts";
import {generalSettingsSchema} from "../src/production/phase2/general-settings.ts";

test("resolves interface preferences independently of content language",()=>{
  assert.equal(resolveInterfaceLocale("fr-FR","pt-BR",["en-US"]),"fr-FR");
  assert.equal(resolveInterfaceLocale(null,"pt-BR",["en-US"]),"pt-BR");
  assert.equal(resolveInterfaceLocale(null,null,["de-DE","es-MX"]),"es-ES");
  assert.equal(resolveInterfaceLocale(null,null,["de-DE"]),"en-US");
  assert.equal(supportedLocale("pt"),"pt-BR");
  const settings=generalSettingsSchema.parse({language:"en",interfaceLocale:"fr-FR"});
  assert.equal(settings.language,"en");assert.equal(settings.interfaceLocale,"fr-FR");
});

test("messages, plural forms and labels follow the interface locale",()=>{
  for(const locale of locales){
    setInterfaceLocale(locale);
    assert.ok(pluralSelected(1).includes("1"));
    assert.ok(pluralSelected(1200).includes(new Intl.NumberFormat(locale).format(1200)));
    assert.notEqual(localizeEvent("stage-completed"),undefined);
    assert.notEqual(localizeUserMessage(classifyUserError("HTTP 429")),undefined);
    assert.notEqual(label("Visão geral"),"");
    assert.equal(label("User project name"),"User project name");
  }
  setInterfaceLocale("en-US");
  assert.equal(classifyUserError("invalid API key").code,"INVALID_CREDENTIALS");
  assert.equal(classifyUserError("HTTP 429").code,"PROVIDER_QUOTA_EXCEEDED");
  assert.equal(classifyUserError("bad input",422).code,"VALIDATION_FAILED");
  assert.equal(t("errors.requestFailed"),"The local request could not be completed.");
});
test("resources and status labels exist for each locale",()=>{
  const resources=translationResources(), keys=Object.keys(resources["en-US"]).sort();
  for(const locale of locales){
    assert.deepEqual(Object.keys(resources[locale]).sort(),keys);
    assert.ok(Object.values(resources[locale]).every(value=>value.trim()));
    assert.notEqual(localizeStatus("WaitingForQuota",locale),"WaitingForQuota");
    assert.ok(formatInterfaceDate("2026-12-14T12:00:00Z",locale));
    assert.ok(formatInterfaceNumber(1234.5,locale));
  }
  assert.ok(pseudoLocalize("Images: {count}").includes("{count}"));
});
