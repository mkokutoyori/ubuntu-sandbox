export const AUDIT_UNSET = 4294967295;

export type AuditFieldMap = Record<string, string | number>;

export interface AuditSender {
  pid: number;
  uid: number;
  auid: number;
  ses: number;
}

export interface AcctMessage {
  op: string;
  name: string | null;
  id: number | null;
  exe: string;
  tty: string | null;
  success: boolean;
  hostname?: string | null;
  addr?: string | null;
}

export function needsEncoding(value: string): boolean {
  for (const byte of new TextEncoder().encode(value)) {
    if (byte === 0x22 || byte < 0x21 || byte > 0x7e) return true;
  }
  return false;
}

export function encodeValue(value: string): string {
  return [...new TextEncoder().encode(value)].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
}

export function untrustedString(value: string): string {
  return needsEncoding(value) ? encodeValue(value) : `"${value}"`;
}

type OperationOrigin = Pick<AcctMessage, 'exe' | 'tty' | 'success' | 'hostname' | 'addr'>;

const originFields = (m: OperationOrigin): string =>
  `exe="${m.exe}" hostname=${m.hostname ?? '?'} addr=${m.addr ?? '?'} terminal=${m.tty ?? '?'} res=${m.success ? 'success' : 'failed'}`;

export const operationBody = (m: OperationOrigin & Pick<AcctMessage, 'op'>): string => `op=${m.op} ${originFields(m)}`;

export function acctMessageBody(m: AcctMessage): string {
  const tail = originFields(m);
  if (m.name !== null && m.id === null) {
    return `op=${m.op} acct=${untrustedString(m.name)} ${tail}`;
  }
  return `op=${m.op} id=${(m.id ?? AUDIT_UNSET) >>> 0} ${tail}`;
}

export function userMessageFields(sender: AuditSender, body: string): AuditFieldMap {
  return { pid: sender.pid, uid: sender.uid, auid: sender.auid, ses: sender.ses, subj: 'unconfined', msg: body };
}

export function acctMessageFields(sender: AuditSender, m: AcctMessage): AuditFieldMap {
  return userMessageFields(sender, acctMessageBody(m));
}

export function ttyForAudit(tty: string): string {
  return tty.replace(/^\/dev\//, '');
}

export function userCommandBody(command: { cwd: string; argv: readonly string[]; exe: string; tty: string; success: boolean }): string {
  const cmd = command.argv.join(' ').replace(/^ +|[\n ]+$/g, '');
  return `cwd=${untrustedString(command.cwd)} cmd=${untrustedString(cmd)} exe="${command.exe}" terminal=${command.tty} res=${command.success ? 'success' : 'failed'}`;
}
