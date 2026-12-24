import { emit } from '../../../kerberos/Krb5ToolOutput';
import { dumpJson, type JsonValue } from '../../../journal/JournalOutput';
import type { LinkState } from '../../../net/LinkState';
import { devicePropertiesOf, say, selectLinks, typeOf, type NetworkctlRun } from './NetworkctlHost';
import { systemdPalette } from '../../../systemd/SystemdColors';

function describe(run: NetworkctlRun, link: LinkState): JsonValue {
  const { linkFile, driver, path, vendor, model } = devicePropertiesOf(run, link.name);
  const text = (value: string | null): JsonValue => (value === null ? null : JSON.stringify(value));
  return {
    object: [
      ['Index', link.index], ['Name', text(link.name)], ['AlternativeNames', []], ['Type', text(typeOf(run, link.name))], ['Driver', text(driver)],
      ['SetupState', text(link.setup)], ['OperationalState', text(link.operational)], ['CarrierState', text(link.carrier)], ['AddressState', text(link.address)],
      ['IPv4AddressState', text(link.ipv4Address)], ['IPv6AddressState', text(link.ipv6Address)], ['OnlineState', text(link.online)],
      ...(link.network === null ? [] : [['NetworkFile', text(link.network.networkFile)] as [string, JsonValue]]),
      ['LinkFile', text(linkFile)], ['Path', text(path)], ['Vendor', text(vendor)], ['Model', text(model)],
    ],
  };
}

export function printDescription(run: NetworkctlRun, patterns: readonly string[]): boolean {
  const { ctx, settings, palette, out, networkdAbsence } = run;
  if (networkdAbsence !== null) return say(run, `Failed to get description: ${networkdAbsence}`);
  const pretty = settings.json === 'pretty';
  const print = (value: JsonValue): void => emit(out, 'stdout', dumpJson(value, pretty ? 'json-pretty' : 'json', pretty ? palette : systemdPalette(false)));
  const links = ctx.net.networkdLinks();
  if (settings.all || patterns.length === 0) {
    print({ object: [['Interfaces', links.map((link) => describe(run, link))]] });
    return true;
  }
  const selected = selectLinks(run, links, patterns);
  for (const link of selected ?? []) print(describe(run, link));
  return selected !== null;
}
