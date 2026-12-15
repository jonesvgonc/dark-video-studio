import assert from "node:assert/strict";
import {test} from "node:test";
import {hasPersonalExperience} from "../src/production/phase2/personal-experience.ts";
import {createLlm} from "../src/production/phase2/adapters.ts";

test("personal experience check flags empty or generic input and accepts concrete first-person accounts",()=>{
  assert.equal(hasPersonalExperience(""),false);
  assert.equal(hasPersonalExperience("Escreva um roteiro interessante sobre game design para o meu canal no YouTube."),false);
  assert.equal(hasPersonalExperience("Quando trabalhei no meu primeiro jogo, eu precisei revisar o GDD com a equipe depois de um teste."),true);
  assert.equal(hasPersonalExperience("When I built my first game, our team changed the combat system after the first playtest."),true);
});

test("Ollama missing model errors identify the endpoint and selected model",async()=>{
  const llm=createLlm("ollama","missing-model",async()=>new Response("",{status:404}),"http://127.0.0.1:11434");
  await assert.rejects(llm.generate("test",new AbortController().signal),/Ollama returned HTTP 404.*missing-model/);
});
