import { chosen } from '../../iproute/IprouteArguments';
import { ipObject, parseCommandLine } from '../../iproute/GlobalOptions';
import { IPROUTE_KERNEL_REFUSED, IprouteError } from '../../iproute/IprouteFailure';
import type { IpCommandResult } from '../../LinuxIpCommand';

const NETNS_DIR = '/run/netns';
const NOT_PERMITTED = 'Operation not permitted';
const KERNEL_REFUSAL = `RTNETLINK answers: ${NOT_PERMITTED}`;
const NETNS_VERBS = ['list', 'show', 'lst', 'list-id', 'help', 'add', 'set', 'delete', 'identify', 'pids', 'exec', 'monitor', 'attach'] as const;
const CHANGES_THE_KERNEL = /^(?:add|remove|delete|configure|set|stamp|flush|create|join|leave)/;
const READING_VERBS = ['list', 'lst', 'show', 'get', 'help', 'save', 'monitor'] as const;

const refusal = (stderr: string, exitCode: number): IpCommandResult => ({ output: '', stderr, exitCode });

class KernelRefusal extends Error {
  constructor(readonly change: string, readonly subject: unknown) { super(change); }
}

function refusingChanges<T extends object>(context: T): T {
  return new Proxy(context, {
    get(target, property) {
      const member: unknown = Reflect.get(target, property, target);
      if (typeof member === 'function') {
        if (property !== 'flushRouteCache' && CHANGES_THE_KERNEL.test(String(property))) {
          return (subject: unknown) => { throw new KernelRefusal(String(property), subject); };
        }
        return member.bind(target);
      }
      return typeof member === 'object' && member !== null ? refusingChanges(member) : member;
    },
  });
}

function refusedNamespaceChange(verb: string | undefined, name: string | undefined, hasNamespace: (name: string) => boolean): IpCommandResult | null {
  if (verb === undefined || name === undefined) return null;
  switch (chosen(verb, NETNS_VERBS)) {
    case 'add': case 'attach': return refusal(`mkdir ${NETNS_DIR} failed: Permission denied`, 1);
    case 'delete': return refusal(`Cannot remove namespace file "${NETNS_DIR}/${name}": ${hasNamespace(name) ? 'Permission denied' : 'No such file or directory'}`, 1);
    case 'exec': return refusal(hasNamespace(name)
      ? `setting the network namespace "${name}" failed: ${NOT_PERMITTED}` : `Cannot open network namespace "${name}": No such file or directory`, 255);
    default: return null;
  }
}

function refusedChange({ change, subject }: KernelRefusal): IpCommandResult {
  if (change === 'addTunnel') return refusal(`add tunnel "gre0" failed: ${NOT_PERMITTED}`, 1);
  if (change === 'removeTunnel') return refusal(`delete tunnel "${String(subject)}" failed: ${NOT_PERMITTED}`, 1);
  if (change === 'join' || change === 'leave') return refusal(`ioctl: ${NOT_PERMITTED}`, 1);
  return refusal(KERNEL_REFUSAL, IPROUTE_KERNEL_REFUSED);
}

export function asUnprivilegedUser<T extends object>(
  args: readonly string[], context: T, hasNamespace: (name: string) => boolean, run: (context: T) => IpCommandResult,
): IpCommandResult {
  const attempt = (): IpCommandResult => {
    try {
      return run(refusingChanges(context));
    } catch (error) {
      if (error instanceof KernelRefusal) return refusedChange(error);
      throw error;
    }
  };
  let line;
  try {
    line = parseCommandLine(args);
  } catch (error) {
    if (error instanceof IprouteError) return attempt();
    throw error;
  }
  const { options, words: [object, verb, name] } = line;
  if (options.namespace !== null) {
    return refusal(hasNamespace(options.namespace)
      ? `setting the network namespace "${options.namespace}" failed: ${NOT_PERMITTED}` : `Cannot open network namespace "${options.namespace}": No such file or directory`, 255);
  }
  const target = object === undefined ? null : ipObject(object);
  if (target === 'netns') return refusedNamespaceChange(verb, name, hasNamespace) ?? attempt();
  if (target === 'xfrm') return verb === undefined || name === undefined || 'help'.startsWith(name) ? attempt() : refusal(KERNEL_REFUSAL, IPROUTE_KERNEL_REFUSED);
  const result = attempt();
  const changing = verb !== undefined && chosen(verb, READING_VERBS) === undefined;
  return changing && result.exitCode === IPROUTE_KERNEL_REFUSED ? refusal(KERNEL_REFUSAL, IPROUTE_KERNEL_REFUSED) : result;
}
