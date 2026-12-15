# Phase 3.10.2 status

The interface localization implementation is in progress. English, Brazilian Portuguese, Spanish and French are available in the global selector and Settings. Interface preferences are stored independently of production language.

The application uses local resources and no paid translation API. Existing projects, production journals and credentials remain untouched. Validation uses an isolated local workspace. No active production service was restarted.

## Acceptance

## Validation evidence

- `npm run i18n:check` passed for all four locales and registered resource groups. It measures key coverage and placeholder consistency.
- `npm run lint` passed, including TypeScript. Focused localization tests passed 3/3.
- Browser automation verified locale switching, route preservation, browser persistence and translated Visual Studio tabs. An isolated API settings write/read preserved the production language.
- The isolated UI production build and Remotion bundle succeeded. Vite reported a bundle-size advisory.
- The full suite ran 308 tests, with 297 passed, 10 failed and 1 skipped. The ten failures reference missing `projects/research-catalog.json` or `projects/brazil-wwii.json`. No production files were recreated to satisfy those tests.
- The local gallery contains 64 actual browser screenshots, including a fixture project and a missing-project error screen. Open [the gallery](C:/Users/Jones/AppData/Local/Temp/dvs-i18n-visual-review/index.html).
- No paid translation API was called. Translation drafts were produced with local Ollama and reviewed selectively. Professional native-speaker review remains outstanding.

See [the task matrix](PHASE_3_10_2_TASK_MATRIX.md) for evidence and remaining gates. The development build has not been deployed over the running application. Native-speaker review has not been performed.
