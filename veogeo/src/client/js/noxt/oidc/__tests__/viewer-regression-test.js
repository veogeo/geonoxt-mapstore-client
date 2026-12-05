import expect from 'expect';
import { ActionsObservable } from 'redux-observable';
import MockAdapter from 'axios-mock-adapter';
import axios from '@mapstore/framework/libs/ajax';
import { getVersion, clearCache as clearVersionCache } from '@mapstore/framework/api/geoserver/About';
import { updateStyleService, clearCache } from '@mapstore/framework/api/StyleEditor';
import resourceEpics, { gnNotifyFeatureSave } from '@js/epics/gnresource';
import { SAVE_SUCCESS } from '@mapstore/framework/actions/featuregrid';
import { SHOW_NOTIFICATION } from '@mapstore/framework/actions/notifications';

describe('Dataset viewer regressions', () => {
    it('registers and emits the saved notification on WFS save success', (done) => {
        expect(resourceEpics.gnNotifyFeatureSave).toBe(gnNotifyFeatureSave);
        gnNotifyFeatureSave(ActionsObservable.of({ type: SAVE_SUCCESS }))
            .toArray().subscribe((actions) => {
                expect(actions.length).toBe(1);
                expect(actions[0].type).toBe(SHOW_NOTIFICATION);
                done();
            }, done);
    });

    it('requests JSON style metadata and can retry after metadata failure', async() => {
        const mock = new MockAdapter(axios);
        clearVersionCache();
        clearCache();
        try {
            mock.onGet().reply(401);
            const error = await updateStyleService({ baseUrl: '/gsxt/datasets/5/' })
                .catch((failure) => failure);
            expect(error).toBeA(Error);
            mock.reset();
            mock.onGet(/about/).reply((config) => {
                expect(config.headers.Accept).toBe('application/json');
                return [200, { about: { resource: [{ name: 'GeoServer', Version: '2.28.0' }] } }];
            });
            mock.onGet(/fonts/).reply(200, { fonts: ['Arial'] });
            mock.onGet(/sldservice/).reply(404);
            const result = await updateStyleService({ baseUrl: '/gsxt/datasets/5/' });
            expect(result.baseUrl).toBe('/gsxt/datasets/5/');
            expect(result.fonts).toEqual(['Arial']);
            const metadata = await getVersion({ baseUrl: '/gsxt/datasets/5/' });
            expect(metadata.version[0].version).toBe('2.28.0');
        } finally {
            mock.restore();
            clearVersionCache();
            clearCache();
        }
    });
});
