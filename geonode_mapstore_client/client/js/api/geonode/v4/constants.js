/*
 * Copyright 2026, GeoSolutions Sas.
 * All rights reserved.
 *
 * This source code is licensed under the BSD-style license found in the
 * LICENSE file in the root directory of this source tree.
 */

import axios from '@mapstore/framework/libs/ajax';
import {
    parseDevHostname,
    getApiToken,
    getGeoNodeLocalConfig
} from '@js/utils/APIUtils';
import mergeWith from 'lodash/mergeWith';
import isArray from 'lodash/isArray';
import isString from 'lodash/isString';
import castArray from 'lodash/castArray';
import omit from 'lodash/omit';

const configuredRoot = (baseUrl) => {
    if (!baseUrl) {
        return getGeoNodeLocalConfig('geoNodeApi.endpointV4', '/api/v4/').replace(/\/?$/, '/');
    }
    const value = String(baseUrl).replace(/\/+$/, '');
    if (/\/api\/v4(?:\/.*)?$/i.test(value)) {
        return `${value.replace(/\/api\/v4(?:\/.*)?$/i, '/api/v4')}/`;
    }
    if (/\/api\/v[12](?:\/.*)?$/i.test(value)) {
        return `${value.replace(/\/api\/v[12](?:\/.*)?$/i, '/api/v4')}/`;
    }
    if (/\/api$/i.test(value)) {
        return `${value}/v4/`;
    }
    return `${value}/api/v4/`;
};

let endpoints = {
    resources: '/api/v4/resources/',
    documents: '/api/v4/documents/',
    datasets: '/api/v4/datasets/',
    maps: '/api/v4/maps/',
    geoapps: '/api/v4/geoapps/',
    users: '/api/v4/users/',
    resource_types: '/api/v4/resource-types/',
    categories: '/api/v4/categories/',
    owners: '/api/v4/users/?filter[owners-only]=true',
    keywords: '/api/v4/keywords/',
    regions: '/api/v4/regions/',
    groups: '/api/v4/groups/',
    executionrequest: '/api/v4/executions/',
    facets: '/api/v4/facets/',
    uploads: '/api/v4/uploads/',
    metadata: '/api/v4/metadata/',
    assets: '/api/v4/assets/',
    rules: '/api/v4/reqrules/',
    oidc_config: '/api/v4/oidc/config/',
    userinfo: '/api/v4/userinfo/'
};

export const RESOURCES = 'resources';
export const DOCUMENTS = 'documents';
export const DATASETS = 'datasets';
export const MAPS = 'maps';
export const GEOAPPS = 'geoapps';
export const USERS = 'users';
export const RESOURCE_TYPES = 'resource_types';
export const GROUPS = 'groups';
export const EXECUTION_REQUEST = 'executionrequest';
export const FACETS = 'facets';
export const UPLOADS = 'uploads';
export const METADATA = 'metadata';
export const ASSETS = 'assets';
export const RULES = 'rules';
export const OIDC_CONFIG = 'oidc_config';
export const USER_INFO = 'userinfo';
export const LOGIN_URL = '/account/login/';

export const setEndpoints = (data = {}) => {
    endpoints = { ...endpoints, ...data };
};

export const getEndpointUrl = (id, parts = '', baseUrl) => {
    const value = endpoints[id];
    if (!value) {
        throw new Error(`Unknown GeoNode v4 endpoint: ${id}`);
    }
    const [path, query] = value.split('?');
    const apiRoot = configuredRoot(baseUrl).replace(/\/$/, '');
    const route = path.startsWith('/api/v4/') ? path.slice('/api/v4'.length) : path;
    const base = `${apiRoot}${route}`;
    const joined = parts
        ? `${base.replace(/\/$/, '')}/${String(parts).replace(/^\/+|\/+$/g, '')}/`
        : base;
    return parseDevHostname(`${joined}${query ? `?${query}` : ''}`);
};

/** Discover the API v4 root once; collection URLs are fixed, versioned routes. */
export const getEndpoints = () => {
    const root = configuredRoot();
    const apikey = getApiToken();
    return axios.get(parseDevHostname(root), { params: { ...(apikey && { apikey }) } })
        .then(({ data }) => ({ ...endpoints, ...data }));
};

function mergeCustomQuery(params, customQuery) {
    if (!customQuery) {
        return params;
    }
    return mergeWith({ ...params }, { ...customQuery }, (objValue, srcValue) => {
        if (isArray(objValue) && isArray(srcValue)) return [...objValue, ...srcValue];
        if (isString(objValue) && isArray(srcValue)) return [objValue, ...srcValue];
        if (isArray(objValue) && isString(srcValue)) return [...objValue, srcValue];
        if (isString(objValue) && isString(srcValue)) return [objValue, srcValue];
        return undefined; // eslint-disable-line consistent-return
    });
}

export const getQueryParams = (params = {}, customFilters = []) => {
    const customQuery = customFilters
        .filter(({ id }) => castArray(params?.f ?? []).indexOf(id) !== -1)
        .reduce((acc, filter) => mergeCustomQuery(acc, filter.query || {}), {}) || {};
    return mergeCustomQuery(omit(params, 'f'), customQuery);
};

const RESOURCE_FILTERS = Object.freeze([
    'id', 'ids', 'exclude-ids', 'owner-ids', 'categories', 'keywords', 'regions', 'uuid',
    'alternate', 'alternates', 'title', 'owner', 'category', 'group', 'resource-type', 'resource-types',
    'application-type', 'application-types', 'subtype', 'subtypes', 'keyword', 'keyword-all', 'thesaurus-keyword',
    'region', 'published', 'approved', 'featured', 'advertised', 'favorite', 'search', 'bbox',
    'metadata-only'
]);

const withoutResourceFilters = (...excluded) => Object.freeze(
    RESOURCE_FILTERS.filter((name) => !excluded.includes(name))
);
const DATASET_RESOURCE_FILTERS = withoutResourceFilters(
    'resource-type', 'resource-types', 'application-type', 'application-types'
);
const MAP_RESOURCE_FILTERS = withoutResourceFilters(
    'alternate', 'alternates', 'resource-type', 'resource-types', 'application-type', 'application-types', 'subtype', 'subtypes'
);
const DOCUMENT_RESOURCE_FILTERS = withoutResourceFilters(
    'alternate', 'alternates', 'resource-type', 'resource-types', 'application-type', 'application-types'
);
const GEOAPP_RESOURCE_FILTERS = withoutResourceFilters(
    'alternate', 'alternates', 'resource-type', 'resource-types', 'subtype', 'subtypes'
);

/** Filters accepted by the corresponding API v4 collection endpoint. */
export const V4_COLLECTION_FILTERS = Object.freeze({
    resources: RESOURCE_FILTERS,
    datasets: DATASET_RESOURCE_FILTERS,
    maps: MAP_RESOURCE_FILTERS,
    documents: DOCUMENT_RESOURCE_FILTERS,
    geoapps: GEOAPP_RESOURCE_FILTERS,
    users: Object.freeze([
        'ids', 'exclude-ids', 'owners-only', 'is-superuser', 'resource-type', 'resource-title', 'group', 'username', 'search'
    ]),
    groups: Object.freeze([
        'ids', 'exclude-ids', 'auth-group-ids', 'title', 'slug', 'access', 'category', 'category-ids', 'category-slugs', 'search'
    ]),
    executionrequest: Object.freeze(['action', 'resource'])
});

/** Translate legacy and MapStore query spellings to the API v4 query grammar. */
export const toV4Params = (input = {}, allowedFilters) => {
    const result = {};
    const filterMap = {
        'filter{pk}': 'filter[id]',
        'filter{pk.in}': 'filter[ids]',
        'filter{-pk}': 'filter[exclude-ids]',
        'filter{-pk.in}': 'filter[exclude-ids]',
        'filter{-group.pk.in}': 'filter[exclude-ids]',
        'filter{owner.pk.in}': 'filter[owner-ids]',
        'filter{category.identifier.in}': 'filter[categories]',
        'filter{keywords.slug.in}': 'filter[keywords]',
        'filter{regions.code.in}': 'filter[regions]',
        'filter{resource_type}': 'filter[application-type]',
        'filter{resource_type.in}': 'filter[application-types]',
        'filter{is_published}': 'filter[published]',
        'filter{is_approved}': 'filter[approved]',
        'filter{subtype.in}': 'filter[subtypes]',
        'filter{alternate.in}': 'filter[alternates]',
        'filter{geonode_resource}': 'filter[resource]',
        'filter{is_superuser}': 'filter[is-superuser]',
        'filter{metadata_only}': 'filter[metadata-only]',
        'filter{action}': 'filter[action]',
        'filter{action.in}': 'filter[action]'
    };
    Object.entries(input).forEach(([key, value]) => {
        if (value === undefined || value === null) return;
        let target = filterMap[key];
        if (!target && /^filter\{[^{}]+\}$/.test(key)) {
            const name = key.slice(7, -1).replaceAll('_', '-');
            target = `filter[${name}]`;
        }
        if (key === 'page') target = 'page[number]';
        if (key === 'page_size' || key === 'pageSize') target = 'page[size]';
        if (key === 'sort[]' || key === 'sort') target = 'sort';
        if (key === 'search') target = 'filter[search]';
        if (key === 'search_fields' || key === 'search_index') return;
        if (key === 'api_preset') target = 'preset';
        if (key === 'include' || key === 'fields') target = key;
        if (key.startsWith('filter[') && key.endsWith(']')) target = key;
        if (!target) target = key.replaceAll('_', '-');
        const normalized = Array.isArray(value)
            ? (target === 'sort' || target === 'include' || target.startsWith('filter[') ? value.join(',') : value)
            : value;
        result[target] = normalized;
    });
    if (allowedFilters) {
        const allowed = new Set(allowedFilters);
        Object.keys(result).forEach((key) => {
            if (!key.startsWith('filter')) return;
            const match = /^filter\[([^\[\]]+)\]$/.exec(key);
            if (!match || !allowed.has(match[1])) {
                throw new TypeError(`Unsupported API v4 filter "${key}" for this endpoint.`);
            }
        });
    }
    return result;
};
