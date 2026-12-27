import { xtablesProgram } from './XtablesProgram';

export const ip6tablesCommand = xtablesProgram('ip6tables', (ctx) => ctx.executor.ip6tables);
