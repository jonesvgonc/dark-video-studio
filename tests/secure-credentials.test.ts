import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { WindowsCredentialManagerVault, googleCredentialStatus, resolveGoogleApiKey } from "../src/production/secure-credentials.ts";

test("credential vault validates values and delegates store operations without retaining a readable copy",()=>{
  let stored="";const target=`DarkVideoStudio.Test.${randomUUID()}`;
  const vault=new WindowsCredentialManagerVault(target,(operation,name,secret)=>{assert.equal(name,target);if(operation==="save")stored=`cipher:${secret}`;if(operation==="clear")stored="";if(operation==="exists")return stored?"true":"false";return operation==="read"?stored.replace(/^cipher:/u,""):"ok";});
  assert.throws(()=>vault.set("short"),/between 16 and 512/u);vault.set("mock-api-key-value-not-real");assert.equal(vault.has(),true);assert.equal(vault.get(),"mock-api-key-value-not-real");vault.clear();assert.equal(vault.has(),false);
});

test("environment credentials take precedence and status metadata never contains key material",()=>{
  const environment={GOOGLE_AI_API_KEY:"local-env-test-secret-value"} as NodeJS.ProcessEnv;
  const vault=new WindowsCredentialManagerVault("unused-test-target",()=>"vault-test-secret-value");
  const resolved=resolveGoogleApiKey(environment,vault);
  const status=googleCredentialStatus(environment,vault);
  assert.equal(resolved,"local-env-test-secret-value");
  assert.deepEqual(status,{environmentConfigured:true,vaultConfigured:false,source:"environment",configured:true,vaultAvailable:process.platform==="win32"});
  assert.equal(JSON.stringify(status).includes("local-env-test-secret-value"),false);
});

test("credential status degrades safely when the operating system has no protected vault",()=>{
  const environment={} as NodeJS.ProcessEnv;let vaultCalls=0;
  const vault=new WindowsCredentialManagerVault("unavailable-platform-target",()=>{vaultCalls++;throw new Error("must not access a platform vault");});
  const status=googleCredentialStatus(environment,vault,"linux");
  assert.deepEqual(status,{environmentConfigured:false,vaultConfigured:false,source:"missing",configured:false,vaultAvailable:false});
  assert.equal(resolveGoogleApiKey(environment,vault),undefined);assert.equal(vaultCalls,0);
});

test("Windows Credential Manager stores and retrieves a user-scoped credential across vault instances",{skip:process.platform!=="win32"||process.env.DVS_TEST_WINDOWS_CREDENTIAL_MANAGER!=="1"},()=>{
  const target=`DarkVideoStudio.Test.${randomUUID()}`;const dummy="local-test-key-that-is-not-a-real-Google-credential";
  const first=new WindowsCredentialManagerVault(target);try{first.set(dummy);assert.equal(first.has(),true);const reopened=new WindowsCredentialManagerVault(target);assert.equal(reopened.get(),dummy);reopened.clear();assert.equal(reopened.has(),false);}finally{first.clear();}
});
