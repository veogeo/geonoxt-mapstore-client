/*
 * Copyright 2026, GeoSolutions Sas.
 * All rights reserved.
 *
 * This source code is licensed under the BSD-style license found in the
 * LICENSE file in the root directory of this source tree.
 */

import expect from 'expect';
import MockAdapter from 'axios-mock-adapter';
import axios from '@mapstore/framework/libs/ajax';
import { getFilters } from '@mapstore/framework/utils/ResourcesFiltersUtils';
import { clearFacetsCache, getFacetItems } from '../facets';

let mockAxios;

const categoryFacet = {
    type: 'facets',
    id: 'categories',
    attributes: {
        name: 'categories',
        type: 'resource',
        filter: 'filter{category.identifier.in}',
        label: 'Categories',
        'is-localized': false
    },
    meta: { config: { type: 'checkbox', style: 'facet', order: 1 } }
};

describe('GeoNode v4 facets adapter', () => {
    beforeEach(() => {
        global.__DEVTOOLS__ = true;
        clearFacetsCache();
        mockAxios = new MockAdapter(axios);
    });

    afterEach(() => {
        delete global.__DEVTOOLS__;
        mockAxios.restore();
    });

    it('loads facet config and converts paginated topic responses to MapStore filter items', async() => {
        mockAxios.onGet('/api/v4/facets/').reply(200, { data: [categoryFacet] });
        mockAxios.onGet('/api/v4/facets/categories/').reply(200, {
            data: {
                ...categoryFacet,
                links: { next: '/api/v4/facets/categories/?page[number]=2' },
                meta: {
                    topics: {
                        page: 1,
                        'page-size': 2,
                        total: 3,
                        items: [{ key: 'climate', label: 'Climate', count: 4, 'fa-class': 'fa-leaf' }]
                    }
                }
            }
        });

        const { fields } = await getFacetItems({
            fields: [{ facet: 'resource', type: 'accordion', style: 'checkbox', order: 4 }],
            query: {}
        });
        expect(fields.length).toBe(1);
        expect(fields[0].id).toBe('categories');
        expect(fields[0].label).toBe('Categories');

        const result = await fields[0].loadItems({ params: { q: 'clim', start: 2, limit: 2 } });
        expect(mockAxios.history.get[0].params['include-config']).toBe(true);
        expect(mockAxios.history.get[1].params['topic-contains']).toBe('clim');
        expect(mockAxios.history.get[1].params['page[number]']).toBe(2);
        expect(mockAxios.history.get[1].params['page[size]']).toBe(2);
        expect(result.isNextPageAvailable).toBe(true);
        expect(result.items[0].label).toBe('Climate');
        expect(result.items[0].count).toBe(4);
        expect(result.items[0].filterKey).toBe('filter{category.identifier.in}');
        expect(result.items[0].filterValue).toBe('climate');
        expect(result.items[0].icon).toBe('leaf');
        expect(result.items[0].facetName).toBe('categories');
    });

    it('keeps selected zero-count values visible when the v4 facet has no matching topics', async() => {
        mockAxios.onGet('/api/v4/facets/').reply(200, { data: [categoryFacet] });
        mockAxios.onGet('/api/v4/facets/categories/').reply(200, {
            data: {
                ...categoryFacet,
                links: { self: '/api/v4/facets/categories/' },
                meta: { topics: { page: 1, 'page-size': 25, total: 0, items: [] } }
            }
        });

        await getFacetItems({
            fields: [{ facet: 'resource', type: 'accordion', style: 'facet', order: 1 }],
            query: { 'filter{category.identifier.in}': ['retired-category'] }
        });

        expect(mockAxios.history.get[1].params.key).toEqual(['retired-category']);
        const selected = getFilters()['filter{category.identifier.in}:retired-category'];
        expect(selected.type).toBe('filter');
        expect(selected.filterValue).toBe('retired-category');
        expect(selected.count).toBe(0);
        expect(selected.facetName).toBe('categories');
    });
});
