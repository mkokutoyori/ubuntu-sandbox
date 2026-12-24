import type { SqlFunctionBundle } from './types';

export const systemFunctions: SqlFunctionBundle = {
  USER: (_args, ctx) => ctx.sessionUser,

  UID: (_args, ctx) => ctx.userId(),

  SYS_GUID: (_args, ctx) => ctx.sysGuid(),
};
