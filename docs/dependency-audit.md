# Dependency audit

Issue #19 tracks the findings and remediation. The workflow
`dependency-audit.yml` resolves metadata from the npm registry with Node
24.24.0 and MapStore2 commit de200ae0bce68bd24e146e84acd981d48115e5ea.
The artifact contains the resolved lockfile and separate production and full
audit reports. A fresh resolution can differ from the published wheel because
the client does not track a lockfile. Review each advisory's dependency path,
runtime reachability and compatible upgrade before changing the build inputs.
