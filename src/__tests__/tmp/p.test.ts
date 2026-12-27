import { it } from 'vitest';
import '@/network/devices/LinuxServer';
import { PACKAGE_DB } from '@/network/devices/linux/packages/PackageDatabase';
import { packagePaths } from '@/network/devices/linux/packages/PackageInfo';
it('x',()=>{ require('fs').writeFileSync('/tmp/pk', PACKAGE_DB.filter(p=>!p.installed && p.absentFromImage!==true).map(p=>p.name+':'+packagePaths(p).length).join(' ')); });
