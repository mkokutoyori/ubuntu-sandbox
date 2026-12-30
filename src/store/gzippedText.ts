import { base64ToBytes } from '@/crypto/encoding';
import { StreamingAside } from './StreamingAside';
import { through } from './streamed';

export async function gzippedText(text: string): Promise<string> {
  const aside = await StreamingAside.answering(1);
  try {
    return (await aside.saved({ form: 'gzip', content: text })).content;
  } finally {
    aside.close();
  }
}

export async function gunzippedText(packed: string): Promise<string> {
  return new TextDecoder().decode(await through(base64ToBytes(packed), new DecompressionStream('gzip')));
}
