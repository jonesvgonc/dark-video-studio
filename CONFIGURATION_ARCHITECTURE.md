# Configuration architecture (current implementation)

## Applied precedence

1. Factory defaults are provided by the existing validated schemas and versioned registries.
2. `.studio/general-settings.json` stores validated defaults for new production forms and is applied only while the wizard remains untouched.
3. Selecting a Production Profile copies its versioned defaults over the general defaults.
4. Subsequent explicit choices in the project wizard replace the selected defaults.
5. At preflight and project creation, the local API resolves the selected profile ID against the registry and pins `{id, version, snapshot}` into the validated project configuration.
6. The project configuration and batch job snapshots remain independent of later profile edits.
7. Provider credentials resolve from the local environment first and the Windows Credential Manager second; secrets remain outside the configuration hierarchy.

Profile selection is an explicit user action. No profile is silently applied. Environment credentials do not override a model, provider or authorization setting in a project. Existing provider quota and FREE_ONLY gates remain authoritative.

## Production Profile persistence

`src/production/phase2/production-profiles.ts` stores profile metadata and immutable versions in `.studio/production-profiles.sqlite`. The preset seeder inserts only missing IDs. Editing appends a revision, while existing project snapshots retain the exact profile version and content used at project creation.

The current profile schema supports production mode, target format/language/duration/outputs, script and video template references, LLM/TTS/image providers, visual asset policy/order, subtitle/audio preset IDs and approval policy. General defaults use a separate strict schema and are validated against existing script/video/subtitle registries before persistence. Workspace paths are not editable through this settings panel and existing project roots are unchanged.

General Settings also stores local Ollama endpoint/model and ComfyUI endpoint/checkpoint defaults. The local provider panel writes these validated values to `.studio/general-settings.json`; project overrides can pin different values. New projects inherit the configured defaults unless explicit provider settings are supplied. Provider health checks and Ollama LLM requests use the selected project's endpoint and model. ComfyUI generation still requires an installed compatible model/checkpoint and a valid project workflow; changing its endpoint does not install or validate a model.

## API boundary

The local UI API exposes read methods and trusted-origin mutation operations for profile list/get/create/update/duplicate/archive/restore/import/export/resolve. Profile inputs use strict Zod validation. Provider configuration returns credential presence only. Secrets are excluded from profile exports and project snapshots.

## Migration and compatibility

Profiles live in a new independent SQLite database. Existing project configuration files, SQLite databases, quota records, caches and artifacts are not migrated or rewritten by seeding. Existing environment and CLI configuration remain valid.

## Current boundaries

- Configuration bundle v1 embeds immutable snapshots for Script Templates, Video Templates, Subtitle Presets, Voice Profiles, Audio Processing Presets and Image Quality Presets. It validates content hashes, reuses identical local revisions, remaps conflicting registry IDs, and requires explicit confirmation. Other registry classes and multi-store rollback after disk/storage failure are outside v1.
- Batch profile selection is integrated into the audio-directory flow and shared resolver; broader batch screens, per-item override inspection and generated-artifact impact coverage remain tracked under C381-12/C381-15.
- Protected user-entered credential storage is implemented on Windows; non-Windows platforms continue to use environment configuration.
- SQLite backup creation, validation, isolated restore preview, comparison and explicit retention cleanup are implemented. Active database replacement and general migration tooling remain unavailable.
# Diagnóstico de escrita local (Windows)

Os bancos SQLite e arquivos de configuração usam o workspace local selecionado pelo processo. Um erro como `unable to open database file` não comprova, sozinho, defeito de esquema ou corrupção do banco. O contexto de execução importa: nesta validação, uma sessão de navegador que usava o workspace regular falhou ao abrir o banco, enquanto testes do serviço e da API gravaram em workspaces temporários isolados.

Para separar restrição do processo de permissões do Windows:

1. Registre o código e a mensagem da exceção no processo que falhou; não inclua credenciais nem caminhos privados em relatórios exportados.
2. Confirme que o diretório indicado por `DVS_WORKSPACE` existe e que a mesma conta Windows consegue criar e remover um arquivo temporário nele.
3. Reproduza a mesma operação pelo processo local aprovado, usando a mesma conta e o mesmo `DVS_WORKSPACE` (por exemplo, `npm test` para a regressão isolada e depois o endpoint local da operação afetada).
4. Se a operação funciona no processo local aprovado e falha apenas em uma sessão restrita do navegador, trate como diferença de contexto/sandbox. Se falha em ambos, verifique caminho, ACL da pasta, bloqueio do arquivo e acesso ao volume antes de classificar como defeito da aplicação.

Uma resposta de health check não prova acesso de escrita ao SQLite; a reprodução deve executar a operação de leitura/gravação correspondente. Os testes da Phase 3.8.1 criam workspaces e bancos temporários, confirmam persistência após reabrir o store e removem os fixtures ao terminar.
