// Moving a save to a phone, where the extension can't run. A save code is the save JSON, deflated and written in
// URL-safe base64 behind a tag: about a quarter of the size, and safe to send through notes, chat or mail.
// Nothing leaves this browser except through your own clipboard.

const TAG = 'CATCH1:';

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The save JSON as a save code. */
export async function toSaveCode(json: string): Promise<string> {
  return TAG + toBase64Url(await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw')));
}

/** Save JSON from what was pasted: a save code, or the JSON itself. */
export async function fromPasted(text: string): Promise<string> {
  const t = text.trim();
  const at = t.indexOf(TAG);
  if (at < 0) return t;
  // Chat apps and notes may wrap a long line: drop any whitespace inside the code.
  const body = t.slice(at + TAG.length).replace(/\s+/g, '');
  try {
    return new TextDecoder().decode(await pipe(fromBase64Url(body), new DecompressionStream('deflate-raw')));
  } catch {
    throw new Error('This save code is cut short or damaged. Copy it again, all of it.');
  }
}

/**
 * Copies text that is still being made. Safari only lets a page write to the clipboard during the tap itself, so the
 * clipboard is opened right away with a pending item and filled when the text is ready.
 */
export async function copyLater(text: Promise<string>): Promise<void> {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      const blob = text.then((t) => new Blob([t], { type: 'text/plain' }));
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
      return;
    } catch {
      /* this browser wants plain text: below */
    }
  }
  await navigator.clipboard.writeText(await text);
}
