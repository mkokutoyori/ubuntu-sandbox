export interface SystemdUnitSpec {
  name: string;
  description: string;
  execStart: string;
  execStop?: string;
  user?: string;
  after?: string[];
  partOf?: string;
  wantedBy?: string;
  listener?: {
    processName: string;
    daemonCommand?: string;
    sockets: { port: number; protocol: 'tcp' | 'udp'; address?: string }[];
  };
}

const withSuffix = (name: string): string => (/\.(target|service)$/.test(name) ? name : `${name}.service`);

export function renderInstalledUnit(spec: SystemdUnitSpec): string {
  return [
    '[Unit]',
    `Description=${spec.description}`,
    ...(spec.after?.length ? [`After=${spec.after.map(withSuffix).join(' ')}`] : []),
    ...(spec.partOf === undefined ? [] : [`PartOf=${spec.partOf}`]),
    '',
    '[Service]',
    'Type=simple',
    `ExecStart=${spec.execStart}`,
    ...(spec.execStop === undefined ? [] : [`ExecStop=${spec.execStop}`]),
    ...(spec.user === undefined ? [] : [`User=${spec.user}`]),
    'Restart=on-failure',
    '',
    '[Install]',
    `WantedBy=${spec.wantedBy ?? 'multi-user.target'}`,
    '',
  ].join('\n');
}
