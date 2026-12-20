undefined
The SheetJS security patch targets the wrapper package manifest and pins
the official 0.20.3 tarball. The audit workflow tests the materialized client
with the same source. See `docs/dependency-audit.md` for evidence and remaining
dependency findings.

The dependency override patch follows the SheetJS patch and pins tar 8.1.10
and underscore 1.13.8 for transitive consumers. Verify their compatibility
with the full client suite and audit results before publishing.
