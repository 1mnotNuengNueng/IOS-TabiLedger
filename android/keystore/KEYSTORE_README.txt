TabiLedger Release Keystore Notes
================================

File: tabiledger-release.jks
Alias: tabiledger
Format: PKCS12 (RSA 2048-bit, validity 10,000 days)

IMPORTANT:
- Keep `tabiledger-release.jks` and `keystore.properties` backed up in a private offline location.
- Never commit `.jks` or `keystore.properties` to git (already listed in `.gitignore`).
- Future Android APK updates (`app.tabiledger.finance`) MUST be signed with this exact keystore so Android allows upgrading in-place without uninstalling existing data.
