import type { IRmanOracleContext } from '../integration/IRmanOracleContext';

export function dbUniqueNameOf(ctx: IRmanOracleContext): string {
  return (ctx.getSpfileParam('db_unique_name') ?? ctx.dbName).toUpperCase();
}

export function databaseRoleOf(ctx: IRmanOracleContext): 'PRIMARY' | 'PHYSICAL STANDBY' {
  return ctx.standbyState?.() == null ? 'PRIMARY' : 'PHYSICAL STANDBY';
}
