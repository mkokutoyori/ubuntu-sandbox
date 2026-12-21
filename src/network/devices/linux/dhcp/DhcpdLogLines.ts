import type { DHCPPacket } from '../../../dhcp/DHCPPacket';

const HOSTNAME_PRINT_LIMIT = 64;
const UNPRINTABLE_HOSTNAME = 'Hostname Unsuitable for Printing';

export interface DhcpdExchangeFacts {
  readonly via: string;
  readonly heldHostname?: string;
  readonly grantedHostname?: string;
  readonly sharedNetwork?: string;
  readonly requestedOnNetwork?: boolean;
  readonly releaseFound?: boolean;
  readonly declineFound?: boolean;
}

function printableHostname(name: string): boolean {
  for (const char of name) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code > 0x7e || char === '"' || char === '\\') return false;
  }
  return true;
}

function hostnameField(name: string | undefined): string {
  if (name === undefined) return '';
  const shown = name.length <= HOSTNAME_PRINT_LIMIT && printableHostname(name) ? name : UNPRINTABLE_HOSTNAME;
  return `(${shown}) `;
}

function hardwareAddress(request: DHCPPacket): string {
  return request.chaddr.toLowerCase();
}

function requestedAddress(request: DHCPPacket): string {
  const option = request.getOption(50);
  return typeof option === 'string' && option.length > 0 ? option : request.ciaddr;
}

function serverIdentifierField(request: DHCPPacket): string {
  const option = request.getOption(54);
  return typeof option === 'string' && option.length > 0 ? ` (${option})` : '';
}

export interface DhcpdLogLine {
  readonly message: string;
  readonly priority: 'info' | 'err';
}

const info = (message: string): DhcpdLogLine => ({ message, priority: 'info' });
const error = (message: string): DhcpdLogLine => ({ message, priority: 'err' });

export function dhcpdLogLines(request: DHCPPacket, reply: DHCPPacket | null, facts: DhcpdExchangeFacts): DhcpdLogLine[] {
  const mac = hardwareAddress(request);
  const held = hostnameField(facts.heldHostname);
  const granted = hostnameField(facts.grantedHostname);
  const replied = reply?.getMessageType();
  switch (request.getMessageType()) {
    case 'DHCPDISCOVER': {
      const heading = `DHCPDISCOVER from ${mac} ${held}via ${facts.via}`;
      if (replied === 'DHCPOFFER') return [info(heading), info(`DHCPOFFER on ${reply!.yiaddr} to ${mac} ${granted}via ${facts.via}`)];
      return [error(`${heading}: network ${facts.sharedNetwork ?? facts.via}: no free leases`)];
    }
    case 'DHCPREQUEST': {
      const wanted = requestedAddress(request);
      const heading = `DHCPREQUEST for ${wanted}${serverIdentifierField(request)} from ${mac} ${held}via ${facts.via}`;
      if (replied === 'DHCPACK') return [info(heading), info(`DHCPACK on ${reply!.yiaddr} to ${mac} ${granted}via ${facts.via}`)];
      if (replied === 'DHCPNAK') {
        const reason = facts.requestedOnNetwork ? `lease ${wanted} unavailable.` : 'wrong network.';
        return [info(`${heading}: ${reason}`), info(`DHCPNAK on ${wanted} to ${mac} via ${facts.via}`)];
      }
      return [];
    }
    case 'DHCPRELEASE':
      return [info(`DHCPRELEASE of ${request.ciaddr} from ${mac} ${held}via ${facts.via} (${facts.releaseFound ? '' : 'not '}found)`)];
    case 'DHCPDECLINE': {
      const declined = requestedAddress(request);
      const heading = `DHCPDECLINE of ${declined} from ${mac} ${held}via ${facts.via}`;
      if (!facts.declineFound) return [info(`${heading}: not found`)];
      return [error(`Abandoning IP address ${declined}: declined.`), info(`${heading}: abandoned`)];
    }
    case 'DHCPINFORM': {
      const lines = [info(`DHCPINFORM from ${request.ciaddr} via ${facts.via}`)];
      if (replied === 'DHCPACK') lines.push(info(`DHCPACK to ${request.ciaddr} (${mac}) via ${facts.via}`));
      return lines;
    }
    default:
      return [];
  }
}
