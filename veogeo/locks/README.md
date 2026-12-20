# MapStore dependency resolution

`mapstore-package-lock.json` is applied only to the isolated build checkout.
It derives from Actions run 50611768424, artifact 17360043001, using the
compatible npm audit fix and the maintained SheetJS, tar and underscore overrides.
The floating Patcher URL was pinned to 34c9e799affd0f37875b6f9968d2b5a96ce5688a.
The SHA-256 of the resulting lock is `bbff1789b446964e656d263d32278035fef11afc2609458089de2de52b7263c0`.

The audit workflow checks the production and full trees, then installs with
`npm ci`, lints, tests and compiles that exact lock. The release uses the same
lock and Node 24.24.0. Review remaining high advisories by runtime reachability
before any further major-version changes. See issue 19.

The PDF print preview also sets PDF.js `isEvalSupported` to false through
`pdf-preview-no-eval.patch`, the workaround documented for
GHSA-wgrm-67xf-hhpq. The PDF.js package remains in the audit until a compatible
react-pdf upgrade is validated. See the advisory and issue 19.
