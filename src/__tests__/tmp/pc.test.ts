import { it } from 'vitest';
import { appendFileSync } from 'fs';
import { PACKAGE_DB } from '@/network/devices/linux/packages/PackageDatabase';
import { packagePaths } from '@/network/devices/linux/packages/PackageInfo';
import { packageContents } from '@/network/devices/linux/packages/PackageContents';
it('x', () => {
  const owner = new Map<string,string>();
  for (const e of PACKAGE_DB) for (const p of packageContents(e.name) ?? []) if (!/^\/(etc|usr|bin|sbin|lib|var)(\/[a-z0-9.-]+)?$/.test(p) || /bin\//.test(p)) owner.set(p, `${owner.get(p) ?? ''} ${e.name}`);
  for (const e of PACKAGE_DB) {
    const c = new Set(packageContents(e.name) ?? []);
    if (c.size === 0) appendFileSync(process.env.OUTF!, `${e.name}: NONE\n`);
    const extra = packagePaths(e).filter((p) => !c.has(p));
    if (extra.length) appendFileSync(process.env.OUTF!, `${e.name}: ${extra.map((p) => `${p}[${owner.get(p) ?? owner.get(p.replace(/^\/usr\//,'/')) ?? owner.get('/usr'+p) ?? ''}]`).join(' ')}\n`);
  }
});
