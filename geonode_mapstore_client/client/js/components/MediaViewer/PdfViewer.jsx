import React, { useState, useEffect, useRef } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import Loader from '@mapstore/framework/components/misc/Loader';
import { getFileFromDownload } from '@js/utils/FileUtils';
import MetadataPreview from '@js/components/MetadataPreview';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.js',
    import.meta.url
).toString();

// PDF.js must not evaluate content from an uploaded document.
export const PDF_OPTIONS = { isEvalSupported: false };
export const clampPage = (page, pages) => Math.max(1, Math.min(page, Math.max(1, pages)));

const PdfViewer = ({ src, url, title }) => {
    const container = useRef(null);
    const [file, setFile] = useState(null);
    const [error, setError] = useState(false);
    const [pages, setPages] = useState(0);
    const [page, setPage] = useState(1);
    const [width, setWidth] = useState(600);

    useEffect(() => {
        let active = true;
        let objectUrl;
        setFile(null);
        setError(false);
        setPages(0);
        setPage(1);
        if (src) {
            getFileFromDownload(src).then(result => {
                objectUrl = result;
                if (active) {
                    setFile(result);
                } else {
                    URL.revokeObjectURL(result);
                }
            }).catch(() => {
                if (active) {
                    setError(true);
                }
            });
        }
        return () => {
            active = false;
            if (objectUrl) {
                URL.revokeObjectURL(objectUrl);
            }
        };
    }, [src]);

    useEffect(() => {
        const element = container.current;
        let cleanup = () => undefined;
        if (element) {
            const resize = () => setWidth(Math.max(1, Math.min(1000, element.clientWidth - 24)));
            resize();
            if (typeof ResizeObserver === 'undefined') {
                window.addEventListener('resize', resize);
                cleanup = () => window.removeEventListener('resize', resize);
            } else {
                const observer = new ResizeObserver(resize);
                observer.observe(element);
                cleanup = () => observer.disconnect();
            }
        }
        return cleanup;
    }, []);

    return (
        <div className="gn-pdf-viewer" ref={container} style={{overflow: 'auto', textAlign: 'center'}}>
            {error && !file && <MetadataPreview url={url}/>}
            {!file && !error && <Loader size={70}/>}
            {file && <>
                <Document file={file} options={PDF_OPTIONS}
                    loading={<Loader size={70}/>}
                    onLoadSuccess={({ numPages }) => { setPages(numPages); setPage(1); }}
                    onLoadError={() => setError(true)}
                    error={<p>Unable to render this PDF.</p>}>
                    <Page pageNumber={page} width={width}/>
                </Document>
                {pages > 0 && <nav aria-label="PDF pages">
                    <button type="button" disabled={page === 1}
                        onClick={() => setPage(p => clampPage(p - 1, pages))}>Previous</button>
                    <span aria-live="polite"> {page} / {pages} </span>
                    <button type="button" disabled={page === pages}
                        onClick={() => setPage(p => clampPage(p + 1, pages))}>Next</button>
                </nav>}
                <p><a href={file} target="_blank" rel="noopener noreferrer">
                    Open PDF{title ? ' — ' + title : ''}
                </a></p>
            </>}
        </div>
    );
};

export default PdfViewer;
