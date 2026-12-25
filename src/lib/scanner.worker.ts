/// <reference lib="webworker" />
// Barcodes herkennen buiten de hoofdthread, zodat het camerabeeld vloeiend blijft.
// Gebruikt de ingebouwde BarcodeDetector als de browser die heeft (Android/Chrome), anders zxing-wasm.

type Detector = { detect: (img: ImageBitmap) => Promise<{ rawValue: string }[]> };
let detector: Detector | null = null;
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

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

/** Controlecijfer van EAN/UPC, om verkeerd gelezen codes te negeren. */
function validChecksum(code: string) {
	if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false;
	const digits = code.split('').map(Number);
	const check = digits.pop()!;
	const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
	return (10 - (sum % 10)) % 10 === check;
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
		let code: string | null = null;
		try {
			if (detector) {
				const found = await detector.detect(msg.bitmap);
				code = found.map((f) => f.rawValue).find(validChecksum) ?? null;
			}
		} catch {
			/* frame overslaan */
		} finally {
			msg.bitmap.close();
		}
		(self as unknown as Worker).postMessage({ type: 'result', code });
	}
};
