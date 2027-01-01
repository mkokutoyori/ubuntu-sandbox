import type { CommandSpec } from '../../CommandTable';
import { asaSpec, choice, number, rest, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaWebvpnHost {
  openGlobal(): string;
  closeGlobal(): string;
  enableOn(nameif: string | undefined, present: boolean): string;
  listeningPort(port: string | undefined): string;
  idleSeconds(seconds: string | undefined): string;
  clientImage(text: string, present: boolean): string;
  serveClient(on: boolean): string;
  listGroups(on: boolean): string;
  openAttributes(of: 'group-policy' | 'username'): string;
  closeAttributes(): string;
  clientMtu(bytes: string | undefined): string;
  clientSeconds(which: 'keepalive' | 'clientDpd' | 'gatewayDpd', text: string | undefined): string;
  groupName(kind: 'aliases' | 'urls', name: string, state: string | undefined, present: boolean): string;
  certificate(text: string, present: boolean): string;
  showImages(): string;
  showNames(kind: 'aliases' | 'urls', group: string | undefined): string;
}

const STATE = { ...choice([['disable', 'Disable without removing'], ['enable', 'Enable']], 'state'), optional: true };
const GROUP_NAMES = [['group-alias', 'aliases', 'Configure alternate name for the group'], ['group-url', 'urls', 'Configure URL for the group']] as const;
const CLIENT_SECONDS = [
  [['anyconnect', 'ssl', 'keepalive'], 'keepalive', 'Configure keepalive frequency, 15 to 600 seconds'],
  [['anyconnect', 'dpd-interval', 'client'], 'clientDpd', 'Dead peer detection by the client, 30 to 3600 seconds'],
  [['anyconnect', 'dpd-interval', 'gateway'], 'gatewayDpd', 'Dead peer detection by the ASA, 30 to 3600 seconds'],
] as const;

export function asaWebvpnFamily(host: () => AsaWebvpnHost): CommandSpec[] {
  const GLOBAL = ['config-webvpn'];
  const GROUP = ['config-group-webvpn', 'config-username-webvpn'];
  const kept = (spec: CommandSpec): CommandSpec => ({ ...spec, undoOmitsArguments: false }) as CommandSpec;
  return [
    asaSpec('webvpn', ['webvpn'], 'Configure the WebVPN service', ['config'], () => host().openGlobal(), () => host().closeGlobal()),
    asaSpec('webvpn-enable', ['enable', word('nameif', 'Name of the interface')], 'Enable WebVPN on the specified interface', GLOBAL, ({ nameif }) => host().enableOn(nameif, true), ({ nameif }) => host().enableOn(nameif, false)),
    asaSpec('webvpn-port', ['port', number('port', 'TCP port of the WebVPN service', [1, 65535])], 'WebVPN should listen for connections on the specified port', GLOBAL, ({ port }) => host().listeningPort(port), () => host().listeningPort(undefined)),
    asaSpec('webvpn-idle', ['default-idle-timeout', number('seconds', 'Default idle timeout in seconds', [60, 86400])], 'Specify the default idle timeout', GLOBAL,
      ({ seconds }) => host().idleSeconds(seconds), () => host().idleSeconds(undefined)),
    kept(asaSpec('webvpn-image', ['anyconnect', 'image', rest('image', 'Path of the package and its order')], 'Specify the AnyConnect client package', GLOBAL, ({ image }) => host().clientImage(image ?? '', true), ({ image }) => host().clientImage(image ?? '', false))),
    asaSpec('webvpn-client', ['anyconnect', 'enable'], 'Enable the AnyConnect client', GLOBAL, () => host().serveClient(true), () => host().serveClient(false)),
    asaSpec('webvpn-list', ['tunnel-group-list', 'enable'], 'Display the list of tunnel groups on the login page', GLOBAL, () => host().listGroups(true), () => host().listGroups(false)),
    ...(['group-policy', 'username'] as const).map((of) => asaSpec(`${of}-webvpn`, ['webvpn'], 'Configure the WebVPN attributes', [`config-${of}`], () => host().openAttributes(of), () => host().closeAttributes())),
    asaSpec('policy-mtu', ['anyconnect', 'mtu', number('bytes', 'MTU of the connection', [576, 1406])], 'Configure the MTU size for the AnyConnect client', GROUP, ({ bytes }) => host().clientMtu(bytes), () => host().clientMtu(undefined)),
    ...CLIENT_SECONDS.map(([path, which, description]) => asaSpec(`policy-${which}`, [...path, word('seconds', 'Seconds, or none')], description, GROUP,
      ({ seconds }) => host().clientSeconds(which, seconds), () => host().clientSeconds(which, undefined))),
    ...GROUP_NAMES.map(([keyword, kind, description]) => kept(asaSpec(`tunnel-${kind}`, [keyword, word('name', description), STATE], description, ['config-tunnel-webvpn'],
      ({ name, state }) => host().groupName(kind, name ?? '', state, true), ({ name, state }) => host().groupName(kind, name ?? '', state, false)))),
    kept(asaSpec('ssl-trust-point', ['ssl', 'trust-point', rest('trustpoint', 'Name of the trustpoint, then the interface')], 'Configure an SSL certificate trustpoint', ['config'],
      ({ trustpoint }) => host().certificate(trustpoint ?? '', true), ({ trustpoint }) => host().certificate(trustpoint ?? '', false))),
    asaSpec('show-webvpn-anyconnect', ['show', 'webvpn', 'anyconnect'], 'Show the installed AnyConnect images', ASA_ENABLED_MODES, () => host().showImages()),
    ...GROUP_NAMES.map(([keyword, kind, description]) => asaSpec(`show-webvpn-${kind}`, ['show', 'webvpn', keyword, word('group', 'Name of the tunnel group', true)], description, ASA_ENABLED_MODES, ({ group }) => host().showNames(kind, group))),
  ];
}
