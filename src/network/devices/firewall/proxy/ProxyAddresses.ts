export type ProxyAddressType = 'host-regex' | 'url' | 'method' | 'header';

export interface ProxyAddress {
  readonly name: string;
  readonly type: ProxyAddressType;
  readonly host: string;
  readonly hostRegex: string;
  readonly path: string;
  readonly query: string;
  readonly methods: readonly string[];
  readonly headerName: string;
  readonly header: string;
  readonly caseSensitive: boolean;
}

export interface ProxyRequestView {
  readonly method: string;
  readonly host: string;
  readonly target: string;
  readonly headers: readonly (readonly [string, string])[];
  readonly destination: string;
}

export interface ProxyAddressHost {
  readonly matchesAddress: (names: readonly string[], candidate: string) => boolean;
}

export function validRegularExpression(source: string): boolean {
  try {
    new RegExp(source);
    return true;
  } catch {
    return false;
  }
}

export class ProxyAddresses {
  private readonly entries = new Map<string, ProxyAddress>();

  constructor(private readonly host: ProxyAddressHost) {}

  upsert(entry: ProxyAddress): void {
    this.entries.set(entry.name, entry);
  }

  remove(name: string): boolean {
    return this.entries.delete(name);
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  matches(name: string, request: ProxyRequestView): boolean {
    const entry = this.entries.get(name);
    if (entry === undefined) return false;
    const flags = entry.caseSensitive ? '' : 'i';
    const test = (source: string, subject: string): boolean => source === '' || new RegExp(source, flags).test(subject);

    if (entry.type === 'host-regex') return entry.hostRegex !== '' && test(entry.hostRegex, request.host);
    if (entry.type === 'method') return entry.methods.some(method => method.toLowerCase() === request.method.toLowerCase());
    if (entry.type === 'header') {
      const wanted = entry.headerName.toLowerCase();
      return request.headers.some(([name, value]) => name.toLowerCase() === wanted && test(entry.header, value));
    }

    if (entry.host !== '' && !this.host.matchesAddress([entry.host], request.destination)) return false;
    const [path, query = ''] = request.target.split('?');
    return test(entry.path, path) && test(entry.query, query);
  }
}
