import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import type { RmanCredentials } from '../integration/IRmanOracleContext';

export const NO_IDENTIFIER = ORACLE_ERRORS.ORA_12154;

export function credentialsOf(ligne: string, asSysdba = true): RmanCredentials | undefined {
  const jeton = ligne.split(/\s+/).find((mot) => mot.includes('@'));
  const avant = jeton?.split('@')[0];
  if (!avant) return undefined;
  const barre = avant.indexOf('/');
  if (barre < 0) return { username: avant, password: '', asSysdba };
  return {
    username: avant.slice(0, barre), password: avant.slice(barre + 1), asSysdba,
  };
}

export function identifierOf(connectString: string): string | undefined {
  return /@(\S+)/.exec(connectString)?.[1]?.replace(/;$/, '');
}
