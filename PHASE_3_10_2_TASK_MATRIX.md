# Phase 3.10.2 task matrix

| Area | State | Evidence |
| --- | --- | --- |
| Global selector and independent setting | Implemented | `src/ui/i18n.ts`, `language-setting.tsx`, `general-settings.ts` |
| Four locale resources | Implemented, review ongoing | `npm run i18n:check` |
| Studio and shell text | Migrated, review ongoing | UI components and translation resources |
| Known API errors and events | Partial | `ui-messages.ts` and API response contract |
| Formatting and plural forms | Partial | `i18n.test.ts` |
| Visual review | Partial | 64 isolated browser screenshots in the [local gallery](C:/Users/Jones/AppData/Local/Temp/dvs-i18n-visual-review/index.html); representative screens inspected |
| Automated validation | Partial | Localization, lint, UI build, Remotion bundle and browser checks passed. Full suite 297 passed, 10 failed, 1 skipped due to missing local research fixtures and an opt-in test |
| Safe deployment | Pending | Active instance must be checked before deployment |
| Native linguistic review | Pending | Human review required |

Do not mark this phase complete until remaining dynamic text, validation messages, built-in display names and layout checks have been reviewed.
