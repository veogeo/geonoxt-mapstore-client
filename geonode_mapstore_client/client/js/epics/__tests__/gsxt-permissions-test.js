import expect from 'expect';
import Rx from 'rxjs';
import { ActionsObservable } from 'redux-observable';
import { SET_PERMISSION } from '@mapstore/framework/actions/featuregrid';
import { INIT_STYLE_SERVICE, initStyleService } from '@mapstore/framework/actions/styleeditor';
import { getConfigProp, removeConfigProp, setConfigProp } from '@mapstore/framework/utils/ConfigUtils';
import { setSelectedLayer } from '@js/actions/gnresource';
import { gnCheckSelectedDatasetPermissions } from '@js/epics';

describe('GSXT dataset selection', () => {
    it('checks permissions even before the style editor reducer is mounted', () => {
        const oldSettings = getConfigProp('geoNodeSettings');
        setConfigProp('geoNodeSettings', { geoserverStyleRestUrl: '/gsxt', geoserverUrl: 'https://geo.example.test' });
        const actions = new Rx.Subject();
        const layer = { extendedParams: { pk: 5 }, perms: ['change_dataset_data'] };
        const store = { getState: () => ({ gnresource: { selectedLayer: layer } }) };
        const emissions = [];
        const subscription = gnCheckSelectedDatasetPermissions(new ActionsObservable(actions), store)
            .subscribe((action) => {
                emissions.push(action);
                if (emissions.length < 12) actions.next(action);
            });
        try {
            actions.next(initStyleService());
            actions.next(setSelectedLayer(layer));
            expect(emissions.length).toBeLessThan(12);
            expect(emissions.some(({ type }) => type === INIT_STYLE_SERVICE)).toBe(false);
            expect(emissions.some(({ type, permission }) => type === SET_PERMISSION && permission.canEdit)).toBe(true);
        } finally {
            subscription.unsubscribe();
            if (oldSettings === undefined) removeConfigProp('geoNodeSettings');
            else setConfigProp('geoNodeSettings', oldSettings);
        }
    });
});
