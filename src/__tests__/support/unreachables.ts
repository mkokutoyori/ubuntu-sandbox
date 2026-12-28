interface UnreachablePayload {
  readonly icmpType: string;
  readonly icmpCode: number;
  readonly origDestPort?: number;
}

const DNS_PORT = 53;

export function watchUnreachables(machine: object): string[] {
  const seen: string[] = [];
  (machine as { getBus(): { subscribe(topic: string, listener: (event: unknown) => void): void } })
    .getBus().subscribe('host.icmp.unreachable', (event) => {
      const { icmpType, icmpCode, origDestPort } = (event as { payload: UnreachablePayload }).payload;
      if (icmpType === 'destination-unreachable' && origDestPort !== DNS_PORT) seen.push(`unreachable code ${icmpCode}`);
    });
  return seen;
}
