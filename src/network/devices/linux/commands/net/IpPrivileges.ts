const NETNS_DIR = '/var/run/netns';
const CHANGING_VERBS = ['add', 'change', 'chg', 'replace', 'prepend', 'append', 'delete', 'set', 'flush', 'restore'];
const READING_VERBS = ['show', 'list', 'lst', 'get', 'help', 'save', 'monitor'];
export const KERNEL_REFUSAL = 'RTNETLINK answers: Operation not permitted';
const FAMILY_OPTIONS: ReadonlySet<string> = new Set(['-f', '-family']);

export interface IpPrivilegeFacts {
  hasDevice(name: string): boolean;
  hasNamespace(name: string): boolean;
}

function operandsOf(args: readonly string[]): string[] {
  const operands: string[] = [];
  let at = 0;
  for (; at < args.length && args[at].startsWith('-'); at++) if (FAMILY_OPTIONS.has(args[at])) at++;
  operands.push(...args.slice(at));
  return operands;
}

function refusedNamespaceChange(verb: string, name: string | undefined, facts: IpPrivilegeFacts): string | null {
  if (name === undefined) return null;
  if (verb === 'add' || verb === 'attach') return `mkdir ${NETNS_DIR} failed: Permission denied`;
  if (!facts.hasNamespace(name)) return null;
  if (verb === 'exec') return `setting the network namespace "${name}" failed: Operation not permitted`;
  return /^del/.test(verb) ? `Cannot remove namespace file "${NETNS_DIR}/${name}": Permission denied` : null;
}

export function refusedIpChange(args: readonly string[], facts: IpPrivilegeFacts): string | null {
  const [object = '', verb = '', ...rest] = operandsOf(args);
  if (object === 'netns') return refusedNamespaceChange(verb, rest[0], facts);
  if (object !== '' && 'xfrm'.startsWith(object)) return 'help'.startsWith(rest[0] ?? '-') || verb === '' ? null : KERNEL_REFUSAL;
  if (verb === '' || rest.length === 0) return null;
  if (READING_VERBS.some((word) => word.startsWith(verb)) || !CHANGING_VERBS.some((word) => word.startsWith(verb))) return null;
  if (object.startsWith('r') && 'flush'.startsWith(verb) && 'cache'.startsWith(rest[0])) return null;
  if ('link'.startsWith(object) && !'add'.startsWith(verb) && !facts.hasDevice(rest[0] === 'dev' ? rest[1] : rest[0])) return null;
  const device = rest[rest.indexOf('dev') + 1];
  if (rest.includes('dev') && verb !== 'add' && device !== undefined && !facts.hasDevice(device)) return null;
  if (object.startsWith('a') && rest.includes('dev') && !facts.hasDevice(device)) return null;
  return KERNEL_REFUSAL;
}

class KernelRefusal extends Error {}

const REFUSED_BEFORE_THE_KERNEL = /^(?:Error: (?:any valid|either|argument|garbage)|Not enough information|Cannot find device|Device "|Command )/;
const CHANGES_THE_KERNEL = /^(?:add|remove|delete|configure|set|stamp|flush|create|join|leave)/;

function refusingChanges<T extends object>(context: T): T {
  return new Proxy(context, {
    get(target, property) {
      const member: unknown = Reflect.get(target, property, target);
      if (typeof member === 'function') {
        if (CHANGES_THE_KERNEL.test(String(property))) return () => { throw new KernelRefusal(); };
        return member.bind(target);
      }
      return typeof member === 'object' && member !== null ? refusingChanges(member) : member;
    },
  });
}

export function refusedByTheKernel<T extends object>(context: T, run: (context: T) => string): string {
  try {
    const complaint = run(refusingChanges(context));
    return REFUSED_BEFORE_THE_KERNEL.test(complaint) ? complaint : KERNEL_REFUSAL;
  } catch (error) {
    if (error instanceof KernelRefusal) return KERNEL_REFUSAL;
    throw error;
  }
}
