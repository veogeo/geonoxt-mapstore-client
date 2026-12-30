import expect from 'expect';
import { Subject } from 'rxjs';
import { ActionsObservable } from 'redux-observable';
import { MAP_PLUGIN_LOAD, ZOOM_TO_EXTENT } from '@mapstore/framework/actions/map';
import { fitBoundsAfterMapReady } from '@js/epics/gnresource';

describe('dataset extent fitting', () => {
    it('does not dispatch a 2D zoom for 3D Tiles', () => {
        let completed = false;
        fitBoundsAfterMapReady(new Subject(), [1, 2, 3, 4], '3dtiles').subscribe({
            next: () => { throw new Error('Unexpected 2D zoom'); },
            complete: () => { completed = true; }
        });
        expect(completed).toBe(true);
    });

    it('fits a 2D dataset after the map loads', done => {
        const actions = new Subject();
        fitBoundsAfterMapReady(new ActionsObservable(actions), [1, 2, 3, 4], 'vector').subscribe(action => {
            expect(action.type).toBe(ZOOM_TO_EXTENT);
            done();
        });
        actions.next({ type: MAP_PLUGIN_LOAD, loaded: true });
    });
});
