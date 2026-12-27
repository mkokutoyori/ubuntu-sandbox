import { xtablesProgram } from './XtablesProgram';

export const iptablesCommand = xtablesProgram('iptables', (ctx) => ctx.executor.iptables);
