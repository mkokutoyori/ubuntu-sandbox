import { type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { JobBuilder } from '../job/JobBuilder';

export type CrosscheckScope = 'BACKUP' | 'ARCHIVELOG' | 'COPY' | 'DATAFILECOPY';

export class CrosscheckCommand implements IRmanCommand<void> {
  readonly name = 'CROSSCHECK';
  constructor(private readonly scope: CrosscheckScope = 'BACKUP') {}

  execute(args: string[], { engine }: RmanCommandContext): Result<void, RmanError> {
    const [kind, target] = args;
    const of = kind?.toUpperCase() === 'DATAFILE' ? { fileNos: target } : kind?.toUpperCase() === 'TABLESPACE' ? { tablespaces: target } : {};
    return engine.run(JobBuilder.crosscheck(this.scope, of));
  }
}
