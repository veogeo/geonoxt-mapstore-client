import React from 'react';
import ReactDOM from 'react-dom';
import expect from 'expect';
import PdfViewer, { PDF_OPTIONS, clampPage } from '@js/components/MediaViewer/PdfViewer';

describe('Test PdfViewer', () => {
    beforeEach((done) => {
        document.body.innerHTML = '<div id="container"></div>';
        setTimeout(done);
    });
    afterEach((done) => {
        ReactDOM.unmountComponentAtNode(document.getElementById("container"));
        document.body.innerHTML = '';
        setTimeout(done);
    });

    it('disables PDF evaluation and keeps page navigation in range', () => {
        expect(PDF_OPTIONS.isEvalSupported).toBe(false);
        expect(clampPage(0, 3)).toBe(1);
        expect(clampPage(4, 3)).toBe(3);
        expect(clampPage(2, 3)).toBe(2);
    });

    it('should render by default', () => {
        ReactDOM.render( <PdfViewer src={"http://localhost.com"}/>, document.getElementById("container"));
        const pdfViewer = document.querySelector('.gn-pdf-viewer');
        expect(pdfViewer).toExist();
    });
});

