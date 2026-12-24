import type { FortiAttributeSpec, FortiObjectView } from './types';

type Shown = (object: FortiObjectView) => boolean;

const is = (name: string, value: string): Shown => object => object.effective(name)[0] === value;
const not = (shown: Shown): Shown => object => !shown(object);
const both = (...tests: readonly Shown[]): Shown => object => tests.every(test => test(object));
const either = (...tests: readonly Shown[]): Shown => object => tests.some(test => test(object));

const always: Shown = () => true;
const accepts = is('action', 'accept');
const denies = not(accepts);
const central: Shown = object => object.setting('system settings', 'central-nat')[0] === 'enable';
const ownsNat = not(central);
const translates = both(ownsNat, is('nat', 'enable'));
const toIpv4 = is('nat64', 'enable');
const toIpv6 = is('nat46', 'enable');
const crosses = either(toIpv4, toIpv6);
const ipv6: Shown = object => object.effective('srcaddr6').length > 0 || object.effective('dstaddr6').length > 0;
const configured: Shown = object => object.effective('srcintf').length > 0;
const pooled = both(accepts, ownsNat, either(translates, crosses));
const inspects = both(accepts, is('utm-status', 'enable'));
const proxies = both(inspects, is('inspection-mode', 'proxy'));
const byService = is('internet-service', 'enable');
const byAddress = not(byService);
const expires = is('policy-expiry', 'enable');
const matchesTos: Shown = object => !['', '0x00'].includes(object.effective('tos-mask')[0] ?? '');
const asksIdentity = both(accepts, is('disclaimer', 'enable'));

interface ViewLine { readonly name: string; readonly shown: Shown; readonly blank?: string; readonly blankUntilSet?: boolean }

const line = (names: string, shown: Shown = always): readonly ViewLine[] => names.split(' ').map(name => ({ name, shown }));
const valued = (name: string, blank: string, shown: Shown = always): ViewLine => ({ name, shown, blank });

const POLICY_GET_VIEW: readonly ViewLine[] = [
  ...line('policyid status name uuid srcintf dstintf action'),
  ...line('nat64', both(accepts, not(translates), not(toIpv6))),
  ...line('nat46', both(accepts, not(translates), not(toIpv4))),
  ...line('ztna-status srcaddr'), ...line('dstaddr', byAddress), ...line('srcaddr6 dstaddr6 internet-service'),
  ...line('internet-service-name internet-service-group internet-service-custom network-service-dynamic', byService),
  ...line('internet-service-custom-group', byService),
  ...line('internet-service-src'), ...line('reputation-minimum', not(toIpv6)),
  ...line('src-vendor-mac internet-service6 internet-service6-src'), ...line('reputation-minimum6', not(toIpv4)),
  ...line('rtp-nat'), { name: 'schedule', shown: always, blankUntilSet: true }, ...line('schedule-timeout policy-expiry'), valued('policy-expiry-date', '0000-00-00 00:00:00', expires),
  ...line('service', byAddress), valued('tos-mask', '0x00'), valued('tos', '0x00', matchesTos), ...line('tos-negate', matchesTos),
  ...line('anti-replay'), ...line('dynamic-shaping passive-wan-health-measurement app-monitor utm-status inspection-mode', accepts),
  ...line('http-policy-redirect ssh-policy-redirect webproxy-profile', proxies), ...line('profile-type', inspects),
  valued('profile-protocol-options', 'default', accepts), valued('ssl-ssh-profile', 'no-inspection', accepts),
  ...line('av-profile webfilter-profile dnsfilter-profile emailfilter-profile dlp-profile file-filter-profile ips-sensor', inspects),
  ...line('application-list voip-profile ips-voip-filter sctp-filter-profile diameter-filter-profile virtual-patch-profile', inspects),
  ...line('icap-profile videofilter-profile waf-profile ssh-filter-profile casb-profile', proxies),
  ...line('logtraffic logtraffic-start'), ...line('log-http-transaction', proxies), ...line('capture-packet auto-asic-offload', accepts),
  ...line('wanopt webcache webproxy-forward-server', proxies), ...line('nat', both(accepts, ownsNat, not(crosses))),
  ...line('pcp-outbound', both(accepts, either(central, translates))), ...line('pcp-inbound', both(accepts, either(central, not(toIpv6)))),
  ...line('permit-any-host permit-stun-host', both(accepts, either(central, translates, crosses))), ...line('fixedport', both(accepts, translates)),
  ...line('port-preserve ippool', pooled),
  ...line('poolname', both(pooled, is('ippool', 'enable'), either(toIpv4, not(ipv6)))),
  ...line('poolname6', both(pooled, is('ippool', 'enable'), either(toIpv6, both(ipv6, not(toIpv4))))),
  ...line('session-ttl vlan-cos-fwd vlan-cos-rev fec'), ...line('wccp', both(not(ipv6), not(crosses))),
  ...line('groups users fsso-groups'), ...line('disclaimer email-collect', accepts), ...line('natip'), ...line('match-vip', denies), ...line('match-vip-only', both(accepts, central)),
  ...line('diffserv-copy diffserv-forward diffserv-reverse', accepts),
  valued('diffservcode-forward', '000000', both(accepts, is('diffserv-forward', 'enable'))),
  valued('diffservcode-rev', '000000', both(accepts, is('diffserv-reverse', 'enable'))),
  ...line('tcp-mss-sender tcp-mss-receiver comments'), ...line('auth-cert auth-redirect-addr', asksIdentity),
  ...line('block-notification custom-log-fields replacemsg-override-group srcaddr-negate srcaddr6-negate'),
  ...line('dstaddr-negate', byAddress), ...line('dstaddr6-negate'), ...line('internet-service-negate', byService), ...line('service-negate', byAddress),
  ...line('timeout-send-rst', accepts), ...line('captive-portal-exempt dsri radius-mac-auth-bypass radius-ip-auth-bypass'),
  ...line('delay-tcp-npu-session vlan-filter'), ...line('sgt-check', both(denies, not(configured))), ...line('send-deny-packet', denies),
  ...line('traffic-shaper traffic-shaper-reverse per-ip-shaper', accepts), ...line('redirect-url', asksIdentity),
];

const VIEW_BY_NAME = new Map(POLICY_GET_VIEW.map(entry => [entry.name, entry]));

export const POLICY_GET_ORDER: readonly string[] = POLICY_GET_VIEW.map(entry => entry.name);

export function withPolicyGetView(attribute: FortiAttributeSpec): FortiAttributeSpec {
  const entry = VIEW_BY_NAME.get(attribute.name);
  if (entry === undefined) return { ...attribute, shownInGetWhen: () => false };
  const { blank, shown, blankUntilSet } = entry;
  return {
    ...attribute, shownInGetWhen: shown, blankInGetUntilSet: blankUntilSet === true,
    ...(blank === undefined ? {} : { getDisplayAll: (values: readonly string[]) => (values.join(' ') === '' ? blank : values.join(' ')) }),
  };
}
