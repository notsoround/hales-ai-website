import type { CaptureKind } from '../accountMealPhotoHandoff';
import { loadLooker } from './useCameraQuips';

/** An amount and a total can be "Amount per serving" and "Total fat". A label
 * suggests a portion question only. It never authorizes logging or purchasing. */
export function printedCapture(text: string): 'package' | 'receipt' | null {
  text = text.replace(/\s+/g, ' ').trim();
  if (/\b(powerball|mega millions|lottery ticket)\b/i.test(text)) return null;
  const money = /\b\d{1,6}[.,]\d{2}\b/.test(text);
  const panel = /\bnutrit[i1l]on(?:al)?\s*(?:facts|information|label)\b/i.test(text);
  const serving = /\b(?:serving size|per serving|servings? per (?:container|bag|pack(?:age)?))\b/i.test(text);
  const nutrient = /\b(?:calories|total fat|saturated fat|total carb(?:ohydrate)?s?|added sugars|daily value|(?:sodium|protein)\s*\d+\s*m?g)\b/i.test(text);
  const wrapper = /\bnet\.? (?:wt|weight)\.?\s*\d/i.test(text);
  const ingredients = /\bingredients?\b/i.test(text);
  const food = /\b(?:chips|crisps|crackers|cookies|popcorn|chocolate|candy|granola|protein bar|pretzels|tortillas|nuts|potatoes|corn|wheat flour|rolled oats|whey|peanuts|chickpeas|cheddar)\b/i.test(text);
  const checkout = /\b(?:sub[\s-]?total|sales receipt|sales tax|cashier|tendered|change due|amount paid|payment|balance due|auth(?:orization)? code|visa|mastercard|amex)\b/i.test(text);
  if (!(money && checkout) && (panel || (serving && (ingredients || wrapper))
    || ((serving || ingredients || wrapper) && (food || nutrient)))) return 'package';
  // A restaurant card slip often shows only Amount, Tip and Total.
  const markers = text.match(/\b(sub[\s-]?total|total|receipt|sales tax|tax|cashier|tendered|change due|gratuity|amount paid|payment|balance due|tip|amount|approv(?:al|ed)|auth(?:orization)? code|visa|mastercard|amex|discover|server|table|guests?)\b/gi) || [];
  return money && (new Set(markers.map(word => word.toLowerCase())).size >= 2 ||
    /\b(grand total|amount paid|total due|sales receipt)\b/i.test(text)) ? 'receipt' : null;
}
export const receiptText = (text: string) => printedCapture(text) === 'receipt';

type LocalTextDetector = new () => { detect(canvas: HTMLCanvasElement): Promise<Array<{ rawValue: string }>> };
export async function classifyCapture(file: File, signal: AbortSignal, printOnly = false): Promise<CaptureKind | 'package'> {
  const image = new Image(), url = URL.createObjectURL(file);
  try {
    image.src = url; await image.decode(); signal.throwIfAborted();
    const width = image.naturalWidth, height = image.naturalHeight;
    if (!width || !height || width * height > 64_000_000) return 'other';
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1500 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return 'other';
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const Detector = (window as Window & { TextDetector?: LocalTextDetector }).TextDetector;
    if (Detector) {
      try {
        const blocks = await new Detector().detect(canvas);
        signal.throwIfAborted();
        const printed = printedCapture(blocks.map(block => block.rawValue).join('\n'));
        if (printed) return printed;
      } catch { signal.throwIfAborted(); }
    }
    // A flat frame has no usable visual signal. A light paper-like frame can go
    // straight to text recognition without loading the separate visual models.
    const edge = 160;
    const sample = document.createElement('canvas'); sample.width = sample.height = edge;
    const probe = sample.getContext('2d');
    probe?.drawImage(canvas, 0, 0, edge, edge);
    const pixels = probe?.getImageData(0, 0, edge, edge).data;
    // A small white panel on a dark chip bag can be a fraction of the frame.
    // Repeated white-to-dark runs across several rows warrant local OCR before
    // the visual model. Only legible words can actually suggest a food label.
    let light = 0, min = 255, max = 0, textRows = 0, transitions = 0, white = false;
    if (pixels) for (let i = 0; i < pixels.length; i += 4) {
      if (i % (4 * edge) === 0) { transitions = 0; white = false; }
      const r = pixels[i], g = pixels[i+1], b = pixels[i+2], y = (r+2*g+b)/4;
      min = Math.min(min,y); max = Math.max(max,y);
      if (white && y < 135 && ++transitions === 5) textRows++;
      white = y > 170 && Math.max(r,g,b)-Math.min(r,g,b) < 40;
      if (white) light++;
    }
    if (pixels && max-min < 20) return 'other';
    async function readPrint() {
      try {
        const { readCaptureText } = await import('./captureOCR'); signal.throwIfAborted();
        return printedCapture(await readCaptureText(canvas, signal));
      } catch { signal.throwIfAborted(); return null; }
    }
    const paperLike = light > edge * edge * .6 || (light > edge * edge * .03 && textRows >= 4);
    if (paperLike) {
      const printed = await readPrint();
      if (printed) return printed;
    }
    if (printOnly) return 'other';
    try {
      const small = document.createElement('canvas'); small.width = small.height = 224;
      const side = Math.min(width, height);
      small.getContext('2d')?.drawImage(image, (width-side)/2, (height-side)/2, side, side, 0, 0, 224, 224);
      const classifier = await loadLooker(); signal.throwIfAborted();
      const scene = classifier.look(small, small).guess?.scene;
      if (scene === 'person') return 'other';
      if (scene === 'food' || scene === 'drink' || scene === 'coffee' || scene === 'booze') return 'meal';
    } catch { signal.throwIfAborted(); }
    return (!paperLike && await readPrint()) || 'other';
  } finally { URL.revokeObjectURL(url); }
}
