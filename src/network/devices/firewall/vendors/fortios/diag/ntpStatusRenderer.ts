import type { Firewall } from '../../../Firewall';

const NO_DATA = '\t no data';

export function renderNtpStatus(fw: Firewall): string {
  const agent = fw.getNtpAgent();
  const ntp = fw.getNtp();
  const settings = ntp.getSettings();
  const lines = [
    `synchronized: ${agent.isSynced() ? 'yes' : 'no'},`
    + ` ntpsync: ${settings.enabled ? 'enabled' : 'disabled'},`
    + ` server-mode: ${settings.serverMode ? 'enabled' : 'disabled'}`,
    '',
  ];
  const selected = agent.getConfig().system.peerIp;
  for (const server of settings.servers) {
    const address = ntp.addressOf(server);
    const association = address === null ? undefined : agent.getAssociation(address);
    const reach = association?.reach ?? 0;
    const state = reach === 0 ? 'unreachable(0x0)' : `reachable(0x${reach.toString(16)})`;
    const mark = address !== null && address === selected ? ' selected' : '';
    lines.push(`ipv4 server(${server}) ${address ?? 'unresolved'} -- ${state}${mark}`);
    if (association === undefined || reach === 0) { lines.push(NO_DATA); continue; }
    lines.push(
      `\tserver-version=4, stratum=${association.stratum}`,
      `\tclock offset is ${(association.offsetMs / 1000).toFixed(6)} sec, root delay is ${(association.delayMs / 1000).toFixed(6)} sec`,
    );
  }
  return lines.join('\n').trimEnd();
}
