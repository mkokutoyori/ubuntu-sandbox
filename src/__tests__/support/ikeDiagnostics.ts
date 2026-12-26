import type { IPSecEngine } from '@/network/ipsec/IPSecEngine';

interface IpsecRouter {
  _getIPSecEngineInternal(): IPSecEngine | null;
}

export function ikeFailures(router: IpsecRouter): string {
  return (router._getIPSecEngineInternal()?.ikeSecurityAssociations() ?? [])
    .flatMap((sa) => (sa.failureReason === undefined ? [] : [sa.failureReason]))
    .join('\n');
}
