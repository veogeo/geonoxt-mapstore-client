# Repository instructions

- All GeoNoXT changes to MapStore2 must live as overlay source or patch files under `veogeo/`; integrate framework changes only through `veogeo/apply-overlay.sh`.
- Never edit, stage, commit, push, or change the gitlink for `geonode_mapstore_client/client/MapStore2`. Do not create commits in the upstream MapStore2 submodule.
- Applying the overlay materializes patches in the submodule for a build. After a local build or patch inspection, restore the submodule worktree so it is clean. Keep the permanent change in the top-level repository under `veogeo/`.
