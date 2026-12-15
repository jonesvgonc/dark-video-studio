# Internationalization guide

English (en-US) is the canonical development language. The interface also supports pt-BR, es-ES and fr-FR. The global selector and Settings → General share the application setting `interfaceLocale`. The browser preference is a local fallback. On first use, a supported browser language is selected, with English as the final fallback.

## Architecture

The React interface uses `src/ui/i18n.ts` for locale state, subscriptions, translation, formatting and status presentation. Resources are organized in `ui-common.ts`, `ui-messages.ts`, `ui-labels.ts`, `ui-translations.ts`, `ui-dynamic-translations.ts` and `ui-notices.ts`. The migrated resources have semantic aliases in `ui-semantic-keys.ts`. Prefer descriptive identifiers such as `settings.interfaceLanguage` for new work.

The settings service persists the interface locale separately from production language. Switching languages does not translate project content, change production settings or invalidate artifacts. User names, paths, prompts, model IDs and technical logs remain unchanged.

## Adding a message

Add a semantic key and four translations to the appropriate resource. Use `t("namespace.key", {count})` for named interpolation. Keep placeholders identical across locales. Use `Intl.PluralRules` for plural selection and `Intl` formatters for numbers and dates. Store technical identifiers separately from display labels.

The API can attach a `userMessage` with a stable code, translation key and severity. The interface resolves known keys at display time. Original API errors remain available for diagnostics and existing clients. Extend `classifyUserError` and the message resources when adding a known error category. Never include credentials in message parameters.

Run `npm run i18n:check`, `npm run lint` and `npm test` after changes. Review all four locales in the browser. Local translation scripts are development aids and do not run during the build.

In the development server, add `?pseudoLocale` to a route to expand translated interface text for layout inspection. This option is disabled in production builds.

## Adding a locale

Register the locale and its native name in `i18n.ts`, extend the schema in `general-settings.ts`, supply all resource values and status labels, and update the language selector tests. Add plural and formatting tests and inspect layouts at desktop and narrow widths. Preserve existing locale values when migrating settings.

## Current limitations

Some dynamic messages, built-in registry names and legacy validation text still require localization review. Technical provider diagnostics and user-generated content intentionally retain their original language. Human linguistic review is outstanding.
