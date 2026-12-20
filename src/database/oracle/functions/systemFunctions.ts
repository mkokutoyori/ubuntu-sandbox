import type { SqlFunctionBundle } from './types';

export const systemFunctions: SqlFunctionBundle = {
  USER: (_args, ctx) => ctx.currentUser,

  UID: (_args, ctx) => ctx.userId(),

  SYS_GUID: () => 'XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX'
    .replace(/X/g, () => Math.floor(Math.random() * 16).toString(16).toUpperCase()),
};
