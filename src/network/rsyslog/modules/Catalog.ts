import type { ModuleCatalog } from '../engine/Loader';
import type { EngineModule, ParserModuleDefinition } from '../engine/Modules';
import { imfile } from './Imfile';
import { imklog } from './Imklog';
import { imptcp } from './Imptcp';
import { imrelp } from './Imrelp';
import { imtcp } from './Imtcp';
import { immark } from './Immark';
import { impstats } from './Impstats';
import { imuxsock } from './Imuxsock';
import { imudp } from './Imudp';
import { omdiscard } from './Omdiscard';
import { omfile } from './Omfile';
import { omfwd } from './Omfwd';
import { ommail } from './Ommail';
import { omrelp } from './Omrelp';
import { omusrmsg } from './Omusrmsg';

const PARSER_MODULES: readonly ParserModuleDefinition[] = [
  { kind: 'parser', name: 'pmrfc3164', cnfName: 'rsyslog.rfc3164', builtin: true },
  { kind: 'parser', name: 'pmrfc5424', cnfName: 'rsyslog.rfc5424', builtin: true },
  { kind: 'parser', name: 'pmciscoios', cnfName: 'rsyslog.ciscoios', builtin: false },
];

export class BuiltinModuleCatalog implements ModuleCatalog {
  private readonly modules = new Map<string, EngineModule>();

  constructor(
    private readonly directory: string,
    private readonly fileExistsAt: (path: string) => boolean,
    additional: readonly EngineModule[] = [],
  ) {
    for (const module of [omfile, omfwd, omusrmsg, omdiscard, imudp, imtcp, imptcp, imuxsock, imklog, immark, imfile, impstats, imrelp, omrelp, ommail, ...PARSER_MODULES, ...additional]) this.modules.set(module.name, module);
  }

  find(cnfName: string): EngineModule | undefined {
    return this.modules.get(cnfName);
  }

  moduleDirectory(): string {
    return this.directory;
  }

  fileExists(name: string): boolean {
    return this.fileExistsAt(name.startsWith('/') ? name : `${this.directory.replace(/\/?$/, '/')}${name}`);
  }
}
