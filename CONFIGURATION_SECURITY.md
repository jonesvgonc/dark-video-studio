# Configuration and credential security

- The Configuration Center shows whether a Google key is present, never its value.
- Provider settings and Production Profiles are distinct from credential material. Profile schemas reject unknown fields, including credential-like properties.
- The browser API remains loopback-only and requires an allowed local origin for profile mutation.
- Production Profile JSON import is validated as untrusted data and contains settings only; imported profiles cannot execute code or workflows.
- Google credentials can come from `.env`/process environment or the Windows Credential Manager. The environment value has precedence. The UI accepts a new value only through a write-only field; the key is never returned by status APIs and is not put in projects, profile snapshots, usage reports or exports.
- On Windows, the credential adapter uses a generic Windows Credential Manager entry scoped to the current user. Other platforms continue to use environment configuration. If the Windows store is unavailable in the current logon session, status reports it as unavailable and does not fall back to plaintext storage.
- FREE_ONLY, model allowlists, quotas and provider safeguards remain in the shared provider/quota infrastructure.
- The protected credential adapter and write-only UI are implemented. Credential operations are isolated behind `WindowsCredentialManagerVault`; tests inject a fake adapter, and the opt-in Windows integration test uses a temporary target and removes it in `finally`.
- Exports from the current Production Profile route include only the validated profile record. A broader configuration bundle and backup system has not yet been implemented.
