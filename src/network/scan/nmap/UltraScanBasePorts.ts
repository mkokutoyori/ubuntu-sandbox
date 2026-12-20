import { PortNumber } from '@/network/core/ports/PortNumber';

export const FIRST_BASE_PORT = 33000;
export const BASE_PORT_PRIME = 32261;
const BASE_PORT_STRIDE = 256;
const UINT32_SPAN = 0x100000000;

export class UltraScanBasePorts {
  private current: number;
  private discovery: number | null = null;
  private portScan: number | null = null;

  constructor(random: () => number = Math.random) {
    this.current = FIRST_BASE_PORT + (Math.floor(random() * UINT32_SPAN) % BASE_PORT_PRIME);
  }

  forDiscovery(): number {
    this.discovery ??= this.increment();
    return this.discovery;
  }

  forPortScan(): number {
    this.portScan ??= this.increment();
    return this.portScan;
  }

  private increment(): number {
    this.current = FIRST_BASE_PORT + ((this.current - FIRST_BASE_PORT + BASE_PORT_STRIDE) % BASE_PORT_PRIME);
    return this.current;
  }
}

export function scanProbeSourcePort(basePort: number, retransmission: number): PortNumber {
  return new PortNumber(basePort + (retransmission << 1));
}
