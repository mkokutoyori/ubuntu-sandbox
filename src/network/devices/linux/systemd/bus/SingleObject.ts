import type { BusInterface, BusService } from './BusObject';
import type { BusVtable } from './BusVtable';

export function singleObject(name: string, vtable: BusVtable, read: BusInterface['read'], methods: BusInterface['methods'], interfaceName = name): BusService {
  const path = `/${name.replace(/\./g, '/')}`;
  return { name, paths: () => [path], interfacesAt: (asked) => (asked === path ? [{ name: interfaceName, vtable, read, methods }] : null) };
}
