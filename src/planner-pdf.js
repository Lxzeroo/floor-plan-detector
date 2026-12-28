async function loadEmbeddedPdf() {
  const bundle = JSON.parse(document.getElementById('pdf-bundle').textContent);
  function bytes(path) {
    const encoded = bundle[path];
    if (!encoded) throw new Error(`PDF resource unavailable: ${path}`);
    return Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
  }
  function moduleUrl(path) {
    return URL.createObjectURL(new Blob([bytes(path)], { type: 'text/javascript' }));
  }
  const libraryUrl = moduleUrl('build/pdf.min.mjs');
  const workerUrl = moduleUrl('build/pdf.worker.min.mjs');
  try {
    const pdfjs = await import(libraryUrl);
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    // Chromium cannot start Blob-backed module workers from a local file.
    // Load PDF.js's same-process worker for the standalone download.
    if (location.protocol === 'file:') globalThis.pdfjsWorker = await import(workerUrl);
    class CMapReaderFactory {
      async fetch({ name }) {
        return { cMapData: bytes(`cmaps/${name}.bcmap`), isCompressed: true };
      }
    }
    class StandardFontDataFactory {
      async fetch({ filename }) { return bytes(`standard_fonts/${filename}`); }
    }
    class WasmFactory {
      async fetch({ filename }) { return bytes(`wasm/${filename}`); }
    }
    return { pdfjs, factories: { CMapReaderFactory, StandardFontDataFactory, WasmFactory } };
  } catch (error) {
    URL.revokeObjectURL(workerUrl);
    throw error;
  } finally {
    URL.revokeObjectURL(libraryUrl);
  }
}
