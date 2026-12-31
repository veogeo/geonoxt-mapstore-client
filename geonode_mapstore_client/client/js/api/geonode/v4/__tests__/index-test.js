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
import * as MapStoreGeoNodeApi from '@mapstore/framework/api/GeoNode';
import {
    createMap,
    deleteAsset,
    getDocuments,
    getUserByPk,
    getUsers,
    getCompactPermissionsByPk,
    getAssetsByPk,
    getDatasetsByName,
    getMapByPk,
    getMaps,
    getResources,
    getGroups,
    getExecutionRequests,
    getGeoApps,
    getLinkedResourcesByPk,
    getMapWithLinkedResourcesByPk,
    getGeoAppByPk,
    removeLinkedResourcesByPk,
    updateCompactPermissionsByPk,
    updateMap,
    normalizeJsonApiResource,
    normalizeJsonApiCollection,
    toMapStoreCatalogResponse
} from '../index';
import { toV4Params } from '../constants';
import { cleanCompactPermissions } from '@js/utils/ResourceUtils';

let mockAxios;

describe('GeoNode v4 resource API adapter', () => {
    beforeEach(() => {
        global.__DEVTOOLS__ = true;
        mockAxios = new MockAdapter(axios);
    });

    afterEach(() => {
        delete global.__DEVTOOLS__;
        mockAxios.restore();
    });

    it('maps catalogue filters to the common v4 query contract and normalizes included resources', async() => {
        mockAxios.onGet('/api/v4/resources/').reply(200, {
            jsonapi: { version: '1.1' },
            data: [{
                type: 'resources',
                id: '42',
                attributes: {
                    'resource-type': 'dataset',
                    title: 'Synthetic layer',
                    'abstract': 'Synthetic layer',
                    'raw-abstract': 'Synthetic layer',
                    'is-published': true,
                    'download-urls': [{ url: '/data.geojson', 'ajax-safe': true, "default": true }]
                },
                relationships: {
                    owner: { data: { type: 'users', id: '9' } },
                    category: { data: { type: 'categories', id: 'climate' } },
                    group: { data: { type: 'groups', id: '5' } },
                    executions: { data: [{ type: 'executions', id: 'a7de5768-f5b8-4e39-948d-8e0988d76c21' }] }
                }
            }],
            included: [
                { type: 'users', id: '9', attributes: { username: 'ana', 'first-name': 'Ana', 'avatar-url': '/avatar.png' } },
                { type: 'categories', id: 'climate', attributes: { name: 'Climate', 'gn-description': 'Climate data' } },
                { type: 'groups', id: '5', attributes: { title: 'Researchers', 'logo-url': '/logo.png' } },
                { type: 'executions', id: 'a7de5768-f5b8-4e39-948d-8e0988d76c21', attributes: {
                    status: 'running', 'function-name': 'import_resource', 'status-url': '/api/v4/executions/a7de5768-f5b8-4e39-948d-8e0988d76c21/status/',
                    'input-parameters': { title: 'Synthetic layer' }, 'output-parameters': {}, 'resource-id': 42,
                    'last-updated': '2026-12-30T00:00:00Z'
                } }
            ],
            links: { next: '/api/v4/resources/?page[number]=2' },
            meta: { page: { total: 31, pages: 16 } }
        });

        const page = await getResources({
            q: 'synthetic', page: 2, pageSize: 2, sort: ['title'],
            'filter{owner}': 'ana',
            'filter{is_approved}': true
        });
        const request = mockAxios.history.get[0];
        expect(request.url).toBe('/api/v4/resources/');
        expect(request.params['filter[search]']).toBe('synthetic');
        expect(request.params['filter[owner]']).toBe('ana');
        expect(request.params['filter[approved]']).toBe(true);
        expect(request.params['page[number]']).toBe(2);
        expect(request.params['page[size]']).toBe(2);
        expect(request.params.sort).toBe('title');
        expect(request.params.include).toContain('owner');
        expect(request.params.include).toContain('executions');
        expect(page.totalCount).toBe(31);
        expect(page.isNextPageAvailable).toBe(true);
        const resource = page.resources[0];
        expect(resource.pk).toBe(42);
        expect(resource.resource_kind).toBe('dataset');
        expect(resource.resource_type).toBe('dataset');
        expect(resource.is_published).toBe(true);
        expect(resource.owner.pk).toBe(9);
        expect(resource.owner.username).toBe('ana');
        expect(resource.owner.first_name).toBe('Ana');
        expect(resource.owner.avatar).toBe('/avatar.png');
        expect(resource.category.pk).toBe('climate');
        expect(resource.category.gn_description).toBe('Climate data');
        expect(resource.group.pk).toBe(5);
        expect(resource.group.name).toBe('Researchers');
        expect(resource.group.logo).toBe('/logo.png');
        expect(resource.description).toBe('Synthetic layer');
        expect(resource.raw_abstract).toBe('Synthetic layer');
        expect(resource.executions[0].exec_id).toBe('a7de5768-f5b8-4e39-948d-8e0988d76c21');
        expect(resource.executions[0].func_name).toBe('import_resource');
        expect(resource.executions[0].status_url).toBe('/api/v4/executions/a7de5768-f5b8-4e39-948d-8e0988d76c21/status/');
        expect(resource.executions[0].input_params.title).toBe('Synthetic layer');
        expect(resource.download_urls[0].ajax_safe).toBe(true);
        expect(resource.download_urls[0].default).toBe(true);
    });

    it('adapts v4 pagination metadata to the MapStore catalog result contract', () => {
        expect(toMapStoreCatalogResponse({
            resources: [{ pk: 19, title: 'Synthetic catalog layer' }],
            totalCount: 31,
            isNextPageAvailable: true
        }, { page: 2, pageSize: 10 })).toEqual({
            numberOfRecordsMatched: 31,
            numberOfRecordsReturned: 1,
            nextRecord: 21,
            records: [{ pk: 19, title: 'Synthetic catalog layer' }]
        });
        expect(toMapStoreCatalogResponse({ resources: [], totalCount: 0, isNextPageAvailable: false })).toEqual({
            numberOfRecordsMatched: 0,
            numberOfRecordsReturned: 0,
            nextRecord: 0,
            records: []
        });
    });

    it('normalizes JSON:API ids, attributes and relationships through one generic adapter', () => {
        const resource = normalizeJsonApiResource({
            type: 'users',
            id: '7',
            attributes: { username: 'ana', 'first-name': 'Ana', 'is-superuser': false },
            relationships: {
                group: { data: { type: 'groups', id: '8' } },
                'thesaurus-keywords': { data: [{ type: 'thesaurus-keywords', id: 'term-1' }] },
                organization: { data: null }
            }
        }, {
            included: [
                { type: 'groups', id: '8', attributes: { title: 'Researchers', 'logo-url': '/logo.png' } },
                { type: 'thesaurus-keywords', id: 'term-1', attributes: { 'alt-label': 'Water' } }
            ]
        });

        expect(resource.id).toBe(7);
        expect(resource.pk).toBe(7);
        expect(resource.first_name).toBe('Ana');
        expect(resource.is_superuser).toBe(false);
        expect(resource.group.name).toBe('Researchers');
        expect(resource.group.logo).toBe('/logo.png');
        expect(resource.tkeywords[0].alt_label).toBe('Water');
        expect(resource.organization).toBe(null);
        expect(normalizeJsonApiCollection({ data: [] })).toEqual([]);
        expect(normalizeJsonApiResource({ id: 'opaque-id', attributes: null, relationships: null }, { included: null }))
            .toEqual({ id: 'opaque-id', pk: 'opaque-id' });
    });

    it('keeps MapStore user adapters on the shared JSON:API normalization', async() => {
        mockAxios.onGet('/api/v4/users/').reply(200, {
            data: [{
                type: 'users',
                id: '9',
                attributes: { username: 'ana', 'first-name': 'Ana', 'avatar-url': '/ana.png', 'is-superuser': false }
            }],
            links: {},
            meta: { page: { total: 1 } }
        });
        mockAxios.onGet('/api/v4/users/9/').reply(200, {
            data: { type: 'users', id: '9', attributes: { username: 'ana', 'first-name': 'Ana' } }
        });

        const page = await getUsers({ 'filter{is_superuser}': false });
        const detail = await getUserByPk(9);
        expect(page.users[0]).toEqual({
            username: 'ana', first_name: 'Ana', avatar_url: '/ana.png', is_superuser: false,
            id: 9, pk: 9, avatar: '/ana.png'
        });
        expect(detail).toEqual({ username: 'ana', first_name: 'Ana', id: 9, pk: 9 });
        expect(mockAxios.history.get[0].params['filter[is-superuser]']).toBe(false);
    });

    it('rejects filters that do not belong to the requested collection', () => {
        expect(() => getUsers({ 'filter[bbox]': '0,0,1,1' })).toThrow(/filter\[bbox\].*endpoint/);
        expect(() => getGroups({ 'filter[is-superuser]': true })).toThrow(/filter\[is-superuser\].*endpoint/);
        expect(() => getMaps({ 'filter[alternate]': 'dataset-only' })).toThrow(/filter\[alternate\].*endpoint/);
        expect(() => getMaps({ 'filter[subtype]': 'vector' })).toThrow(/filter\[subtype\].*endpoint/);
        expect(() => getDocuments({ 'filter[application-type]': 'document' })).toThrow(/filter\[application-type\].*endpoint/);
        expect(() => getGeoApps({ 'filter[resource-type]': 'geoapp' })).toThrow(/filter\[resource-type\].*endpoint/);
        expect(() => getGeoAppByPk(17, { 'filter[application-type]': 'geostory' })).toThrow(/filter\[application-type\].*endpoint/);
    });

    it('loads geoapp configuration through its v4 route instead of sending legacy include[]=data', async() => {
        mockAxios.onGet('/api/v4/geoapps/').reply(200, {
            data: [{ type: 'resources', id: '17', attributes: { title: 'Synthetic viewer', 'resource-type': 'geoapp' } }],
            links: {},
            meta: { page: { total: 1 } }
        });
        mockAxios.onGet('/api/v4/geoapps/17/configuration/').reply(200, {
            data: { attributes: { configuration: { layers: [] } } }
        });

        const result = await getGeoApps({ 'include[]': 'data', 'filter{resource_type}': 'geostory' });
        expect(mockAxios.history.get[0].params['include[]']).toBe(undefined);
        expect(mockAxios.history.get[0].params['filter[application-type]']).toBe('geostory');
        expect(result.resources[0].data).toEqual({ layers: [] });
    });

    it('routes MapStore catalog search through v4 and keeps its catalog response shape', async() => {
        mockAxios.onGet('https://catalog.example.test/api/v4/resources/').reply((config) => [200, {
            data: [{ type: 'resources', id: '19', attributes: { 'resource-type': 'dataset', title: 'Synthetic roads' } }],
            links: { next: '/api/v4/resources/?page[number]=4' },
            meta: { page: { total: 9 } },
            requestParams: config.params
        }]);

        const result = await MapStoreGeoNodeApi.getRecords(
            'https://catalog.example.test/api/v2/resources',
            9,
            4,
            'roads',
            { options: { service: { resourceTypes: ['dataset'] }, filters: { 'filter{is_approved}': true }, sort: 'title' } }
        );
        const request = mockAxios.history.get[0];

        expect(request.url).toBe('https://catalog.example.test/api/v4/resources/');
        expect(request.params['page[number]']).toBe(3);
        expect(request.params['page[size]']).toBe(4);
        expect(request.params['filter[search]']).toBe('roads');
        expect(request.params['filter[application-types]']).toBe('dataset');
        expect(request.params['filter[approved]']).toBe(true);
        expect(request.params.sort).toBe('title');
        expect(result.numberOfRecordsMatched).toBe(9);
        expect(result.numberOfRecordsReturned).toBe(1);
        expect(result.nextRecord).toBe(13);
        expect(result.records[0].pk).toBe(19);
        expect(result.records[0].title).toBe('Synthetic roads');
        expect(result.records[0].resource_kind).toBe('dataset');
    });

    it('translates every legacy filter form used by active first-party consumers', () => {
        expect(toV4Params({
            'filter{pk.in}': [3, 4],
            'filter{-pk.in}': [5],
            'filter{owner.pk.in}': [9],
            'filter{category.identifier.in}': ['climate'],
            'filter{keywords.slug.in}': ['water'],
            'filter{regions.code.in}': ['MX'],
            'filter{resource_type}': 'mapviewer',
            'filter{resource_type.in}': ['document'],
            'filter{subtype.in}': ['image'],
            'filter{alternate.in}': ['dataset-1'],
            'filter{is_approved}': true,
            'filter{is_published}': false,
            'filter{geonode_resource}': 42,
            'filter{action}': 'upload',
            'filter{action.in}': ['replace', 'upsert']
        })).toEqual({
            'filter[ids]': '3,4',
            'filter[exclude-ids]': '5',
            'filter[owner-ids]': '9',
            'filter[categories]': 'climate',
            'filter[keywords]': 'water',
            'filter[regions]': 'MX',
            'filter[application-type]': 'mapviewer',
            'filter[application-types]': 'document',
            'filter[subtypes]': 'image',
            'filter[alternates]': 'dataset-1',
            'filter[approved]': true,
            'filter[published]': false,
            'filter[resource]': 42,
            'filter[action]': 'replace,upsert'
        });
    });

    it('translates all configured execution filters and keeps multiple actions', async() => {
        mockAxios.onGet('/api/v4/executions/').reply(200, {
            data: [],
            links: {},
            meta: { page: { total: 0, pages: 1 } }
        });

        await getExecutionRequests({
            'filter{action.in}': ['replace', 'upsert'],
            'filter{geonode_resource}': 42
        });

        expect(mockAxios.history.get[0].params['filter[action]']).toBe('replace,upsert');
        expect(mockAxios.history.get[0].params['filter[resource]']).toBe(42);
    });

    it('round-trips audience identifiers through compact permission cleanup', async() => {
        mockAxios.onGet('/api/v4/resources/24/permissions/').reply(200, {
            data: { attributes: {
                users: [], groups: [],
                audiences: {
                    AnonymousUser: ['view_resourcebase'],
                    RegisteredMembers: ['view_resourcebase', 'download_resourcebase']
                }
            } }
        });
        mockAxios.onPut('/api/v4/resources/24/permissions/').reply(200, { data: {} });

        const compact = await getCompactPermissionsByPk(24);
        const cleaned = cleanCompactPermissions(compact);
        await updateCompactPermissionsByPk(24, cleaned);

        const payload = JSON.parse(mockAxios.history.put[0].data);
        expect(payload.data.attributes.audiences).toEqual({
            AnonymousUser: ['view_resourcebase'],
            RegisteredMembers: ['view_resourcebase', 'download_resourcebase']
        });
    });

    it('loads a map and its configuration through the typed v4 routes', async() => {
        mockAxios.onGet('https://catalog.example.test/api/v4/maps/7/').reply(200, {
            data: { type: 'resources', id: '7', attributes: { 'resource-type': 'map', title: 'Map' } }
        });
        mockAxios.onGet('https://catalog.example.test/api/v4/maps/7/configuration/').reply(200, {
            data: { type: 'resource-configurations', id: '7', attributes: { configuration: { layers: [{ name: 'roads' }] } } }
        });

        const map = await getMapByPk(7, 'https://catalog.example.test');
        expect(map.pk).toBe(7);
        expect(map.title).toBe('Map');
        expect(map.data.layers[0].name).toBe('roads');
        expect(mockAxios.history.get.map(({ url }) => url)).toEqual([
            'https://catalog.example.test/api/v4/maps/7/',
            'https://catalog.example.test/api/v4/maps/7/configuration/'
        ]);
    });

    it('loads map viewer links and GeoApp configuration through supported v4 routes', async() => {
        mockAxios.onGet('/api/v4/maps/7/').reply(200, {
            data: { type: 'resources', id: '7', attributes: { 'resource-type': 'map', title: 'Synthetic map' } }
        });
        mockAxios.onGet('/api/v4/maps/7/configuration/').reply(200, {
            data: { type: 'resource-configurations', id: '7', attributes: { configuration: { layers: [] } } }
        });
        mockAxios.onGet('/api/v4/resources/7/linked-resources/').reply((config) => [200, {
            data: config.params['filter[direction]'] === 'outgoing'
                ? [{ type: 'resources', id: '12', attributes: { 'resource-type': 'geoapp', title: 'Viewer' } }]
                : []
        }]);
        mockAxios.onGet('/api/v4/geoapps/12/').reply(200, {
            data: { type: 'resources', id: '12', attributes: { 'resource-type': 'geoapp', title: 'Viewer' } }
        });
        mockAxios.onGet('/api/v4/geoapps/12/configuration/').reply(200, {
            data: { type: 'resource-configurations', id: '12', attributes: { configuration: { viewer: true } } }
        });

        const map = await getMapWithLinkedResourcesByPk(7);
        const viewer = await getGeoAppByPk(map.linked_resources.linked_to[0].pk);

        expect(map.data.layers).toEqual([]);
        expect(map.linked_resources.linked_to[0].pk).toBe(12);
        expect(viewer.data).toEqual({ viewer: true });
        expect(mockAxios.history.get.some(({ url, params }) => url === '/api/v4/geoapps/12/' && !params?.preset)).toBe(true);
        expect(mockAxios.history.get.every(({ url }) => !url.includes('api/v2'))).toBe(true);
    });

    it('writes configuration and metadata as separate v4 resources', async() => {
        mockAxios.onPut('/api/v4/maps/7/configuration/').reply(200, {
            data: { attributes: { configuration: { layers: [] } } }
        });
        mockAxios.onPatch('/api/v4/maps/7/').reply(200, {
            data: { type: 'resources', id: '7', attributes: { 'resource-type': 'map', title: 'Updated' } }
        });

        const updated = await updateMap(7, { title: 'Updated', data: { layers: [] } });
        expect(updated.title).toBe('Updated');
        expect(updated.data.layers).toEqual([]);
        expect(JSON.parse(mockAxios.history.put[0].data)).toEqual({
            data: { type: 'resource-configurations', id: '7', attributes: { configuration: { layers: [] } } }
        });
        expect(JSON.parse(mockAxios.history.patch[0].data)).toEqual({
            data: { type: 'resources', id: '7', attributes: { title: 'Updated' } }
        });
    });

    it('reads incoming and outgoing links and sends a JSON:API delete document', async() => {
        mockAxios.onGet('/api/v4/resources/7/linked-resources/').reply((config) => [200, {
            data: [{ type: 'resources', id: config.params['filter[direction]'] === 'incoming' ? '8' : '9', attributes: { title: config.params['filter[direction]'] } }]
        }]);
        mockAxios.onDelete('/api/v4/resources/7/linked-resources/').reply(200, { meta: { 'linked-resource-ids': ['9'] } });

        const links = await getLinkedResourcesByPk(7);
        expect(links.linked_to[0].pk).toBe(9);
        expect(links.linked_to[0].title).toBe('outgoing');
        expect(links.linked_by[0].pk).toBe(8);
        expect(links.linked_by[0].title).toBe('incoming');
        await removeLinkedResourcesByPk(7, [9, 10]);
        expect(JSON.parse(mockAxios.history.delete[0].data)).toEqual({ data: ['9', '10'] });
    });

    it('reads JSON:API assets and uses the v4 nested asset routes', async() => {
        mockAxios.onGet('/api/v4/resources/11/assets/').reply(200, {
            data: [{
                type: 'assets', id: '3', attributes: {
                    title: 'synthetic.csv', created: '2026-01-01T00:00:00Z', deletable: true,
                    'download-url': '/api/v4/assets/3/download/', link: '/api/v4/assets/3/link/'
                }
            }]
        });
        mockAxios.onDelete('/api/v4/resources/11/assets/3/').reply(204);

        const assets = await getAssetsByPk(11);
        expect(assets[0].pk).toBe(3);
        expect(assets[0].title).toBe('synthetic.csv');
        expect(assets[0].download_url).toBe('/api/v4/assets/3/download/');
        expect(assets[0].linkUrl).toBe('/api/v4/assets/3/link/');
        await deleteAsset(11, 3);
        expect(mockAxios.history.delete[0].url).toBe('/api/v4/resources/11/assets/3/');
    });

    it('splits alternate lookups at the v4 maximum and skips empty requests', async() => {
        expect(await getDatasetsByName([])).toEqual([]);
        expect(mockAxios.history.get.length).toBe(0);
        mockAxios.onGet('/api/v4/datasets/').reply(200, {
            data: [],
            meta: { page: { total: 0 } }
        });

        await getDatasetsByName(Array.from({ length: 101 }, (_item, index) => `dataset-${index}`));
        expect(mockAxios.history.get.length).toBe(2);
        expect(mockAxios.history.get.map(({ params }) => params['page[size]'])).toEqual([100, 1]);
    });

    it('creates a map, waits for its v4 execution, then loads its configuration', async() => {
        mockAxios.onPost('/api/v4/maps/').reply(202, { data: { type: 'executions', id: 'exec-1' } });
        mockAxios.onGet('/api/v4/executions/exec-1/status/').reply(200, {
            data: { type: 'executions', id: 'exec-1', attributes: { status: 'finished', 'output-parameters': { output: { uuid: 'map-uuid' } } } }
        });
        mockAxios.onPut('/api/v4/maps/map-uuid/configuration/').reply(200, {
            data: { attributes: { configuration: { layers: [] } } }
        });
        mockAxios.onGet('/api/v4/maps/map-uuid/configuration/').reply(200, {
            data: { attributes: { configuration: { layers: [] } } }
        });
        mockAxios.onGet('/api/v4/maps/map-uuid/').reply(200, {
            data: { type: 'resources', id: 'map-uuid', attributes: { 'resource-type': 'map', title: 'Synthetic map' } }
        });

        const map = await createMap({ title: 'Synthetic map', data: { layers: [] } });
        expect(map.pk).toBe('map-uuid');
        expect(map.title).toBe('Synthetic map');
        expect(map.data.layers).toEqual([]);
        expect(mockAxios.history.post[0].url).toBe('/api/v4/maps/');
        expect(mockAxios.history.get.some(({ url }) => url === '/api/v4/executions/exec-1/status/')).toBe(true);
    });

    it('normalizes group profile labels and logos from included v4 attributes', async() => {
        mockAxios.onGet('/api/v4/groups/').reply(200, {
            data: [{ type: 'groups', id: '4', attributes: { title: 'Climate group', 'logo-url': '/climate.png' } }],
            meta: { page: { total: 1 } }
        });
        const result = await getGroups({ q: 'climate' });
        expect(mockAxios.history.get[0].params['filter[search]']).toBe('climate');
        expect(result.groups[0].id).toBe(4);
        expect(result.groups[0].pk).toBe(4);
        expect(result.groups[0].name).toBe('Climate group');
        expect(result.groups[0].logo).toBe('/climate.png');
    });
});
