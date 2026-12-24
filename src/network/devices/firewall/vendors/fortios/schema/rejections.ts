import { parseAuthorizedKeysLine } from '../../../../../protocols/ssh/SshPureUtils';
import type { FortiObjectView, FortiRejection, FortiSchemaEnvironment } from './types';
import { isMulticastIpv4, isValidIPv4, isValidIPv6 } from '../../../../../core/ip';

const HOSTNAME_LABEL = /^[A-Za-z0-9]([A-Za-z0-9_-]*[A-Za-z0-9])?$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validDomain(value: string): boolean {
  if (value.length === 0 || value.length > 253) return false;
  return value.split('.').every(label => HOSTNAME_LABEL.test(label));
}

export function invalidFqdn(value: string): FortiRejection | null {
  if (validDomain(value) || value.includes('*')) return null;
  return { lines: ['domain name is not valid.', `node_check_object fail! for fqdn ${value}`], code: -651 };
}

export function invalidDnsDomain(value: string): FortiRejection | null {
  if (validDomain(value)) return null;
  return { lines: [`${value}, is not a valid domain name.`, `node_check_object fail! for domain ${value}`], code: -651 };
}

export function invalidEmail(attribute: string): (value: string) => FortiRejection | null {
  return (value) => {
    if (EMAIL.test(value)) return null;
    return { lines: [`${value} is not a valid email address.`, `node_check_object fail! for ${attribute} ${value}`], code: -61 };
  };
}

export function invalidGateway(value: string): FortiRejection | null {
  if (isValidIPv4(value)) return null;
  return { lines: [`node_check_object fail! for gateway ${value}`], code: -8 };
}

export function outsideVlanRange(value: string): FortiRejection | null {
  const number = Number(value);
  if (Number.isInteger(number) && number >= 1 && number <= 4094) return null;
  return { lines: [`node_check_object fail! for vlanid ${value}`], code: -158 };
}

const VLAN_PARENT_MTU_CEILING = 1500;

export function invalidMtu(value: string, object?: FortiObjectView): FortiRejection | null {
  if (object?.effective('type')[0] === 'vlan') {
    const vlanMtu = Number(value);
    if (Number.isInteger(vlanMtu) && vlanMtu >= 68 && vlanMtu <= VLAN_PARENT_MTU_CEILING) return null;
    return {
      lines: [`MTU size not valid. Should be in the range of 68 - ${VLAN_PARENT_MTU_CEILING}.`, `node_check_object fail! for mtu ${value}`],
      code: -2,
    };
  }
  if (object?.effective('mode')[0] !== 'dhcp') return null;
  const number = Number(value);
  if (Number.isInteger(number) && number >= 576 && number <= 65535) return null;
  return {
    lines: ['MTU size not valid. Should be in the range of 576 - 65535 in DHCP mode.', `node_check_object fail! for mtu ${value}`],
    code: -2,
  };
}

export function invalidMappedRange(value: string): FortiRejection | null {
  const parts = value.split('-');
  if (parts.length <= 2 && parts.every(isValidIPv4)) return null;
  return { lines: [`node_check_object fail! for range ${value}`], code: -45 };
}

export function invalidPortRange(attribute: string): (value: string) => FortiRejection | null {
  return (value) => {
    const match = /^(\d+)(?:-(\d+))?$/.exec(value);
    const low = match === null ? Number.NaN : Number(match[1]);
    const high = match?.[2] === undefined ? low : Number(match[2]);
    if (low >= 1 && high <= 65535 && low <= high) return null;
    return {
      lines: [
        'The port value should be in the range of 1-65535. Or the ending port value should be greater than the starting port value.',
        `node_check_object fail! for ${attribute} ${value}`,
      ],
      code: -650,
    };
  };
}

const MINIMUM_PRESHARED_KEY_LENGTH = 6;

export function shortPresharedKey(attribute: string): (value: string) => FortiRejection | null {
  return (value) => {
    if (value.length >= MINIMUM_PRESHARED_KEY_LENGTH) return null;
    return {
      lines: [`Minimum ${attribute} length is ${MINIMUM_PRESHARED_KEY_LENGTH}.`, `node_check_object fail! for ${attribute} ${value}`],
      code: -651,
    };
  };
}

export function emptyPresharedKey(attribute: string): string {
  return `Minimum ${attribute} length is ${MINIMUM_PRESHARED_KEY_LENGTH}.\nnode_check_object fail! for ${attribute} is empty.\nAttribute '${attribute}' value '<empty>' checking fail -56`;
}

export function invalidServiceRange(attribute: string): (value: string) => FortiRejection | null {
  const part = /^(\d+)(?:-(\d+))?$/;
  return (value) => {
    const failure = (code: number): FortiRejection => ({ lines: [`node_check_object fail! for ${attribute} ${value}`], code });
    for (const side of value.split(':')) {
      const match = part.exec(side);
      if (match === null) return failure(-651);
      const low = Number(match[1]);
      const high = match[2] === undefined ? low : Number(match[2]);
      if (low > 65535 || high > 65535) return failure(-651);
      if (low > high) return failure(-650);
    }
    return null;
  };
}

export function invalidAddressKey(keyName: string, text: string, code: number, allowIpv6: boolean): (key: string) => FortiRejection | null {
  return (key) => {
    if (isValidIPv4(key) || (allowIpv6 && isValidIPv6(key))) return null;
    return { lines: [text, `node_check_object fail! for ${keyName} ${key}`], code };
  };
}

export function invalidAddressValue(name: string): (value: string) => FortiRejection | null {
  return (value) => {
    if (isValidIPv4(value)) return null;
    return { lines: ['Invalid ip address', `node_check_object fail! for ${name} ${value}`], code: -8 };
  };
}

const WELL_KNOWN_COMMUNITIES: readonly string[] = ['internet', 'local-AS', 'no-advertise', 'no-export'];
const COMMUNITY_PAIR = /^\d{1,5}:\d{1,5}$/;

export function invalidCommunity(value: string): FortiRejection | null {
  if (WELL_KNOWN_COMMUNITIES.includes(value) || COMMUNITY_PAIR.test(value)) return null;
  return { lines: ['Invalid or incomplete community string', `node_check_object fail! for match ${value}`], code: -651 };
}

const CLOCK_TOKEN = /^\d{1,2}:\d{1,2}$/;

export function invalidClock(name: string, announced: boolean): (value: string) => FortiRejection | null {
  return (value) => {
    if (!CLOCK_TOKEN.test(value)) return null;
    const [hours, minutes] = value.split(':').map(Number);
    if (hours <= 23 && minutes <= 59) return null;
    const check = `node_check_object fail! for ${name} ${value}`;
    return { lines: announced ? ['Invalid time value', check] : [check], code: -651 };
  };
}

export function unassignableAddress(name: string): (value: string) => FortiRejection | null {
  return value => (isValidIPv4(value) ? null
    : { lines: ['The IP address is not assignable.', `node_check_object fail! for ${name} ${value}`], code: -8 });
}

export function invalidBase64Data(value: string): FortiRejection | null {
  if (value === '') return null;
  if (value.length % 4 !== 0) {
    return { lines: ['Error: Invalid Base64 data (data length not a multiple of 4).', `node_check_object fail! for image-base64 ${value}`], code: -50 };
  }
  return /^[A-Za-z0-9+/]*={0,2}$/.test(value) ? null
    : { lines: ['Error: Invalid Base64 data.', `node_check_object fail! for image-base64 ${value}`], code: -50 };
}

export function hexByteValue(value: string): number | null {
  if (/^0x[0-9a-f]{1,2}$/i.test(value)) return Number.parseInt(value.slice(2), 16);
  return /^\d{1,3}$/.test(value) && Number(value) <= 255 ? Number(value) : null;
}

export function invalidHexByte(name: string): (value: string) => FortiRejection | null {
  return value => (hexByteValue(value) !== null ? null : {
    lines: [`value '${value}' is out of range, please enter a value between 0x00 and 0xFF`, `node_check_object fail! for ${name} ${value}`],
    code: -651,
  });
}

export function invalidEmailAddress(value: string): FortiRejection | null {
  return value === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value) ? null
    : { lines: [`${value} is not a valid email address.`, `node_check_object fail! for email ${value}`], code: -61 };
}

export function invalidIpv4Subnet(value: string): FortiRejection | null {
  const [address, length, extra] = value.split('/');
  const valid = extra === undefined && isValidIPv4(address) && length !== undefined
    && ((/^\d+$/.test(length) && Number(length) <= 32) || isValidIPv4(length));
  return valid ? null : { lines: [`node_check_object fail! for subnet ${value}`], code: -45 };
}

export function invalidAddr6Prefix(value: string): FortiRejection | null {
  return invalidIpv6Prefix(value) === null ? null
    : { lines: ['invalid IPv6 address', `node_check_object fail! for addr6 ${value}`], code: -8 };
}

export function unsupportedMacAddress(value: string): FortiRejection | null {
  return invalidMacAddress(value) === null ? null
    : { lines: ['Invalid or Not supported MAC address format.'], code: -651, bare: true };
}

export function invalidIpv6Prefix(value: string): FortiRejection | null {
  const [address, length, extra] = value.split('/');
  const bits = length === undefined ? 0 : Number(length);
  const valid = extra === undefined && isValidIPv6(address)
    && (length === undefined || (/^\d+$/.test(length) && bits <= 128));
  return valid ? null : { lines: ['invalid ipv6 prefix'], code: -8 };
}

const UUID_TEXT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function invalidUuid(value: string): FortiRejection | null {
  return UUID_TEXT.test(value) ? null : { lines: [], code: -651, compact: true };
}

const MAXIMUM_VLAN_ID = 4094;

export function invalidVlanFilter(attribute: string): (value: string) => FortiRejection | null {
  return (value) => {
    const failure = (line: string): FortiRejection => ({ lines: [line, `node_check_object fail! for ${attribute} ${value}`], code: -651 });
    for (const token of value.split(',')) {
      if (!/^\d/.test(token)) return failure(`VLAN id must start with a digit, not ${token.charAt(0)}.`);
      const match = /^(\d+)(?:-(\d+))?$/.exec(token);
      if (match === null) return failure(`Invalid VLAN id ${token}.`);
      const low = Number(match[1]);
      const high = match[2] === undefined ? low : Number(match[2]);
      if (low < 1 || high > MAXIMUM_VLAN_ID || low > high) return failure(`Invalid VLAN id ${token}.`);
    }
    return null;
  };
}

export function invalidUnsignedInteger(value: string): FortiRejection | null {
  return /^\d+$/.test(value) ? null : { lines: [`invalid unsigned integer value: ${value}`], code: -651 };
}

export function invalidDomainSuffix(value: string): FortiRejection | null {
  return validDomain(value) ? null : { lines: [`Domain name, ${value}, is not a valid domain name.`], code: -651, bare: true };
}

export function nonMulticastGroup(value: string): FortiRejection | null {
  return isMulticastIpv4(value) ? null : { lines: ['ip address must be a multicast (Class D) ip'], code: -8 };
}

export function invalidIpv6Address(value: string): FortiRejection | null {
  return isValidIPv6(value) ? null : { lines: ['invalid ipv6 address'], code: -8 };
}

export function invalidIpv6Range(attribute: string, startLabel: string): (value: string) => FortiRejection | null {
  return (value) => {
    const parts = value.split('-');
    if (parts.length <= 2 && parts.every(isValidIPv6)) return null;
    return { lines: [`invalid ${startLabel}`, `node_check_object fail! for ${attribute} ${value}`], code: -651 };
  };
}

export function invalidIpv6SourceFilter(value: string): FortiRejection | null {
  if (invalidIpv6Prefix(value) === null) return null;
  return { lines: ['invalid start-external-IP', `node_check_object fail! for range ${value}`], code: -45 };
}

const AS_NUMBER_LIMIT = 4294967295;
const FORTI_INCOMPLETE = -160;

export function invalidAsNumber(value: string): FortiRejection | null {
  const number = Number(value);
  if (/^\d+$/.test(value) && number <= AS_NUMBER_LIMIT) return null;
  return { lines: ['The AS value must be <0-4294967295> or asdot/asdot+ format.'], code: FORTI_INCOMPLETE };
}

export function zeroRemoteAs(value: string): FortiRejection | null {
  if (value !== '0') return null;
  return { lines: ['The remote-as value cannot be 0.'], code: FORTI_INCOMPLETE };
}

const CAPTURE_QUOTA_MAX = 30108;
const MEMORY_LOG_MIN = 10485760;
const MEMORY_LOG_MAX = 104532992;
const UINT32_MAX = 4294967295;

function integerRejection(value: string, text: string, name: string, code: number): FortiRejection {
  return { lines: [text, `node_check_object fail! for ${name} ${value}`], code };
}

export function invalidCaptureSize(value: string): FortiRejection | null {
  if (!/^\d+$/.test(value)) return integerRejection(value, `Invalid value ${value}`, 'max-policy-packet-capture-size', -651);
  if (Number(value) > CAPTURE_QUOTA_MAX) {
    return integerRejection(value, `invalid quota-number, range: 1 - ${CAPTURE_QUOTA_MAX}`, 'max-policy-packet-capture-size', -651);
  }
  return null;
}

export function invalidMemoryLogSize(value: string): FortiRejection | null {
  if (/^\d+$/.test(value) && Number(value) <= UINT32_MAX) return null;
  return integerRejection(value, `invalid input. (min:${MEMORY_LOG_MIN}, max:${MEMORY_LOG_MAX})`, 'max-size', -651);
}

export function invalidSessionTtl(value: string): FortiRejection | null {
  if (/^\d+$/.test(value)) return null;
  return integerRejection(value, 'The value must be between 300 and 2764800', 'session-ttl', -2);
}

export function addressOwnedByInterface(
  describe: (value: string) => Pick<FortiRejection, 'lines' | 'code'> & Partial<FortiRejection>,
): (value: string, object?: unknown, environment?: FortiSchemaEnvironment) => FortiRejection | null {
  return (value, _object, environment) => {
    if (!isValidIPv4(value) || value === '0.0.0.0' || environment?.interfaceAddresses === undefined) return null;
    return environment.interfaceAddresses().includes(value) ? null : describe(value);
  };
}

export function interfaceNotAddressedByProtocol(
  value: string, _object?: unknown, environment?: FortiSchemaEnvironment,
): FortiRejection | null {
  const mode = environment?.setting(`system interface/${value}`, 'mode')[0] ?? 'static';
  return mode === 'dhcp' || mode === 'pppoe' ? { lines: ['entry not found in datasource'], code: -3 } : null;
}

export function interfaceWithoutAddress(
  value: string, _object?: unknown, environment?: FortiSchemaEnvironment,
): FortiRejection | null {
  if (environment === undefined) return null;
  const path = `system interface/${value}`;
  const address = environment.setting(path, 'ip')[0] ?? '';
  const mode = environment.setting(path, 'mode')[0] ?? 'static';
  const addressed = (address !== '' && address !== '0.0.0.0') || mode === 'dhcp' || mode === 'pppoe';
  return addressed ? { lines: ['entry not found in datasource'], code: -3 } : null;
}

export function sourceAddressOnInterface(
  name = 'source-ip',
): (value: string, object?: unknown, environment?: FortiSchemaEnvironment) => FortiRejection | null {
  const owned = addressOwnedByInterface(address => ({
    lines: [`${address} does not match any interface ip in vdom root.`, `node_check_object fail! for ${name} ${address}`], code: -8,
  }));
  return (value, object, environment) => nodeCheckedAddress(name)(value) ?? owned(value, object, environment);
}

export function nodeCheckedAddress(name: string): (value: string) => FortiRejection | null {
  return (value) => (isValidIPv4(value) ? null
    : { lines: [`node_check_object fail! for ${name} ${value}`], code: -8 });
}

export function invalidGatewayAddress(name: string): (value: string) => FortiRejection | null {
  return (value) => (isValidIPv4(value) ? null
    : { lines: ['invalid gateway address!', `node_check_object fail! for ${name} ${value}`], code: -61 });
}

export function invalidLeaseTime(value: string): FortiRejection | null {
  if (!/^\d+$/.test(value)) return null;
  const seconds = Number(value);
  if (seconds === 0 || (seconds >= 300 && seconds <= 8640000)) return null;
  return { lines: [`The lease-time value ${value} must be in the range of 300-8640000 or =0.`], code: -61 };
}

export function invalidMacAddress(value: string): FortiRejection | null {
  return /^[0-9a-fA-F]{12}$/.test(value.replace(/[:.-]/g, '')) && /^[0-9a-fA-F:.-]+$/.test(value) ? null
    : { lines: ['invalid format of mac address'], code: -33 };
}

export function invalidSshPublicKey(attribute: string): (value: string) => FortiRejection | null {
  return (value) => (value === '' || parseAuthorizedKeysLine(value) !== null ? null
    : { lines: ['SSH key is invalid.', 'Invalid SSH public key.', `node_check_object fail! for ${attribute} ${value}`], code: -651 });
}

export function invalidHostname(value: string): FortiRejection | null {
  if (value === '') return { lines: ['Hostname value cannot be empty!', 'node_check_object fail! for hostname is empty.'], code: -56 };
  if (/^[A-Za-z0-9_-]+$/.test(value) || value.includes('$')) return null;
  return {
    lines: ['The legal characters are numbers(0-9), letters(A-Z, a-z) and special characters - and _.', `node_check_object fail! for hostname ${value}`],
    code: -651,
  };
}

export function unusableCommunityName(value: string, object?: FortiObjectView, environment?: FortiSchemaEnvironment): FortiRejection | null {
  if (value === '') return { lines: ['community name can not be empty', 'node_check_object fail! for name is empty.'], code: -56 };
  const twin = (environment?.keysHolding?.('system snmp community', 'name', value) ?? []).some(key => key !== object?.key);
  return twin ? { lines: ['this community name already exists', `node_check_object fail! for name ${value}`], code: -5 } : null;
}

export function invalidBindingMac(value: string): FortiRejection | null {
  return /^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/.test(value) ? null
    : { lines: ['Invalid mac address', `node_check_object fail! for mac ${value}`], code: -651 };
}

export function invalidIpMaskPair(value: string): FortiRejection | null {
  return isValidIPv4(value) ? null : { lines: ['must use [ip mask] pairs'], code: 3, bare: true };
}

const HOLD_TIME = /^(?:([0-7])d)?(?:([01]?\d|2[0-3])h)?$/;

export function signatureHoldHours(value: string): number {
  const match = HOLD_TIME.exec(value);
  if (match === null || (match[1] === undefined && match[2] === undefined)) return 0;
  return Number(match[1] ?? 0) * 24 + Number(match[2] ?? 0);
}

export function invalidSignatureHoldTime(value: string): FortiRejection | null {
  const match = HOLD_TIME.exec(value);
  const valid = match !== null && (match[1] !== undefined || match[2] !== undefined)
    && signatureHoldHours(value) <= 168;
  return valid ? null : {
    lines: ['The value is invalid. Format <#d##h> (day range: 0 - 7, hour range: 0 - 23, max hold time: 7d0h, default hold time: 0d0h).'],
    code: -651, inline: true,
  };
}

export function invalidQuarantineExpiry(value: string): FortiRejection | null {
  return /^(?=\d)(\d+d)?(\d+h)?(\d+m)?$/.test(value) ? null
    : { lines: [`node_check_object fail! for quarantine-expiry ${value}`], code: -61 };
}

export function invalidDscp(name: string): (value: string) => FortiRejection | null {
  return value => (/^[01]{6}$/.test(value) ? null
    : { lines: ['code value out of range!', `node_check_object fail! for ${name} ${value}`], code: -61 });
}

export function outsideHoldtime(value: string): FortiRejection | null {
  if (!/^\d+$/.test(value)) return null;
  const seconds = Number(value);
  return seconds === 0 || (seconds >= 3 && seconds <= 65535) ? null
    : { lines: [`The holdtime-timer value ${value} must be in the range of 3-65535 or =0.`], code: -61 };
}

const INTERFACE_GROUPING_TABLES = [' system.zone:', ' system.sdwan.members:'];

export function interfaceHeldByGroup(value: string, _object?: FortiObjectView, environment?: FortiSchemaEnvironment): FortiRejection | null {
  const holders = environment?.referenceHolders?.(['system', 'interface'], value, ['system zone', 'system sdwan']) ?? [];
  return holders.some(line => INTERFACE_GROUPING_TABLES.some(table => line.includes(table)))
    ? { lines: [`node_check_object fail! for name ${value}`], code: -651 } : null;
}

export function nameAlreadyUsed(path: string): (value: string, object?: FortiObjectView, environment?: FortiSchemaEnvironment) => FortiRejection | null {
  return (value, object, environment) => {
    const holder = (environment?.keysHolding?.(path, 'name', value) ?? []).find(key => key !== object?.key);
    return holder === undefined ? null
      : { lines: [`'${value}' is already used by ${path.split(' ').join('.')} '${holder}'`, `node_check_object fail! for name ${value}`], code: -651 };
  };
}

export function addressedAggregateMember(value: string, _object?: FortiObjectView, environment?: FortiSchemaEnvironment): FortiRejection | null {
  const held = environment?.setting(`system interface/${value}`, 'ip')[0] ?? '0.0.0.0';
  const mode = environment?.setting(`system interface/${value}`, 'mode')[0] ?? 'static';
  return held === '0.0.0.0' && mode === 'static' ? null
    : { lines: [`node_check_object fail! for interface-name ${value}`], code: -651 };
}
