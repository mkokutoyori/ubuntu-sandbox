import { errnoNumber } from '@/network/core/Errno';
import type { TableMeta } from '../../engine/storage/BaseStorage';
import { KUP_ERRORS, oracleError } from '../OracleConfig';
import type { OutputFile } from './AccessParameters';
import { cartridgeFailure } from './CartridgeFailure';
import { pathIn } from './ExternalFiles';
import type { ExternalTableHost } from './ExternalTableHost';

export class Preprocessor {
  private constructor(private readonly host: ExternalTableHost, private readonly path: string) {}

  static opened(host: ExternalTableHost, { directory, name }: OutputFile, table: TableMeta, defaultDirectory: string | null): Preprocessor {
    const home = directory ?? defaultDirectory ?? '';
    const refuse = (template: string, ...values: readonly string[]): never => { throw cartridgeFailure('ODCIEXTTABLEOPEN', oracleError(template, ...values)); };
    const location = host.directoryPath(home);
    if (name.includes('/')) return refuse(KUP_ERRORS.PATH_IN_NAME, name);
    if (location === undefined) return refuse(KUP_ERRORS.DIRECTORY_NOT_FOUND, home);
    if (!host.mayExecute(home, table.schema)) return refuse(KUP_ERRORS.NO_EXECUTE_ACCESS, home);
    const path = pathIn(host, home, name);
    if (!host.fileExists(path)) return refuse(KUP_ERRORS.FILE_NOT_FOUND, name, location);
    return new Preprocessor(host, path);
  }

  outputFor(dataFile: string, noted: (remark: string) => void): string {
    const outcome = this.host.runProgram(this.path, dataFile);
    const complaint = 'errno' in outcome ? `error during exec: errno is ${errnoNumber(outcome.errno)}\n` : outcome.stderr;
    if ('errno' in outcome || complaint !== '') {
      const refusal = oracleError(KUP_ERRORS.PREPROCESSOR, this.path, complaint);
      noted(refusal);
      throw cartridgeFailure('ODCIEXTTABLEFETCH', refusal);
    }
    return outcome.stdout;
  }
}
