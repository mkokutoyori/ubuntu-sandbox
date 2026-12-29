/*
 * `tar czf - DIR | tar tzf -` answered "This does not look like a tar archive": the archive written to the standard
 * output was treated as text and received a final newline, after which the gzip member no longer decoded. The gzip
 * header also carried the name "-" and a date, where GNU tar hands the stream to `gzip`, which knows neither.
 *
 * Measured with the sources of the commit before: 3 of the 4 cases fall. The listing on the terminal is the witness.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let machine: LinuxServer;
const ask = async (line: string): Promise<string> => (await machine.executeCommand(line)).trimEnd();

beforeAll(async () => {
  machine = new LinuxServer('linux-server', 'S', 0, 0);
  machine.powerOn();
  await ask("mkdir -p /tmp/w/d; echo salut > /tmp/w/d/a; printf '\\x00\\xff\\x80' > /tmp/w/d/b; printf nu > /tmp/w/d/c");
});

describe('an archive through a pipe', () => {
  it('witness: a listing ends its lines', async () => {
    expect(await ask('cd /tmp/w; tar cf x.tar d; tar tf x.tar | wc -l')).toBe('4');
  });
  it('is read back, compressed, by tar and through base64', async () => {
    expect(await ask('cd /tmp/w; tar czf - d | tar tzf -')).toBe('d/\nd/a\nd/b\nd/c');
    expect(await ask('cd /tmp/w; mkdir -p r; tar czf - d | base64 | base64 -d | tar xzf - -C r; cmp d/b r/d/b && echo same')).toBe('same');
  });
  it('has the header of a gzip that reads a pipe', async () => {
    expect(await ask('cd /tmp/w; tar czf - d | xxd -l 10 -p')).toBe('1f8b0800000000000003');
    expect(await ask('cd /tmp/w; tar czf - d | file -')).toBe('/dev/stdin: gzip compressed data, from Unix');
  });
  it('-O writes the bytes of the member and nothing more', async () => {
    expect(await ask('cd /tmp/w; tar cf x.tar d; tar xOf x.tar d/c | wc -c')).toBe('2');
  });
});
