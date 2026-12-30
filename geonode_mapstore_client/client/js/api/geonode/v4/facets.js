/*
 * Copyright 2026, GeoSolutions Sas.
 * All rights reserved.
 *
 * This source code is licensed under the BSD-style license found in the
 * LICENSE file in the root directory of this source tree.
 */

import axios from '@mapstore/framework/libs/ajax';
import castArray from 'lodash/castArray';
import isEmpty from 'lodash/isEmpty';
import { addFilters, getFilterByField } from '@mapstore/framework/utils/ResourcesFiltersUtils';
import { paramsSerializer } from '@js/utils/APIUtils';
import { getCustomMenuFilters } from '@js/selectors/config';
import { FACETS, getEndpointUrl, getQueryParams, toV4Params } from './constants';

const facetCache = new Map();

const asBoolean = (value) => value === true || value === 'true' || value === 1 || value === '1';
const facetRoot = (facet = {}) => ({
    ...facet.attributes,
    ...(facet.meta?.config ? { config: facet.meta.config } : {}),
    name: facet.attributes?.name || facet.id,
    filter: facet.attributes?.filter || facet.attributes?.filter_key || facet.attributes?.filterKey,
    is_localized: asBoolean(facet.attributes?.['is-localized'] ?? facet.attributes?.is_localized),
    config: facet.meta?.config || facet.attributes?.config || {}
});

const parseTopicsItems = (items = [], { facet, style }) => items.map((item) => {
    const value = String(item.key);
    const localized = asBoolean(item['is-localized'] ?? item.is_localized);
    return {
        type: 'filter',
        ...(localized ? { labelId: item.label } : { label: item.label }),
        count: item.count ?? 0,
        filterKey: facet.filter,
        filterValue: value,
        value,
        style,
        facetName: facet.name,
        icon: (item['fa-class'] || item.fa_class || item.icon || '').replace(/^fa-/, ''),
        image: item.image
    };
});

const getFacetParams = (params = {}, customFilters = []) => {
    const { q, start, limit, page, pageSize, ...rest } = getQueryParams(params, customFilters);
    const currentPage = page ?? (Number.isFinite(Number(start)) && Number(limit) > 0
        ? Math.floor(Number(start) / Number(limit)) + 1
        : 1);
    const size = pageSize ?? limit ?? 25;
    return {
        ...toV4Params(rest),
        'page[number]': currentPage,
        'page[size]': size,
        ...(q && { 'topic-contains': q })
    };
};

const getFacetTopics = (facet, params, { customFilters, baseUrl, config }) => {
    const facetParams = getFacetParams(params, customFilters);
    const keys = castArray(params?.[facet.filter] ?? []).filter((value) => value !== undefined && value !== null && value !== '');
    const requestParams = { ...facetParams, ...(keys.length && { key: keys }) };
    return axios.get(getEndpointUrl(FACETS, facet.name, baseUrl), {
        ...config,
        params: requestParams,
        ...paramsSerializer()
    }).then(({ data }) => {
        const result = data?.data || {};
        const topics = result.meta?.topics || {};
        const style = facet.config?.style || facet.style;
        const items = parseTopicsItems(topics.items, { facet, style });
        const present = new Set(items.map((item) => String(item.value)));
        const filterField = { key: facet.filter, style, name: facet.name };
        const selected = keys.filter((key) => !present.has(String(key))).map((key) => {
            const stored = getFilterByField(filterField, key);
            return stored
                ? { ...stored, count: 0 }
                : {
                    type: 'filter',
                    filterKey: facet.filter,
                    filterValue: String(key),
                    value: String(key),
                    count: 0,
                    style,
                    facetName: facet.name
                };
        });
        const allItems = [...items, ...selected];
        addFilters(filterField, allItems);
        return {
            isNextPageAvailable: !!result.links?.next,
            items: allItems
        };
    });
};

const findFacetField = (facet, fields = []) => fields.reduce((found, field) => {
    if (found) return found;
    if (field?.facet && field.id === facet.name) return field;
    return field?.items ? findFacetField(facet, field.items) : undefined;
}, undefined);

const applyFacetToFields = (fields = [], facets = [], options = {}) => fields.map((field) => {
    if (field.facet) {
        return facets
            .filter((facet) => facet.type === field.facet)
            .filter((facet) => field.include
                ? field.include.includes(facet.name)
                : field.exclude
                    ? !field.exclude.includes(facet.name)
                    : true)
            .map((facet) => {
                const config = facet.config || {};
                return {
                    id: facet.name,
                    name: facet.name,
                    type: config.type || field.type,
                    style: config.style || field.style,
                    order: config.order ?? field.order,
                    facet: field.facet,
                    ...(facet.is_localized ? { labelId: facet.label } : { label: facet.label }),
                    key: facet.filter,
                    loadItems: ({ params = {}, config: requestConfig } = {}) => getFacetTopics(facet, params, {
                        ...options,
                        config: requestConfig
                    })
                };
            });
    }
    if (field.items) return { ...field, items: applyFacetToFields(field.items, facets, options) };
    return field;
}).flat().filter(Boolean).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

const updateSelectedFacets = (fields, facets = [], query = {}) => {
    const selected = facets.filter((facet) => !isEmpty(query?.[facet.filter]));
    return Promise.all(selected.map((facet) => {
        const field = findFacetField(facet, fields);
        return field ? field.loadItems({ params: query }).catch(() => undefined) : undefined;
    }));
};

export const getFacetItems = ({ fields, query = {}, monitoredState, baseUrl = '' }) => {
    const customFilters = getCustomMenuFilters(monitoredState);
    const updatedQuery = getQueryParams(query, customFilters);
    const cacheKey = baseUrl || 'configured-root';
    const loadFacets = facetCache.has(cacheKey)
        ? Promise.resolve(facetCache.get(cacheKey))
        : axios.get(getEndpointUrl(FACETS, '', baseUrl), {
            params: { 'include-config': true },
            ...paramsSerializer()
        }).then(({ data }) => {
            const facets = (data?.data || []).map(facetRoot);
            facetCache.set(cacheKey, facets);
            return facets;
        });

    return loadFacets.then((facets) => {
        const appliedFields = applyFacetToFields(fields, facets, { customFilters, baseUrl });
        return updateSelectedFacets(appliedFields, facets, updatedQuery)
            .then(() => ({ fields: appliedFields }));
    }).catch(() => ({ fields: applyFacetToFields(fields, [], { customFilters, baseUrl }) }));
};

export const clearFacetsCache = () => facetCache.clear();

export default { getFacetItems, clearFacetsCache };
