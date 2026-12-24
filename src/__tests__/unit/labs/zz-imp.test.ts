import { it, beforeEach } from 'vitest';
import { readFileSync, appendFileSync, writeFileSync } from 'fs';
import { importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';
beforeEach(() => restoreProductionDefaults());
it('x', async () => {
  writeFileSync('/tmp/q.txt', '');
  const { deviceInstances } = await importTopology(JSON.parse(readFileSync(process.env.LAB!, 'utf8')));
  const lab = JSON.parse(readFileSync(process.env.LAB!, 'utf8')) as { devices: { id: string; name: string }[] };
  const at = lab.devices.findIndex((d) => d.name === process.env.HOSTX);
  const pc = [...deviceInstances.values()][at] as unknown as { executeCommand(c: string): Promise<string> };
  for (const c of JSON.parse(readFileSync('/tmp/c.json', 'utf8'))) appendFileSync('/tmp/q.txt', `$ ${c}\n${await pc.executeCommand(c)}\n`);
}, 100000);
