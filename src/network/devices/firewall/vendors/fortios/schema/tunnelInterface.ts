import type { FortiDerivedEntry, FortiObjectView } from './types';

export type AttachedInterfaceType = 'tunnel' | 'vxlan' | 'switch' | 'vdom-link';

export function attachedInterface(name: string, type: AttachedInterfaceType, parent?: string): FortiDerivedEntry {
  return {
    path: ['system', 'interface'], key: name, inCurrentVdom: true, followsOwner: true,
    values: { type: [type], ...(parent === undefined || parent === '' ? {} : { interface: [parent] }) },
  };
}

export function tunnelInterface(object: FortiObjectView): readonly FortiDerivedEntry[] {
  return [attachedInterface(object.key, 'tunnel', object.effective('interface')[0])];
}
