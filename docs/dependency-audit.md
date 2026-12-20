# Dependency audit

Issue #19 tracks the findings and remediation. The workflow
`dependency-audit.yml` resolves metadata from the npm registry with Node
24.24.0 and MapStore2 commit de200ae0bce68bd24e146e84acd981d48115e5ea.
The artifact contains the resolved lockfile and separate production and full
audit reports. A fresh resolution can differ from the published wheel because
the client does not track a lockfile. Review each advisory's dependency path,
runtime reachability and compatible upgrade before changing the build inputs.

The overlay pins SheetJS 0.20.3 from the official
https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz distribution.
The previous npm 0.18.5 release triggered the two SheetJS advisories.
The workflow tests the patched client and evaluates compatible fixes and
temporary transitive overrides separately. The trials do not change release
inputs. Review their results and the lockfile before adopting further changes.

The overlay also pins npm overrides for tar 8.1.10 and underscore 1.13.8.
The full client build and tests must pass with these versions. The audit
prints the resolved versions of any remaining critical findings. Overrides
can affect transitive API compatibility, so review the CI evidence before
promoting the wheel. The dependency tree is still resolved without a
committed lockfile.
