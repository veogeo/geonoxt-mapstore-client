# MapStore dependency resolution

`mapstore-package-lock.json` is applied only to the isolated build checkout.
It derives from Actions run 50611768424, artifact 17360043001, using the
compatible npm audit fix and the maintained SheetJS, tar and underscore overrides.
The floating Patcher URL was pinned to 34c9e799affd0f37875b6f9968d2b5a96ce5688a.
The SHA-256 of the resulting lock is `1f7c4e836acf1e1e0badf938028e6c217442f99386cd5b22a2f7e648b4e3ec4a`.

The audit workflow checks the production and full trees, then installs with
`npm ci`, lints, tests and compiles that exact lock. The release uses the same
lock and Node 24.24.0. Review remaining high advisories by runtime reachability
before any further major-version changes. See issue 19.

The PDF print preview also sets PDF.js `isEvalSupported` to false through
`pdf-preview-no-eval.patch`, the workaround documented for
GHSA-wgrm-67xf-hhpq. The PDF.js package remains in the audit until a compatible
react-pdf upgrade is validated. See the advisory and issue 19.

JSONPath 1.3.0 and Lodash 4.18.1 are pinned through npm overrides.
The lock was resolved with `npm update jsonpath lodash --package-lock-only`
in Actions run 50615938570. The release runs `npm ci` with this exact lock.
PDF document previews use PDF.js with evaluation disabled and page navigation.
