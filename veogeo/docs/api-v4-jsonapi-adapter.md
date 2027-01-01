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
Resource-backed collections share only filters over common resource metadata.
Their type-specific filters are scoped to what can narrow that route:

The raster catalogue request enters through MapStore's `ResourcesGrid`, then
`api/persistence.getCatalogResources()`, then the GeoNode persistence provider
in `client/js/observables/persistence/index.js`, which calls the v4
`getResources()` adapter. `getResources()` passes the query through
`toV4Params()`, which converts catalogue `extent` to `filter[bbox]`. The
regression fixture
`client/js/observables/persistence/__tests__/catalogue-bbox-test.js` replays the
browser's owner/include/raster/page query through the persistence provider and
inspects the final serialized query string, including the absence of `extent`.

The shared resource filter vocabulary covers resource IDs/UUID, owner, title,
category, group, keyword and region relationships, publication flags, favorite
state, search, WGS84 bbox, and metadata-only state. These filters are available
only on resource-backed collections (and linked-resource reads). Catalog
collections, users, groups, styles, assets, executions, harvesting, facets, and
metadata options each keep their own filter vocabulary. A relation-count filter
such as catalog `resource-type` scopes related counts; it does not search the
catalog row's own fields.

| Collection | Type-specific filters |
| --- | --- |
| `resources` | `alternate(s)`, `resource-type(s)`, `application-type(s)`, `subtype(s)` |
| `datasets` | `alternate(s)`, `subtype(s)` |
| `maps` | None; the route already selects maps |
| `documents` | `subtype(s)` |
| `geoapps` | `application-type(s)` |

Other first-party wrappers use the contract for their own collection:

| Collection | Allowed filters |
| --- | --- |
| `users` | `ids`, `exclude-ids`, `owners-only`, `is-superuser`, `resource-type`, `resource-title`, `group`, `username`, `search` |
| `groups` | `ids`, `exclude-ids`, `auth-group-ids`, `title`, `slug`, `access`, `category`, `category-ids`, `category-slugs`, `search` |
| `executionrequest` | `action`, `resource` |

`resource-type` filters the polymorphic model kind, including GeoApp model
subclasses under `geoapp`. `application-type` filters the stored GeoNode
application type, such as `geostory`; legacy
`filter{resource_type}` maps to `filter[application-type]`. `bbox` applies to
resource collections because ResourceBase stores a WGS84 extent. Other
collection types use filters on their own fields or declared relationships.
Users and groups have their own filter sets, and execution requests accept only
`action` and `resource`. Detail requests accept no collection filters. The API
enforces the same scopes and returns JSON:API `400` for unsupported filters.
Its OpenAPI operation and `/{collection}/schema/` response are the authoritative
contracts when a filter changes.

MapStore's legacy `include[]=data` request for geoapps is not a JSON:API
relationship include. The adapter drops that legacy flag and retrieves the
configuration through `/geoapps/{id}/configuration/`.

The MapStore GeoStory security epic ignores story resources that do not have a
`data.layers` array and skips null layer entries. Protected layer services are
still detected and prompt for credentials. This guard is applied through
`patches/mapstore-protected-geostory-guard.patch`; its regression tests live in
MapStore2's `web/client/epics/__tests__/security-test.js`.

The focused contract suite is
`client/js/api/geonode/v4/__tests__/index-test.js`; it covers generic JSON:API
normalization, relationship resolution, pagination, v4 query translation,
and MapStore response adapters.
