/// <reference lib="webworker" />
// Barcodes herkennen buiten de hoofdthread, zodat het camerabeeld vloeiend blijft.
// Gebruikt de ingebouwde BarcodeDetector als de browser die heeft (Android/Chrome), anders zxing-wasm.

import { bestScan, type Scan } from './barcode';

type Detector = { detect: (img: ImageBitmap) => Promise<{ rawValue: string }[]> };
let detector: Detector | null = null;
// code_128 alleen voor kortingsstickers; andere codes van die soort negeert bestScan.
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'];

async function init(wasmUrl: string) {
	const Native = (self as unknown as { BarcodeDetector?: { new (o: unknown): Detector; getSupportedFormats(): Promise<string[]> } }).BarcodeDetector;
	if (Native) {
		try {
			const supported = await Native.getSupportedFormats();
			if (supported.includes('ean_13')) {
				detector = new Native({ formats: FORMATS.filter((f) => supported.includes(f)) });
				return 'native';
			}
		} catch {
			/* val terug op zxing */
		}
	}
	const { BarcodeDetector, prepareZXingModule } = await import('barcode-detector/ponyfill');
	prepareZXingModule({
		overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
		fireImmediately: true
	});
	detector = new BarcodeDetector({ formats: FORMATS as never });
	return 'zxing';
}

self.onmessage = async (e: MessageEvent) => {
	const msg = e.data as { type: 'init'; wasmUrl: string } | { type: 'frame'; bitmap: ImageBitmap };
	if (msg.type === 'init') {
		try {
			const engine = await init(msg.wasmUrl);
			(self as unknown as Worker).postMessage({ type: 'ready', engine });
		} catch (err) {
			(self as unknown as Worker).postMessage({ type: 'error', message: String(err) });
		}
		return;
	}
	if (msg.type === 'frame') {
		let scan: Scan | null = null;
		try {
			if (detector) {
				const found = await detector.detect(msg.bitmap);
				scan = bestScan(found.map((f) => f.rawValue));
			}
		} catch {
			/* frame overslaan */
		} finally {
			msg.bitmap.close();
		}
		(self as unknown as Worker).postMessage({ type: 'result', scan });
	}
};
