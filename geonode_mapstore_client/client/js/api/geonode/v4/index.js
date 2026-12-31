/*
 * Copyright 2026, GeoSolutions Sas.
 * All rights reserved.
 *
 * This source code is licensed under the BSD-style license found in the
 * LICENSE file in the root directory of this source tree.
 */

import axios from '@mapstore/framework/libs/ajax';
import merge from 'lodash/merge';
import mergeWith from 'lodash/mergeWith';
import isArray from 'lodash/isArray';
import isString from 'lodash/isString';
import isObject from 'lodash/isObject';
import castArray from 'lodash/castArray';
import get from 'lodash/get';
import { mergeConfigsPatch } from '@mapstore/patcher';
import {
    getApiToken,
    paramsSerializer,
    getGeoNodeConfig,
    getGeoNodeLocalConfig
} from '@js/utils/APIUtils';
import { getOidcAccessToken } from '@js/noxt/oidc/OidcTokenUtils';
import { loadOidcClientConfig } from '@js/noxt/oidc/OidcClientConfig';
import { getOidcAccountInfo } from '@js/noxt/oidc/account';
import {
    ResourceTypes,
    availableResourceTypes,
    setAvailableResourceTypes,
    getDownloadUrlInfo,
    isDefaultDatasetSubtype
} from '@js/utils/ResourceUtils';
import {
    RESOURCES,
    DOCUMENTS,
    DATASETS,
    MAPS,
    GEOAPPS,
    USERS,
    RESOURCE_TYPES,
    GROUPS,
    EXECUTION_REQUEST,
    UPLOADS,
    USER_INFO,
    OIDC_CONFIG,
    getEndpoints as getV4Endpoints,
    getEndpointUrl,
    getQueryParams,
    toV4Params,
    V4_COLLECTION_FILTERS
} from './constants';

const DEFAULT_INCLUDES = 'owner,category,group,keywords,thesaurus-keywords,regions,license,restriction-code-type,spatial-representation-type,executions';
const idValue = (id) => (/^\d+$/.test(String(id)) && Number.isSafeInteger(Number(id)) ? Number(id) : id);
const kebabToSnake = (value) => value.replace(/-([a-z])/g, (_match, letter) => `_${letter}`);
const normalizeAttributes = (attributes = {}) => Object.entries(
    attributes && typeof attributes === 'object' && !Array.isArray(attributes) ? attributes : {}
).reduce((result, [key, value]) => ({
    ...result,
    [kebabToSnake(key)]: value
}), {});
const normalizeDownloadUrls = (values) => Array.isArray(values)
    ? values.map((value) => normalizeAttributes(value))
    : values;

const indexedIncluded = (body = {}) => new Map((Array.isArray(body?.included) ? body.included : [])
    .filter((item) => item?.type !== undefined && item?.id !== undefined)
    .map((item) => [`${item.type}:${item.id}`, item]));

const normalizeIncluded = (item) => {
    if (!item) return null;
    const normalized = { ...normalizeAttributes(item.attributes), id: idValue(item.id), pk: idValue(item.id) };
    if (item.type === 'groups') {
        normalized.title = normalized.title || normalized.name;
        normalized.name = normalized.title;
        normalized.logo = normalized.logo_url || normalized.logo;
    }
    if (item.type === 'users') {
        normalized.avatar = normalized.avatar_url || normalized.avatar;
        normalized.first_name = normalized.first_name || normalized.firstName;
        normalized.last_name = normalized.last_name || normalized.lastName;
    }
    if (item.type === 'categories') normalized.gn_description = normalized.gn_description || normalized.gnDescription;
    if (item.type === 'executions') {
        normalized.exec_id = item.id;
        normalized.func_name = normalized.function_name;
        normalized.input_params = normalized.input_parameters || {};
        normalized.output_params = normalized.output_parameters || {};
    }
    return normalized;
};

/** Normalize the JSON:API envelope without imposing a domain-specific model. */
export const normalizeJsonApiResource = (item, body = {}) => {
    if (!item) return null;
    const resource = {
        ...normalizeAttributes(item.attributes),
        id: idValue(item.id),
        pk: idValue(item.id)
    };
    const included = indexedIncluded(body);
    const relationships = item.relationships && typeof item.relationships === 'object' && !Array.isArray(item.relationships)
        ? item.relationships
        : {};
    Object.entries(relationships).forEach(([key, relationship]) => {
        const relationshipData = relationship?.data;
        if (relationshipData === undefined) return;
        const values = (Array.isArray(relationshipData) ? relationshipData : [relationshipData])
            .filter(Boolean)
            .map((reference) => normalizeIncluded(included.get(`${reference.type}:${reference.id}`) || reference));
        const value = Array.isArray(relationshipData) ? values : values[0] || null;
        const field = {
            'thesaurus-keywords': 'tkeywords'
        }[key] || kebabToSnake(key);
        resource[field] = value;
    });
    return resource;
};

export const normalizeJsonApiCollection = (body = {}) => (Array.isArray(body?.data)
    ? body.data.map((item) => normalizeJsonApiResource(item, body))
    : []);

const normalizeResource = (item, body = {}) => {
    if (!item) return null;
    const attrs = normalizeAttributes(item.attributes);
    const resource = {
        ...normalizeJsonApiResource(item, body),
        description: attrs.description ?? attrs.abstract,
        raw_abstract: attrs.raw_abstract ?? attrs.abstract,
        resource_kind: attrs.resource_type,
        resource_type: attrs.application_type || attrs.resource_type,
        sourcetype: attrs.source_type,
        perms: attrs.perms || attrs.permissions || [],
        download_urls: normalizeDownloadUrls(attrs.download_urls),
        href: attrs.download_url || attrs.link || item.links?.self
    };
    resource.tkeywords = resource.tkeywords || attrs.thesaurus_keywords || [];
    if (resource.group) {
        resource.group = { ...resource.group, name: resource.group.name || resource.group.title };
    }
    if (resource.bbox && resource.bbox.type && Array.isArray(resource.bbox.coordinates)) {
        const points = resource.bbox.coordinates.flat(Infinity);
        const x = points.filter((_value, index) => index % 2 === 0);
        const y = points.filter((_value, index) => index % 2 === 1);
        if (x.length && y.length) {
            resource.extent = {
                srid: resource.srid || 'EPSG:4326',
                coords: [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]
            };
            resource.bbox_polygon = resource.bbox;
            resource.ll_bbox_polygon = resource.bbox;
        }
    }
    return resource;
};

const normalizeCollection = (body = {}) => (body.data || []).map((item) => normalizeResource(item, body));
const pageResult = (body, key = 'resources') => ({
    total: body?.meta?.page?.total ?? 0,
    totalCount: body?.meta?.page?.total ?? 0,
    isNextPageAvailable: !!body?.links?.next,
    [key]: normalizeCollection(body)
});

/** Adapt a normalized v4 catalog page to MapStore's OGC catalog response shape. */
export const toMapStoreCatalogResponse = ({ resources = [], totalCount = resources.length, isNextPageAvailable } = {}, { page = 1, pageSize = 10 } = {}) => ({
    numberOfRecordsMatched: totalCount,
    numberOfRecordsReturned: resources.length,
    nextRecord: isNextPageAvailable ? (Number(page) * Number(pageSize)) + 1 : 0,
    records: resources
});

const detailUrl = (collection, id, suffix = '', baseUrl) => getEndpointUrl(collection, `${id}/${suffix}`, baseUrl);
const includeParams = (params = {}) => ({ ...params, include: params.include || DEFAULT_INCLUDES });

const configurationFor = (kind, id, baseUrl) => {
    const collection = kind === 'map' ? MAPS : kind === 'geoapp' ? GEOAPPS : kind === 'dataset' ? DATASETS : RESOURCES;
    return axios.get(detailUrl(collection, id, 'configuration', baseUrl))
        .then(({ data }) => data?.data?.attributes?.configuration || {});
};

const withConfiguration = (resource, kind, baseUrl) => {
    const resourceKind = kind === 'resource' ? resource?.resource_kind : kind;
    if (!resource || !['map', 'geoapp', 'dataset', 'document'].includes(resourceKind)) return Promise.resolve(resource);
    return configurationFor(resourceKind, resource.pk, baseUrl).then((configuration) => ({ ...resource, data: configuration }));
};

const getResourcesByPks = (collection, pk, kind) => {
    const identifiers = [...new Set(castArray(pk).filter((value) => value !== undefined && value !== null).map(String))];
    if (!identifiers.length) return Promise.resolve([]);
    const chunks = [];
    for (let index = 0; index < identifiers.length; index += 100) chunks.push(identifiers.slice(index, index + 100));
    return Promise.all(chunks.map((ids) => axios.get(getEndpointUrl(collection), {
        params: { 'filter[ids]': ids.join(','), 'page[size]': ids.length, include: DEFAULT_INCLUDES },
        ...paramsSerializer()
    }).then(({ data }) => normalizeCollection(data).map((resource) => withConfiguration(resource, kind)))))
        .then((responses) => Promise.all(responses.flat()))
        .then((resources) => {
            const indexed = new Map(resources.map((resource) => [String(resource.pk), resource]));
            return identifiers.map((id) => indexed.get(id)).filter(Boolean);
        });
};

const updateConfiguration = (collection, pk, configuration) => axios.put(detailUrl(collection, pk, 'configuration'), {
    data: { type: 'resource-configurations', id: String(pk), attributes: { configuration } }
}).then(({ data }) => data?.data?.attributes?.configuration ?? configuration);

const getResourceDetail = (collection, id, kind, params = {}, baseUrl) => axios.get(detailUrl(collection, id, '', baseUrl), {
    // Detail routes expose representation controls, never collection filters.
    params: includeParams(toV4Params(params, [])),
    ...paramsSerializer()
}).then(({ data }) => withConfiguration(normalizeResource(data?.data, data), kind, baseUrl));

const toMetadataPayload = (id, body = {}) => {
    const attrs = body.attributes || body;
    const allowed = {
        title: 'title', "abstract": 'abstract', attribution: 'attribution', doi: 'doi', date: 'date',
        name: 'title', description: 'abstract',
        date_type: 'date-type', dateType: 'date-type', temporal_extent_start: 'temporal-extent-start',
        temporal_extent_end: 'temporal-extent-end', edition: 'edition', purpose: 'purpose',
        maintenance_frequency: 'maintenance-frequency', constraints_other: 'constraints-other',
        language: 'language', supplemental_information: 'supplemental-information',
        data_quality_statement: 'data-quality-statement', metadata_only: 'metadata-only',
        metadata_uploaded_preserve: 'metadata-uploaded-preserve', is_published: 'is-published',
        is_approved: 'is-approved', featured: 'featured', advertised: 'advertised', extent: 'extent'
    };
    const attributes = Object.entries(allowed).reduce((result, [input, output]) => {
        if (attrs[input] !== undefined) result[output] = attrs[input];
        return result;
    }, {});
    const group = attrs.group;
    const relationships = group === undefined ? {} : {
        group: { data: group === null ? null : { type: 'groups', id: String(group.pk ?? group.id ?? group) } }
    };
    return { data: { type: 'resources', id: String(id), attributes, ...(Object.keys(relationships).length && { relationships }) } };
};

const patchResource = (collection, id, body) => {
    const payload = toMetadataPayload(id, body);
    if (!Object.keys(payload.data.attributes).length && !Object.keys(payload.data.relationships || {}).length) {
        const kind = collection === MAPS ? 'map' : collection === DOCUMENTS ? 'document' : collection === RESOURCES ? 'resource' : 'dataset';
        return getResourceDetail(collection, id, kind);
    }
    return axios.patch(detailUrl(collection, id), payload)
        .then(({ data }) => normalizeResource(data?.data, data));
};

const getExecution = (body = {}) => {
    const item = body.data;
    if (!item) return null;
    const attributes = normalizeJsonApiResource(item, body);
    return {
        ...attributes,
        exec_id: item.id,
        status_url: attributes.status_url,
        output_params: attributes.output_parameters || {},
        input_params: attributes.input_parameters || {},
        created: attributes.created,
        finished: attributes.finished,
        last_updated: attributes.last_updated,
        resource_id: attributes.resource_id,
        action: attributes.action,
        func_name: attributes.function_name
    };
};

const getExecutionUrl = (id, status = false) => getEndpointUrl(EXECUTION_REQUEST, `${id}${status ? '/status' : ''}`);

export const getEndpoints = getV4Endpoints;

export const getResources = ({ q, pageSize = 20, page = 1, sort, f, customFilters = [], config, baseUrl, ...params }) => {
    const query = getQueryParams({ ...params, f }, customFilters);
    const requestParams = toV4Params({
        ...query,
        ...(q && { search: q }),
        ...(sort && { sort: isArray(sort) ? sort : [sort] }),
        page,
        page_size: pageSize,
        include: query.include || DEFAULT_INCLUDES,
        'filter[metadata-only]': false
    }, V4_COLLECTION_FILTERS[RESOURCES]);
    return axios.get(getEndpointUrl(RESOURCES, '', baseUrl), { params: requestParams, ...config, ...paramsSerializer() })
        .then(({ data }) => pageResult(data));
};

export const getMaps = ({ q, pageSize = 20, page = 1, sort, baseUrl, ...params }) => axios.get(getEndpointUrl(MAPS, '', baseUrl), {
    params: toV4Params({ ...params, ...(q && { search: q }), ...(sort && { sort: isArray(sort) ? sort : [sort] }), page, page_size: pageSize, include: params.include || DEFAULT_INCLUDES }, V4_COLLECTION_FILTERS[MAPS]),
    ...paramsSerializer()
}).then(({ data }) => pageResult(data, 'resources'));

export const getDocuments = ({ q, pageSize = 10, page = 1, sort, f, customFilters = [], config, baseUrl, ...params }) => {
    const query = getQueryParams({ ...params, f }, customFilters);
    return axios.get(getEndpointUrl(DOCUMENTS, '', baseUrl), {
        params: toV4Params({ ...query, ...(q && { search: q }), ...(sort && { sort: isArray(sort) ? sort : [sort] }), page, page_size: pageSize, include: query.include || DEFAULT_INCLUDES }, V4_COLLECTION_FILTERS[DOCUMENTS]),
        ...config,
        ...paramsSerializer()
    }).then(({ data }) => pageResult(data, 'resources'));
};

export const getDocumentsByDocType = (docType = 'image', { q, pageSize = 20, page = 1, sort, ...params } = {}) => axios.get(getEndpointUrl(DOCUMENTS), {
    params: toV4Params({ ...params, ...(q && { search: q }), ...(sort && { sort: isArray(sort) ? sort : [sort] }), 'filter[subtype]': docType, page, page_size: pageSize, include: params.include || DEFAULT_INCLUDES }, V4_COLLECTION_FILTERS[DOCUMENTS]),
    ...paramsSerializer()
}).then(({ data }) => pageResult(data, 'resources'));

export const getResourceByPk = (pk, baseUrl) => getResourceDetail(RESOURCES, pk, 'resource', {}, baseUrl);
export const getDatasetByPk = (pk, baseUrl) => getResourceDetail(DATASETS, pk, 'dataset', {}, baseUrl);
export const getDocumentByPk = (pk, baseUrl) => getResourceDetail(DOCUMENTS, pk, 'document', {}, baseUrl);
export const getMapByPk = (pk, baseUrl) => getResourceDetail(MAPS, pk, 'map', {}, baseUrl);
export const getGeoAppByPk = (pk, params, baseUrl) => getResourceDetail(GEOAPPS, pk, 'geoapp', params, baseUrl);

export const getResourceByUuid = (uuid) => axios.get(getEndpointUrl(RESOURCES), {
    params: { 'filter[uuid]': uuid, 'page[size]': 1, include: DEFAULT_INCLUDES },
    ...paramsSerializer()
}).then(({ data }) => withConfiguration(normalizeResource(data?.data?.[0], data), 'resource'));

export const getLinkedResourcesByPk = (pk) => Promise.all(['outgoing', 'incoming'].map((direction) =>
    axios.get(detailUrl(RESOURCES, pk, 'linked-resources'), {
        params: { 'page[number]': 1, 'page[size]': 100, 'filter[direction]': direction },
        ...paramsSerializer()
    })
)).then(([outgoing, incoming]) => ({
    linked_to: (outgoing.data?.data || []).map((item) => normalizeResource(item, outgoing.data)),
    linked_by: (incoming.data?.data || []).map((item) => normalizeResource(item, incoming.data))
}));

export const getMapWithLinkedResourcesByPk = (pk, baseUrl) => Promise.all([
    getMapByPk(pk, baseUrl),
    getLinkedResourcesByPk(pk)
]).then(([resource, linkedResources]) => ({ ...resource, linked_resources: linkedResources }));

export const setLinkedResourcesByPk = (sourcePk, targetPks) => axios.post(detailUrl(RESOURCES, sourcePk, 'linked-resources'), {
    data: castArray(targetPks).map(String)
});

export const removeLinkedResourcesByPk = (sourcePk, targetPks) => axios.delete(detailUrl(RESOURCES, sourcePk, 'linked-resources'), {
    data: { data: castArray(targetPks).map(String) }
});

export const getDatasetTimeSettingsByPk = (pk) => axios.get(detailUrl(DATASETS, pk, 'timeseries'))
    .then(({ data }) => normalizeAttributes(data?.data?.attributes || {}))
    .catch(() => undefined);

export const updateDatasetTimeSeries = (pk, body = {}) => {
    const attrs = body.attributes || body;
    const attributes = Object.entries(attrs).reduce((result, [key, value]) => ({ ...result, [kebabToSnake(key).replace(/_/g, '-')]: value }), {});
    return axios.put(detailUrl(DATASETS, pk, 'timeseries'), {
        data: { type: 'dataset-timeseries', id: String(pk), attributes }
    }).then(({ data }) => normalizeAttributes(data?.data?.attributes || {}));
};

export const getDocumentsByPk = (pk) => {
    return getResourcesByPks(DOCUMENTS, pk, 'document');
};

export const getDatasetsByPk = (pk) => getResourcesByPks(DATASETS, pk, 'dataset');

export const getMapsByPk = (pk) => getResourcesByPks(MAPS, pk, 'map');

export const getDatasetByName = (name) => axios.get(getEndpointUrl(DATASETS), {
    params: { 'filter[alternate]': name, 'page[size]': 1, include: DEFAULT_INCLUDES },
    ...paramsSerializer()
}).then(({ data }) => normalizeResource(data?.data?.[0], data));

export const getDatasetsByName = (names) => {
    const identifiers = [...new Set(castArray(names)
        .filter((name) => name !== undefined && name !== null && String(name).length)
        .map(String))];
    if (!identifiers.length) return Promise.resolve([]);
    const chunks = [];
    for (let index = 0; index < identifiers.length; index += 100) chunks.push(identifiers.slice(index, index + 100));
    return Promise.all(chunks.map((chunk) => axios.get(getEndpointUrl(DATASETS), {
        params: { 'filter[alternates]': chunk.join(','), 'page[size]': chunk.length, include: DEFAULT_INCLUDES },
        ...paramsSerializer()
    }).then(({ data }) => normalizeCollection(data))))
        .then((results) => results.flat());
};

export const getGeoApps = ({ q, pageSize = 20, page = 1, sort, ...params } = {}) => {
    const query = { ...params };
    // The legacy MapStore catalog requested configuration as include[]=data.
    // API v4 serves configuration from the resource configuration endpoint.
    delete query['include[]'];
    return axios.get(getEndpointUrl(GEOAPPS), {
        params: toV4Params({ ...query, ...(q && { search: q }), ...(sort && { sort: isArray(sort) ? sort : [sort] }), page, page_size: pageSize, include: DEFAULT_INCLUDES }, V4_COLLECTION_FILTERS[GEOAPPS]),
        ...paramsSerializer()
    }).then(({ data }) => {
        const resources = normalizeCollection(data);
        return Promise.all(resources.map((resource) => withConfiguration(resource, 'geoapp')))
            .then((configured) => ({ ...pageResult(data), resources: configured }));
    });
};

export const getUsers = ({ q, page = 1, pageSize = 20, config, ...params } = {}) => axios.get(getEndpointUrl(USERS), {
    ...config,
    params: toV4Params({ ...params, ...(q && { search: q }), page, page_size: pageSize }, V4_COLLECTION_FILTERS[USERS]),
    ...paramsSerializer()
}).then(({ data }) => ({
    total: data?.meta?.page?.total || 0,
    isNextPageAvailable: !!data?.links?.next,
    users: normalizeJsonApiCollection(data).map((user) => {
        return { ...user, avatar: user.avatar_url || user.avatar, is_superuser: user.is_superuser };
    })
}));

export const getGroups = ({ q, page = 1, pageSize = 20, config, ...params } = {}) => axios.get(getEndpointUrl(GROUPS), {
    ...config,
    params: toV4Params({ ...params, ...(q && { search: q }), page, page_size: pageSize }, V4_COLLECTION_FILTERS[GROUPS]),
    ...paramsSerializer()
}).then(({ data }) => {
    const groups = normalizeJsonApiCollection(data).map((profile) => {
        profile.name = profile.title;
        profile.logo = profile.logo_url;
        return { ...profile, group: { ...profile, name: profile.title } };
    });
    return { total: data?.meta?.page?.total || 0, isNextPageAvailable: !!data?.links?.next, groups, group_profiles: groups };
});

export const getUserByPk = (pk, apikey) => axios.get(getEndpointUrl(USERS, String(pk)), {
    params: { ...(apikey && { apikey }) }
}).then(({ data }) => normalizeJsonApiResource(data?.data, data));

export const getUserInfo = (apikey, accessToken) => axios.get(getEndpointUrl(USER_INFO), {
    headers: { ...(accessToken && { Authorization: `Bearer ${accessToken}` }) },
    params: { ...(apikey && { apikey }) }
}).then(({ data }) => data);

export const getAccountInfo = () => {
    const apikey = getApiToken();
    return loadOidcClientConfig(getEndpointUrl(OIDC_CONFIG)).catch(() => null)
        .then(async(oidcConfig) => {
            if (!oidcConfig) return null;
            if (oidcConfig.enabled) {
                return getOidcAccountInfo(oidcConfig, getOidcAccessToken,
                    (accessToken) => getUserInfo(null, accessToken));
            }
            const info = await getUserInfo(apikey).catch(() => null);
            if (!info) return null;
            const username = info.preferred_username;
            return {
                ...info,
                pk: idValue(info.sub),
                username,
                hrefProfile: username ? `/people/profile/${username}/` : undefined
            };
        })
        .catch(() => null);
};

export const getConfiguration = (configUrl = getGeoNodeLocalConfig('geoNodeSettings.staticPath', '/static/') + 'mapstore/configs/localConfig.json') => axios.get(configUrl)
    .then(({ data }) => {
        const geoNodePageConfig = getGeoNodeConfig();
        const geoNodePageLocalConfig = geoNodePageConfig.localConfig || {};
        const pluginsConfigPatchRules = geoNodePageConfig.pluginsConfigPatchRules || [];
        const mergedLocalConfig = mergeWith(data, geoNodePageLocalConfig, (objValue, srcValue) => {
            if (isArray(objValue)) return [...objValue, ...srcValue];
            return undefined; // eslint-disable-line consistent-return
        });
        const plugins = pluginsConfigPatchRules.length > 0
            ? mergeConfigsPatch(mergedLocalConfig.plugins, pluginsConfigPatchRules)
            : mergedLocalConfig.plugins;
        const localConfig = { ...mergedLocalConfig, plugins };
        if (geoNodePageConfig.overrideLocalConfig) {
            return geoNodePageConfig.overrideLocalConfig(localConfig, { mergeWith, merge, isArray, isString, isObject, castArray, get });
        }
        return localConfig;
    });

export const getResourceTypes = () => {
    if (availableResourceTypes) return Promise.resolve(availableResourceTypes);
    return axios.get(getEndpointUrl(RESOURCE_TYPES)).then(({ data }) => {
        const types = (data?.data || []).map((item) => ({
            ...normalizeJsonApiResource(item, data),
            name: item.id,
            kind: item.attributes?.kind,
            count: item.attributes?.count || 0,
            allowed_perms: item.attributes?.['allowed-perms'] || { perms: {}, compact: {} }
        }));
        setAvailableResourceTypes(types);
        return [...types];
    });
};

export const getResourcesTotalCount = () => getResourceTypes().then((resourceTypes) => {
    const keysMap = {
        [ResourceTypes.DOCUMENT]: 'documentsTotalCount',
        [ResourceTypes.DATASET]: 'datasetsTotalCount',
        [ResourceTypes.MAP]: 'mapsTotalCount',
        [ResourceTypes.GEOSTORY]: 'geostoriesTotalCount',
        [ResourceTypes.DASHBOARD]: 'dashboardsTotalCount'
    };
    return resourceTypes.reduce((result, { name, count }) => ({ ...result, [keysMap[name]]: count || 0 }), {});
});

export const getFeaturedResources = (page = 1, pageSize = 4) => axios.get(getEndpointUrl(RESOURCES), {
    params: { 'page[number]': page, 'page[size]': pageSize, 'filter[featured]': true, include: DEFAULT_INCLUDES },
    ...paramsSerializer()
}).then(({ data }) => ({ ...data, resources: normalizeCollection(data) }));

export const getCompactPermissionsByPk = (pk) => axios.get(detailUrl(RESOURCES, pk, 'permissions')).then(({ data }) => {
    const attrs = data?.data?.attributes || {};
    return {
        users: (attrs.users || []).map(({ id, level }) => ({ id: idValue(id), permissions: level })),
        organizations: (attrs.groups || []).map(({ id, level }) => ({ id: idValue(id), permissions: level })),
        groups: Object.entries(attrs.audiences || {}).map(([name, permissions]) => ({ id: name, name, permissions }))
    };
});

export const updateCompactPermissionsByPk = (pk, body = {}) => {
    const audiences = (body.groups || []).reduce((result, item) => ({
        ...result,
        [item.id ?? item.name]: item.permissions
    }), {});
    return axios.put(detailUrl(RESOURCES, pk, 'permissions'), {
        data: {
            type: 'resource-permissions',
            id: String(pk),
            attributes: {
                users: (body.users || []).map(({ id, permissions }) => ({ id: String(id), level: permissions })),
                groups: (body.organizations || []).map(({ id, permissions }) => ({ id: String(id), level: permissions })),
                audiences
            }
        }
    }).then(({ data }) => data);
};

export const setFavoriteResource = (pk, favorite) => (favorite
    ? axios.post(detailUrl(RESOURCES, pk, 'favorite'))
    : axios.delete(detailUrl(RESOURCES, pk, 'favorite'))).then(({ data }) => data);

export const setMapThumbnail = (pk, body = {}) => {
    const values = body.bbox || [];
    const x = values.slice(0, 2).sort((a, b) => a - b);
    const y = values.slice(2, 4).sort((a, b) => a - b);
    const bbox = x.length === 2 && y.length === 2 ? [x[0], y[0], x[1], y[1]] : values;
    return axios.post(detailUrl(RESOURCES, pk, 'thumbnail/from-extent'), {
        bbox,
        crs: body.crs || body.srid,
        ...(body.zoom !== undefined && { zoom: body.zoom })
    }).then(({ data }) => normalizeResource(data?.data, data));
};

export const setResourceThumbnail = (pk, body) => axios.put(detailUrl(RESOURCES, pk, 'thumbnail'), body, {
    ...(body instanceof FormData && { headers: { 'Content-Type': 'multipart/form-data' } }),
    ...paramsSerializer()
}).then(({ data }) => normalizeResource(data?.data, data));

export const deleteResourceThumbnail = (pk) => axios.delete(detailUrl(RESOURCES, pk, 'thumbnail'))
    .then(({ data }) => data);

export const deleteResource = (resource) => axios.delete(detailUrl(RESOURCES, resource.pk));

export const copyResource = (resource) => axios.post(detailUrl(RESOURCES, resource.pk, 'copy'), { title: resource.title })
    .then(({ data }) => ({ execution_id: data?.data?.id, data: data?.data }));

export const downloadResource = (resource) => {
    const { url, ajaxSafe } = getDownloadUrlInfo(resource);
    if (!ajaxSafe) {
        window.open(url, '_blank');
        return Promise.reject(new Error('Not ajax safe'));
    }
    return axios.get(url, { responseType: 'blob', headers: { 'Content-Type': 'application/json' } })
        .then(({ data, headers }) => ({ output: data, headers }));
};

export const deleteExecutionRequest = (executionId) => axios.delete(getExecutionUrl(executionId));

export const getExecutionRequestById = (executionId) => axios.get(getExecutionUrl(executionId, true))
    .then(({ data }) => {
        const execution = getExecution(data);
        return { request: execution };
    });

export const getExecutionRequests = async({ action, resource, pageSize = 100, ...params } = {}) => {
    const requests = [];
    let page = 1;
    let total = 0;
    let pages = 1;
    do {
        const query = toV4Params({ ...params, ...(action && { 'filter[action]': action }), ...(resource && { 'filter[resource]': resource }), page, page_size: pageSize, sort: '-created' }, V4_COLLECTION_FILTERS[EXECUTION_REQUEST]);
        const { data } = await axios.get(getEndpointUrl(EXECUTION_REQUEST), { params: query, ...paramsSerializer() });
        requests.push(...(data?.data || []).map((item) => getExecution({ data: item })));
        total = data?.meta?.page?.total || 0;
        pages = data?.meta?.page?.pages || 1;
        page += 1;
    } while (page <= pages);
    return { total, requests, isNextPageAvailable: false };
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitForCreatedResource = async(executionId) => {
    for (let attempt = 0; attempt < 120; attempt += 1) {
        const { request } = await getExecutionRequestById(executionId);
        if (request?.status === 'finished' || request?.status === 'completed') {
            const output = request.output_params || {};
            const resourceId = output.resource_id || output.resourceId
                || output.output?.resource_id || output.output?.resourceId || output.output?.pk || output.output?.uuid
                || output.resources?.[0]?.pk || output.resources?.[0]?.id;
            if (resourceId) return resourceId;
            const detailUrlValue = output.resources?.[0]?.detail_url || output.resources?.[0]?.['detail-url'];
            const match = detailUrlValue && detailUrlValue.match(/\/(\d+)\/?(?:\?.*)?$/);
            if (match) return match[1];
            throw new Error('Map creation finished without a resource ID in its execution output.');
        }
        if (request?.status === 'failed') throw new Error(request.log || 'Map creation failed.');
        await wait(500);
    }
    throw new Error('Timed out waiting for map creation.');
};

export const createGeoApp = (body = {}) => {
    const type = body.resource_type || body['resource-type'];
    return axios.post(getEndpointUrl(GEOAPPS), {
        data: {
            type: 'resources',
            attributes: {
                'resource-type': type,
                title: body.title,
                "abstract": body.abstract || '',
                name: body.name || `${body.title} ${Date.now()}`,
                configuration: body.data || body.configuration || {}
            }
        }
    }).then(({ data }) => withConfiguration(normalizeResource(data?.data, data), 'geoapp'));
};

export const updateGeoApp = async(pk, body = {}) => {
    const configuration = body.data !== undefined || body.configuration !== undefined
        ? await updateConfiguration(GEOAPPS, pk, body.data || body.configuration || {})
        : undefined;
    const resource = await patchResource(GEOAPPS, pk, body);
    return configuration !== undefined ? { ...resource, data: configuration } : withConfiguration(resource, 'geoapp');
};

export const createMap = async(body = {}) => {
    const { data } = await axios.post(getEndpointUrl(MAPS), {
        data: { type: 'resources', attributes: { 'resource-type': 'map', title: body.title, "abstract": body.abstract || '' } }
    });
    const resourceId = await waitForCreatedResource(data?.data?.id);
    if (body.data) {
        await axios.put(detailUrl(MAPS, resourceId, 'configuration'), {
            data: { type: 'resource-configurations', id: String(resourceId), attributes: { configuration: body.data } }
        });
    }
    return getMapByPk(resourceId);
};

export const updateMap = async(id, body = {}) => {
    const configuration = body.data !== undefined ? await updateConfiguration(MAPS, id, body.data) : undefined;
    const resource = await patchResource(MAPS, id, body);
    return configuration !== undefined ? { ...resource, data: configuration } : withConfiguration(resource, 'map');
};

const updateConfigurationAndMetadata = async(collection, pk, body = {}, kind) => {
    const configuration = body.data !== undefined || body.configuration !== undefined
        ? await updateConfiguration(collection, pk, body.data || body.configuration || {})
        : undefined;
    const resource = await patchResource(collection, pk, body);
    return configuration !== undefined ? { ...resource, data: configuration } : withConfiguration(resource, kind);
};

export const updateDataset = (pk, body = {}) => updateConfigurationAndMetadata(DATASETS, pk, body, 'dataset');
export const updateResource = (pk, body = {}) => updateConfigurationAndMetadata(RESOURCES, pk, body, 'resource');
export const updateDocument = (pk, body = {}) => updateConfigurationAndMetadata(RESOURCES, pk, body, 'document');

export const getResourceByTypeAndByPk = (type, pk, subtype) => {
    if (type === ResourceTypes.DOCUMENT || type === 'document') return getDocumentByPk(pk);
    if (type === ResourceTypes.DATASET || type === 'dataset') return isDefaultDatasetSubtype(subtype) ? getDatasetByPk(pk) : getResourceByPk(pk);
    if (type === ResourceTypes.MAP || type === 'map') return getMapByPk(pk);
    if ([ResourceTypes.GEOSTORY, ResourceTypes.DASHBOARD, ResourceTypes.VIEWER, 'geoapp'].includes(type)) return getGeoAppByPk(pk);
    return getResourceByPk(pk);
};

export const uploadAsset = (pk, file) => {
    const formData = new FormData();
    formData.append('files', file);
    formData.append('title', file.name);
    return axios.post(detailUrl(RESOURCES, pk, 'assets'), formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        ...paramsSerializer()
    }).then(({ data }) => {
        const item = data?.data;
        if (!item) return null;
        const asset = normalizeJsonApiResource(item, data);
        return Promise.resolve({ ...asset, linkUrl: asset.link });
    });
};

export const deleteAsset = (pk, assetId) => axios.delete(detailUrl(RESOURCES, `${pk}/assets/${assetId}`));

export const getAssetsByPk = (pk) => axios.get(detailUrl(RESOURCES, pk, 'assets'))
    .then(({ data }) => normalizeJsonApiCollection(data).map((asset) => {
        return { ...asset, linkUrl: asset.link };
    }));

export const createDataset = (body) => axios.post(getEndpointUrl(UPLOADS, 'upload'), body)
    .then(({ data }) => ({ execution_id: data?.data?.id, data: data?.data }));

export const getMetadataDownloadLinkByPk = (pk) => getEndpointUrl(RESOURCES, `${pk}/iso-metadata`);

export const updateResourceExtent = (pk, body = {}) => axios.put(detailUrl(DATASETS, pk, 'recalc-bbox'), body)
    .then(({ data }) => data);

export default {
    getEndpoints, getResources, getResourceByPk, getLinkedResourcesByPk, setLinkedResourcesByPk,
    removeLinkedResourcesByPk, getResourceByUuid, createGeoApp, getGeoAppByPk, updateDataset,
    updateGeoApp, getMaps, getDocumentsByDocType, getUserByPk, uploadAsset, deleteAsset, getAssetsByPk,
    getUsers, getAccountInfo, getConfiguration, getResourceTypes, getResourcesTotalCount, getDatasetByPk,
    getDocumentByPk, getDocumentsByPk, createMap, updateMap, getMapByPk, getMapsByPk,
    getCompactPermissionsByPk, updateCompactPermissionsByPk, deleteResource, copyResource, downloadResource,
    deleteExecutionRequest, getResourceByTypeAndByPk, createDataset, getMetadataDownloadLinkByPk,
    updateResource, updateResourceExtent
};
