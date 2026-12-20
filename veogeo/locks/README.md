# MapStore dependency resolution

`mapstore-package-lock.json` is applied only to the isolated build checkout.
It derives from Actions run 50611768424, artifact 17360043001, using the
compatible npm audit fix and the maintained SheetJS, tar and underscore overrides.
The floating Patcher URL was pinned to 34c9e799affd0f37875b6f9968d2b5a96ce5688a.
The SHA-256 of the resulting lock is `42180baf2b7cfc32d27fca3e905dde81e53fa11d269cfecff7258fff564b7271`.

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

## Production advisory review

Actions run 50620479386 resolved the candidate with Node 24.24.0 and the
npm registry. Compared with the previous lock, production findings decreased
from 21 high and 14 moderate to 2 high and 14 moderate, with no critical
findings. The full development tree still reports 8 critical and 27 high.
The exact lock is rebuilt and tested by the audit and release workflows.

The remaining high entries are react-pdf and its pdfjs-dist dependency.
The document and print preview set `isEvalSupported: false` for the
GHSA-wgrm-67xf-hhpq vulnerability. A compatible major upgrade of react-pdf
requires separate viewer and worker integration testing.

The remaining production moderate findings include Bootstrap and Quill
content handling, XML parsing in the GeoStyler SLD parser, and JSZip in
shpjs. The latter two retain older nested dependencies. Review their input
paths before a major parser upgrade. Babel, glob, rimraf and the optional
canvas/native build chain also appear in the production dependency audit.
The complete tree additionally includes the documentation, test, development
server and webpack tooling advisories. These tools run in CI and are excluded
from the served application where possible. Keep issue 19 tracking any
remaining exposure and review the audit again on each release.

The override upgrades the Cesium navigation Markdown renderer, linkifier,
query decoding, Draft.js's Immutable 3, and selected transitive packages.
The production build and focused smoke tests check Markdown escaping and
links, Draft.js state and malformed query decoding.

Query-string 6.9.0 imports the decoder as a CommonJS function. Decoder 0.5.1
exports it as default. The isolated postinstall patch adapts that one import
after checking both versions. The smoke test exercises malformed and valid
queries. Keeping 0.2.2 leaves GHSA-qr28-fpjm-wq7f open.
