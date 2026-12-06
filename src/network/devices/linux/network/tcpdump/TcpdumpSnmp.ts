import { MIB_NODES, MIB_ROOT } from './TcpdumpSnmpMib';
import { printableByte } from './TcpdumpHex';
import { Truncated } from './TcpdumpTruncated';

const SNMP_PORTS: readonly number[] = [161, 162];
const UNIVERSAL: readonly string[] = [
  'U-0', 'Boolean', 'Integer', 'Bitstring', 'String', 'Null', 'ObjID', 'ObjectDes', 'U-8', 'U-9', 'U-10', 'U-11', 'U-12', 'U-13', 'U-14', 'U-15',
  'Sequence', 'Set',
];
const APPLICATION: readonly string[] = ['IpAddress', 'Counter', 'Gauge', 'TimeTicks', 'Opaque', 'C-5', 'Counter64'];
const CONTEXT: readonly string[] = ['GetRequest', 'GetNextRequest', 'GetResponse', 'SetRequest', 'Trap', 'GetBulk', 'Inform', 'V2Trap', 'Report'];
const EXCEPTIONS: readonly string[] = ['noSuchObject', 'noSuchInstance', 'endOfMibView'];
const PRIVATE: readonly string[] = ['P-0'];
const CLASSES: ReadonlyArray<{ name: string; ids: readonly string[] }> = [
  { name: 'Universal', ids: UNIVERSAL }, { name: 'Application', ids: APPLICATION }, { name: 'Context', ids: CONTEXT },
  { name: 'Private', ids: PRIVATE }, { name: 'Exceptions', ids: EXCEPTIONS },
];
const FORMS: readonly string[] = ['Primitive', 'Constructed'];
const ERROR_STATUS: readonly string[] = [
  'noError', 'tooBig', 'noSuchName', 'badValue', 'readOnly', 'genErr', 'noAccess', 'wrongType', 'wrongLength', 'wrongEncoding', 'wrongValue',
  'noCreation', 'inconsistentValue', 'resourceUnavailable', 'commitFailed', 'undoFailed', 'authorizationError', 'notWritable', 'inconsistentName',
];
const GENERIC_TRAP: readonly string[] = ['coldStart', 'warmStart', 'linkDown', 'linkUp', 'authenticationFailure', 'egpNeighborLoss', 'enterpriseSpecific'];
const VERSIONS: readonly string[] = ['SNMPv1', 'SNMPv2c', 'SNMPv2u', 'SNMPv3'];
const ABBREVIATIONS: ReadonlyArray<{ prefix: string; node: string; oid: readonly number[] }> = [
  { prefix: '', node: 'mib', oid: [43, 6, 1, 2, 1] },
  { prefix: 'E:', node: 'enterprises', oid: [43, 6, 1, 4, 1] },
  { prefix: 'X:', node: 'experimental', oid: [43, 6, 1, 3] },
  { prefix: 'S:', node: 'snmpModules', oid: [43, 6, 1, 6, 3] },
];

const GET = 0;
const GET_NEXT = 1;
const RESPONSE = 2;
const SET = 3;
const TRAP = 4;
const GET_BULK = 5;
const INFORM = 6;
const V2_TRAP = 7;
const REPORT = 8;
const GENERIC_ENTERPRISE = 6;
const CLASS_UNIVERSAL = 0;
const CLASS_APPLICATION = 1;
const CLASS_CONTEXT = 2;
const EXTENDED_ID = 0x1f;

type ElementType = 'any' | 'null' | 'octet' | 'oid' | 'int' | 'uns' | 'str' | 'seq' | 'inetaddr' | 'pdu' | 'uns64' | 'nosuchobject' | 'nosuchinst' | 'endofmibview';

interface Element {
  asnlen: number;
  raw: number;
  type: ElementType;
  id: number;
  form: number;
  cls: number;
  integer: number;
  unsigned: number;
  unsigned64: bigint;
}

export function isSnmpPort(port: number): boolean {
  return SNMP_PORTS.includes(port);
}

class SnmpPrinter {
  out = '';
  private current: string | null = null;

  constructor(private readonly bytes: readonly number[], private readonly verbose: number, private readonly numeric: boolean) {}

  private byte(at: number): number {
    if (at < 0 || at >= this.bytes.length) throw new Truncated();
    return this.bytes[at];
  }

  private check(at: number, length: number): void {
    if (length > 0) this.byte(at + length - 1);
  }

  private parse(start: number, available: number): { used: number; element: Element } | null {
    const element: Element = { asnlen: 0, raw: 0, type: 'any', id: 0, form: 0, cls: 0, integer: 0, unsigned: 0, unsigned64: 0n };
    let at = start;
    let left = available;
    if (left < 1) { this.out += '[nothing to parse]'; return null; }
    const first = this.byte(at);
    let id = first & 0x1f;
    const form = (first & 0x20) >> 5;
    const cls = (first & 0xc0) >> 6;
    element.form = form;
    element.cls = cls;
    element.id = id;
    at += 1; left -= 1;
    let header = 1;
    if (id === EXTENDED_ID) {
      id = 0;
      while ((this.byte(at) & 0x80) !== 0) {
        if (left < 1) { this.out += '[Xtagfield?]'; return null; }
        id = ((id << 7) | (this.byte(at) & 0x7f)) >>> 0;
        left -= 1; header += 1; at += 1;
      }
      if (left < 1) { this.out += '[Xtagfield?]'; return null; }
      id = ((id << 7) | this.byte(at)) >>> 0;
      element.id = id;
      left -= 1; header += 1; at += 1;
    }
    if (left < 1) { this.out += '[no asnlen]'; return null; }
    element.asnlen = this.byte(at);
    at += 1; left -= 1; header += 1;
    if ((element.asnlen & 0x80) !== 0) {
      let octets = element.asnlen % 0x80;
      element.asnlen = 0;
      if (left < octets) { this.out += `[asnlen? ${left}<${octets}]`; return null; }
      this.check(at, octets);
      for (; octets !== 0; left -= 1, header += 1, octets -= 1) {
        element.asnlen = ((element.asnlen << 8) | this.byte(at)) >>> 0;
        at += 1;
      }
    }
    if (left < element.asnlen) { this.out += `[len${left}<asnlen${element.asnlen}]`; return null; }
    if (form >= FORMS.length) { this.out += `[form?${form}]`; return null; }
    if (cls >= CLASSES.length) { this.out += `[class?${FORMS[form][0]}/${cls}]`; return null; }
    if (id >= CLASSES[cls].ids.length) { this.out += `[id?${FORMS[form][0]}/${CLASSES[cls].name}/${id}]`; return null; }
    this.check(at, element.asnlen);
    element.raw = at;
    if (form === 0) {
      if (cls === CLASS_UNIVERSAL) {
        if (id === 4) element.type = 'str';
        else if (id === 2) {
          element.type = 'int';
          if (element.asnlen === 0) { this.out += '[asnlen=0]'; return null; }
          let data = (this.byte(at) & 0x80) !== 0 ? -1 : 0;
          for (let i = element.asnlen; i !== 0; at++, i--) data = ((data << 8) | this.byte(at)) | 0;
          element.integer = data;
        } else if (id === 6) element.type = 'oid';
        else if (id === 5) element.type = 'null';
        else { element.type = 'octet'; this.out += `[P/U/${UNIVERSAL[id]}]`; }
      } else if (cls === CLASS_APPLICATION) {
        if (id === 0) element.type = 'inetaddr';
        else if (id === 1 || id === 2 || id === 3) {
          element.type = 'uns';
          let data = 0;
          for (let i = element.asnlen; i !== 0; at++, i--) data = (((data << 8) >>> 0) + this.byte(at)) >>> 0;
          element.unsigned = data;
        } else if (id === 6) {
          element.type = 'uns64';
          let data = 0n;
          for (let i = element.asnlen; i !== 0; at++, i--) data = ((data << 8n) + BigInt(this.byte(at))) & 0xffffffffffffffffn;
          element.unsigned64 = data;
        } else { element.type = 'octet'; this.out += `[P/A/${APPLICATION[id]}]`; }
      } else if (cls === CLASS_CONTEXT) {
        if (id === 0) element.type = 'nosuchobject';
        else if (id === 1) element.type = 'nosuchinst';
        else if (id === 2) element.type = 'endofmibview';
      } else {
        this.out += `[P/${CLASSES[cls].name}/${CLASSES[cls].ids[id]}]`;
        element.type = 'octet';
      }
    } else if (cls === CLASS_UNIVERSAL) {
      if (id === 16) element.type = 'seq';
      else { element.type = 'octet'; this.out += `C/U/${UNIVERSAL[id]}`; }
    } else if (cls === CLASS_CONTEXT) element.type = 'pdu';
    else { element.type = 'octet'; this.out += `C/${CLASSES[cls].name}/${CLASSES[cls].ids[id]}`; }
    return { used: element.asnlen + header, element };
  }

  private printOctets(element: Element): boolean {
    this.check(element.raw, element.asnlen);
    for (let i = 0; i < element.asnlen; i++) this.out += `_${this.byte(element.raw + i).toString(16).padStart(2, '0')}`;
    return true;
  }

  private printString(element: Element): boolean {
    this.check(element.raw, element.asnlen);
    let printable = true;
    for (let i = 0; printable && i < element.asnlen; i++) printable = this.byte(element.raw + i) >= 0x20 && this.byte(element.raw + i) <= 0x7e;
    if (printable) {
      this.out += '"';
      for (let i = 0; i < element.asnlen; i++) this.out += printableByte(this.byte(element.raw + i));
      this.out += '"';
    } else {
      for (let i = 0; i < element.asnlen; i++) this.out += `${i === 0 ? '' : '_'}${this.byte(element.raw + i).toString(16).padStart(2, '0')}`;
    }
    return true;
  }

  private printObject(subidentifier: number, suppressDot: boolean): void {
    let node = this.current;
    while (node !== null && MIB_NODES[node].subidentifier !== subidentifier) node = MIB_NODES[node].next;
    if (node !== null) {
      this.out += `${suppressDot ? '' : '.'}${MIB_NODES[node].description}`;
      this.current = MIB_NODES[node].child;
    } else {
      this.out += `${suppressDot ? '' : '.'}${subidentifier}`;
      this.current = null;
    }
  }

  private printObjectIdentifier(element: Element): void {
    let at = element.raw;
    let left = element.asnlen;
    let o = 0;
    let first = -1;
    if (!this.numeric && element.asnlen > 2) {
      for (const abbreviation of ABBREVIATIONS) {
        if (left < abbreviation.oid.length) continue;
        if (abbreviation.oid.every((value, index) => this.bytes[at + index] === value)) {
          this.current = MIB_NODES[abbreviation.node].child;
          left -= abbreviation.oid.length;
          at += abbreviation.oid.length;
          this.out += abbreviation.prefix;
          first = 1;
          break;
        }
      }
    }
    for (; left !== 0; at++, left--) {
      o = ((o << 7) + (this.byte(at) & 0x7f)) | 0;
      if ((this.byte(at) & 0x80) !== 0) continue;
      if (first < 0) {
        if (!this.numeric) this.current = MIB_ROOT;
        first = 0;
        let s = Math.floor(o / 40);
        if (s > 2) s = 2;
        this.printObject(s, first !== 0);
        o -= s * 40;
      }
      this.printObject(o, first !== 0);
      first -= 1;
      if (first < 0) first = 0;
      o = 0;
    }
  }

  private print(element: Element): boolean {
    switch (element.type) {
      case 'octet': return this.printOctets(element);
      case 'null': return true;
      case 'oid': this.printObjectIdentifier(element); return true;
      case 'int': this.out += String(element.integer); return true;
      case 'uns': this.out += String(element.unsigned); return true;
      case 'uns64': this.out += element.unsigned64.toString(); return true;
      case 'str': return this.printString(element);
      case 'seq': this.out += `Seq(${element.asnlen})`; return true;
      case 'inetaddr':
        if (element.asnlen !== 4) this.out += '[inetaddr len!=4]';
        this.check(element.raw, element.asnlen);
        for (let i = 0; i < element.asnlen; i++) this.out += `${i === 0 ? '' : '.'}${this.byte(element.raw + i)}`;
        return true;
      case 'nosuchobject': case 'nosuchinst': case 'endofmibview':
        this.out += `[${EXCEPTIONS[element.id]}]`;
        return true;
      case 'pdu': this.out += `${CONTEXT[element.id]}(${element.asnlen})`; return true;
      default: this.out += '[BE_ANY!?]'; return true;
    }
  }

  private varbinds(pdu: number, start: number, available: number): void {
    let parsed = this.parse(start, available);
    if (parsed === null) return;
    if (parsed.element.type !== 'seq') { this.out += '[!SEQ of varbind]'; this.print(parsed.element); return; }
    if (parsed.used < available) this.out += `[${available - parsed.used} extra after SEQ of varbind]`;
    let length = parsed.element.asnlen;
    let at = parsed.element.raw;
    const isRead = pdu === GET || pdu === GET_NEXT || pdu === GET_BULK;
    while (length !== 0) {
      this.out += ' ';
      parsed = this.parse(at, length);
      if (parsed === null) return;
      if (parsed.element.type !== 'seq') { this.out += '[!varbind]'; this.print(parsed.element); return; }
      const bindingEnd = at + parsed.used;
      const bindingLength = length - parsed.used;
      length = parsed.element.asnlen;
      at = parsed.element.raw;
      parsed = this.parse(at, length);
      if (parsed === null) return;
      if (parsed.element.type !== 'oid') { this.out += '[objName!=OID]'; this.print(parsed.element); return; }
      this.print(parsed.element);
      length -= parsed.used;
      at += parsed.used;
      if (!isRead) this.out += '=';
      parsed = this.parse(at, length);
      if (parsed === null) return;
      if (isRead) {
        if (parsed.element.type !== 'null') { this.out += '[objVal!=NULL]'; this.print(parsed.element); }
      } else if (parsed.element.type !== 'null') this.print(parsed.element);
      length = bindingLength;
      at = bindingEnd;
    }
  }

  private requestPdu(pdu: number, start: number, available: number): void {
    let at = start;
    let left = available;
    let parsed = this.parse(at, left);
    if (parsed === null) return;
    if (parsed.element.type !== 'int') { this.out += '[reqId!=INT]'; this.print(parsed.element); return; }
    if (this.verbose > 0) this.out += `R=${parsed.element.integer} `;
    left -= parsed.used; at += parsed.used;
    parsed = this.parse(at, left);
    if (parsed === null) return;
    if (parsed.element.type !== 'int') { this.out += '[errorStatus!=INT]'; this.print(parsed.element); return; }
    let errorStatus = 0;
    const status = parsed.element.integer;
    const statusName = status >= 0 && status < ERROR_STATUS.length ? ERROR_STATUS[status] : `err=${status >>> 0}`;
    if ([GET, GET_NEXT, SET, INFORM, V2_TRAP, REPORT].includes(pdu) && status !== 0) this.out += `[errorStatus(${statusName})!=0]`;
    else if (pdu === GET_BULK) this.out += ` N=${status}`;
    else if (status !== 0) { this.out += ` ${statusName}`; errorStatus = status; }
    left -= parsed.used; at += parsed.used;
    parsed = this.parse(at, left);
    if (parsed === null) return;
    if (parsed.element.type !== 'int') { this.out += '[errorIndex!=INT]'; this.print(parsed.element); return; }
    const index = parsed.element.integer;
    if ([GET, GET_NEXT, SET, INFORM, V2_TRAP, REPORT].includes(pdu) && index !== 0) this.out += `[errorIndex(${index})!=0]`;
    else if (pdu === GET_BULK) this.out += ` M=${index}`;
    else if (index !== 0) this.out += errorStatus === 0 ? `[errorIndex(${index}) w/o errorStatus]` : `@${index}`;
    else if (errorStatus !== 0) this.out += '[errorIndex==0]';
    left -= parsed.used; at += parsed.used;
    this.varbinds(pdu, at, left);
  }

  private trapPdu(start: number, available: number): void {
    let at = start;
    let left = available;
    this.out += ' ';
    let parsed = this.parse(at, left);
    if (parsed === null) return;
    if (parsed.element.type !== 'oid') { this.out += '[enterprise!=OID]'; this.print(parsed.element); return; }
    this.print(parsed.element);
    left -= parsed.used; at += parsed.used;
    this.out += ' ';
    parsed = this.parse(at, left);
    if (parsed === null) return;
    if (parsed.element.type !== 'inetaddr') { this.out += '[agent-addr!=INETADDR]'; this.print(parsed.element); return; }
    this.print(parsed.element);
    left -= parsed.used; at += parsed.used;
    parsed = this.parse(at, left);
    if (parsed === null) return;
    if (parsed.element.type !== 'int') { this.out += '[generic-trap!=INT]'; this.print(parsed.element); return; }
    const generic = parsed.element.integer;
    this.out += ` ${generic >= 0 && generic < GENERIC_TRAP.length ? GENERIC_TRAP[generic] : `gt=${generic}`}`;
    left -= parsed.used; at += parsed.used;
    parsed = this.parse(at, left);
    if (parsed === null) return;
    if (parsed.element.type !== 'int') { this.out += '[specific-trap!=INT]'; this.print(parsed.element); return; }
    if (generic !== GENERIC_ENTERPRISE) {
      if (parsed.element.integer !== 0) this.out += `[specific-trap(${parsed.element.integer})!=0]`;
    } else this.out += ` s=${parsed.element.integer}`;
    left -= parsed.used; at += parsed.used;
    this.out += ' ';
    parsed = this.parse(at, left);
    if (parsed === null) return;
    if (parsed.element.type !== 'uns') { this.out += '[time-stamp!=TIMETICKS]'; this.print(parsed.element); return; }
    this.print(parsed.element);
    left -= parsed.used; at += parsed.used;
    this.varbinds(TRAP, at, left);
  }

  private pdu(start: number, available: number, version: number): void {
    const parsed = this.parse(start, available);
    if (parsed === null) return;
    if (parsed.element.type !== 'pdu') { this.out += '[no PDU]'; return; }
    if (parsed.used < available) this.out += `[${available - parsed.used} extra after PDU]`;
    if (this.verbose > 0) this.out += '{ ';
    this.print(parsed.element);
    this.out += ' ';
    const id = parsed.element.id;
    if (version === 0 && [GET_BULK, INFORM, V2_TRAP, REPORT].includes(id)) { this.out += '[v2 PDU in v1 message]'; return; }
    if (version === 1 && id === TRAP) { this.out += '[v1 PDU in v2 message]'; return; }
    if (id === TRAP) this.trapPdu(parsed.element.raw, parsed.element.asnlen);
    else if (id <= REPORT) this.requestPdu(id, parsed.element.raw, parsed.element.asnlen);
    if (this.verbose > 0) this.out += ' } ';
  }

  private community(start: number, available: number, version: number): void {
    const parsed = this.parse(start, available);
    if (parsed === null) return;
    if (parsed.element.type !== 'str') { this.out += '[comm!=STR]'; this.print(parsed.element); return; }
    const isPublic = parsed.element.asnlen === 6 && 'public'.split('').every((character, index) => this.bytes[parsed.element.raw + index] === character.charCodeAt(0));
    if (!isPublic) {
      this.out += 'C=';
      this.printString(parsed.element);
      this.out += ' ';
    }
    this.pdu(start + parsed.used, available - parsed.used, version);
  }

  private scopedPdu(start: number, available: number, version: number): void {
    let parsed = this.parse(start, available);
    if (parsed === null) return;
    if (parsed.element.type !== 'seq') { this.out += '[!scoped PDU]'; this.print(parsed.element); return; }
    let length = parsed.element.asnlen;
    let at = parsed.element.raw;
    parsed = this.parse(at, length);
    if (parsed === null) return;
    if (parsed.element.type !== 'str') { this.out += '[contextEngineID!=STR]'; this.print(parsed.element); return; }
    length -= parsed.used; at += parsed.used;
    this.out += 'E=';
    this.printOctets(parsed.element);
    this.out += ' ';
    parsed = this.parse(at, length);
    if (parsed === null) return;
    if (parsed.element.type !== 'str') { this.out += '[contextName!=STR]'; this.print(parsed.element); return; }
    length -= parsed.used; at += parsed.used;
    this.out += 'C=';
    this.printString(parsed.element);
    this.out += ' ';
    this.pdu(at, length, version);
  }

  private userSecurityModel(start: number, available: number): void {
    let parsed = this.parse(start, available);
    if (parsed === null) return;
    if (parsed.element.type !== 'seq') { this.out += '[!usm]'; this.print(parsed.element); return; }
    let length = parsed.element.asnlen;
    let at = parsed.element.raw;
    const expect = (type: ElementType, label: string): Element | null => {
      const next = this.parse(at, length);
      if (next === null) return null;
      if (next.element.type !== type) { this.out += `[${label}!=${type === 'str' ? 'STR' : 'INT'}]`; this.print(next.element); return null; }
      length -= next.used; at += next.used;
      return next.element;
    };
    if (expect('str', 'msgAuthoritativeEngineID') === null) return;
    const boots = expect('int', 'msgAuthoritativeEngineBoots');
    if (boots === null) return;
    if (this.verbose > 0) this.out += `B=${boots.integer} `;
    const time = expect('int', 'msgAuthoritativeEngineTime');
    if (time === null) return;
    if (this.verbose > 0) this.out += `T=${time.integer} `;
    const user = expect('str', 'msgUserName');
    if (user === null) return;
    this.out += 'U=';
    this.printString(user);
    this.out += ' ';
    if (expect('str', 'msgAuthenticationParameters') === null) return;
    const privacy = expect('str', 'msgPrivacyParameters');
    if (privacy === null) return;
    if (length > 0) this.out += `[${length} extra after usm SEQ]`;
  }

  private v3Message(start: number, available: number): void {
    let parsed = this.parse(start, available);
    if (parsed === null) return;
    if (parsed.element.type !== 'seq') { this.out += '[!message]'; this.print(parsed.element); return; }
    let length = parsed.element.asnlen;
    let at = parsed.element.raw;
    if (this.verbose > 0) this.out += '{ ';
    const next = (type: ElementType, label: string): Element | null => {
      const element = this.parse(at, length);
      if (element === null) return null;
      if (element.element.type !== type) { this.out += `[${label}!=${type === 'str' ? 'STR' : 'INT'}]`; this.print(element.element); return null; }
      length -= element.used; at += element.used;
      return element.element;
    };
    if (next('int', 'msgID') === null) return;
    if (next('int', 'msgMaxSize') === null) return;
    const flagsElement = next('str', 'msgFlags');
    if (flagsElement === null) return;
    if (flagsElement.asnlen !== 1) { this.out += `[msgFlags size ${flagsElement.asnlen}]`; return; }
    const flags = this.byte(flagsElement.raw);
    if (![0, 1, 3, 4, 5, 7].includes(flags)) { this.out += `[msgFlags=0x${flags.toString(16).toUpperCase().padStart(2, '0')}]`; return; }
    this.out += `F=${(flags & 1) !== 0 ? 'a' : ''}${(flags & 2) !== 0 ? 'p' : ''}${(flags & 4) !== 0 ? 'r' : ''} `;
    const model = next('int', 'msgSecurityModel');
    if (model === null) return;
    if (length > 0) this.out += `[${length} extra after message SEQ]`;
    if (this.verbose > 0) this.out += '} ';
    if (model.integer === 3) {
      if (this.verbose > 0) this.out += '{ USM ';
    } else { this.out += `[security model ${model.integer}]`; return; }
    const parameters = this.parse(at, length);
    if (parameters === null) return;
    if (parameters.element.type !== 'str') { this.out += '[msgSecurityParameters!=STR]'; this.print(parameters.element); return; }
    const afterParameters = at + parameters.used;
    const remaining = length - parameters.used;
    this.userSecurityModel(parameters.element.raw, parameters.element.asnlen);
    if (this.verbose > 0) this.out += '} ';
    if (this.verbose > 0) this.out += '{ ScopedPDU ';
    this.scopedPdu(afterParameters, remaining, 3);
    if (this.verbose > 0) this.out += '} ';
  }

  message(length: number): void {
    this.out += ' ';
    let parsed = this.parse(0, length);
    if (parsed === null) return;
    if (parsed.element.type !== 'seq') { this.out += '[!init SEQ]'; this.print(parsed.element); return; }
    if (parsed.used < length) this.out += `[${length - parsed.used} extra after iSEQ]`;
    const outerLength = parsed.element.asnlen;
    const outerStart = parsed.element.raw;
    parsed = this.parse(outerStart, outerLength);
    if (parsed === null) return;
    if (parsed.element.type !== 'int') { this.out += '[version!=INT]'; this.print(parsed.element); return; }
    const version = parsed.element.integer;
    if (version < 0 || version > 3) { this.out += `SNMP [version = ${version}]`; return; }
    if (this.verbose > 0) this.out += `{ ${VERSIONS[version]} `;
    const afterVersion = outerStart + parsed.used;
    const remaining = outerLength - parsed.used;
    if (version === 0 || version === 1) this.community(afterVersion, remaining, version);
    else if (version === 3) this.v3Message(afterVersion, remaining);
    else this.out += `[version = ${version}]`;
    if (this.verbose > 0) this.out += '} ';
  }
}

export function snmpText(bytes: readonly number[], length: number, verbose: number, numeric: boolean): string {
  const printer = new SnmpPrinter(bytes, verbose, numeric);
  try {
    printer.message(length);
  } catch (error) {
    if (!(error instanceof Truncated)) throw error;
    printer.out += ' [|snmp]';
  }
  return printer.out;
}
