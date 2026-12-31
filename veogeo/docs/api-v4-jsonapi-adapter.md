# GeoNoXT API v4 JSON:API client adapter

`client/js/api/geonode/v4/index.js` uses one generic JSON:API normalizer for
resource objects and collections. `normalizeJsonApiResource()` converts
kebab-case attribute names to the MapStore snake-case form, preserves opaque
IDs while converting safe integer IDs, fills both `id` and `pk`, and resolves
relationship identifiers from the document's `included` array. To-one
relationships become one object or `null`; to-many relationships become an
array. `normalizeJsonApiCollection()` applies that contract to `data`.

Resource-specific adapters add only the compatibility fields MapStore needs,
such as resource kind, extent, permissions, and downloadable URLs. User,
group, execution, asset, and resource-type adapters use the shared JSON:API
normalizer before adding their MapStore-facing aliases.

`toV4Params()` translates legacy query spellings and pagination into the v4
query grammar. Collection wrappers pass their own allow-list to the translator,
which throws before making a request if a filter belongs to another endpoint.
Resource-backed collections (resources, datasets, maps, documents, and
geoapps) support `bbox`; only resources and datasets support `alternate` and
`alternates`. Users and groups have their own filter sets, so a user request
cannot carry `bbox`. Execution requests accept only `action` and `resource`.
The API enforces the same scopes and returns JSON:API `400` for unsupported
filters. Its OpenAPI operation and `/{collection}/schema/` response are the
authoritative contracts when a filter changes.

MapStore's legacy `include[]=data` request for geoapps is not a JSON:API
relationship include. The adapter drops that legacy flag and retrieves the
configuration through `/geoapps/{id}/configuration/`.

The focused contract suite is
`client/js/api/geonode/v4/__tests__/index-test.js`; it covers generic JSON:API
normalization, relationship resolution, pagination, v4 query translation,
and MapStore response adapters.
