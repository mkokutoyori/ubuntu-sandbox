import type { AutomationEngine } from '../../../automation/AutomationEngine';
import type { AutomationAction, AutomationStitch } from '../../../automation/AutomationTypes';

const NO_RELAY = 'relayed to: 0 relayed from: 0';
const METHODS = ['post', 'put', 'get', 'patch', 'delete'];
const DELIVERY_FLAGS: ReadonlyArray<readonly [string, number]> = [
  ['email', 10], ['fortiexplorer-notification', 1], ['alert', 0], ['disable-ssid', 7], ['quarantine', 7],
  ['quarantine-forticlient', 4], ['quarantine-nsx', 4], ['ban-ip', 7], ['aws-lambda', 11], ['webhook', 11],
  ['cli-script', 10], ['azure-function', 11], ['google-cloud-function', 11], ['alicloud-function', 11],
];

function actionSettings(action: AutomationAction): string[] {
  if (action.email !== undefined) {
    return [
      `subject: ${action.email.subject}`, `body: ${action.email.message}`, `sender:${action.email.from}`,
      `mailto:${action.email.to.map(address => `${address};`).join('')}`,
    ];
  }
  if (action.webhook !== undefined) {
    const hook = action.webhook;
    return [
      `proto:${hook.protocol === 'https' ? 1 : 0} method:${METHODS.indexOf(hook.method)} port:${hook.port}`,
      `uri: ${hook.uri}`, `http body: ${hook.body}`, 'headers:',
      ...hook.headers.map((header, index) => `${index}. ${header.key}:${header.value}`),
    ];
  }
  return [];
}

function settingsOf(engine: AutomationEngine, stitch: AutomationStitch): string[] {
  return [
    `stitch: ${stitch.name}`,
    '\tdestinations: all',
    `\ttrigger: ${stitch.trigger}`,
    `\tlocal hit: ${engine.runsOf(stitch.name).hits} ${NO_RELAY}`,
    '\tactions:',
    ...stitch.steps.flatMap(step => {
      const action = engine.action(step.action);
      if (action === undefined) return [];
      return [
        `\t\t${action.name} type:${action.type} interval:${action.minimumIntervalSec}`,
        `\t\t\tdelay:${step.delaySec} required:${step.required ? 'yes' : 'no'}`,
        ...actionSettings(action).map(line => `\t\t\t${line}`),
      ];
    }),
  ];
}

export function renderAutodSettings(engine: AutomationEngine): string {
  const activated = engine.activated();
  return [
    'csf: disabled \troot:no',
    `total stitches activated: ${activated.length}`,
    ...activated.flatMap(stitch => ['', ...settingsOf(engine, stitch)]),
  ].join('\n');
}

function statisticsOf(engine: AutomationEngine, stitch: AutomationStitch, when: (at: number | null) => string): string[] {
  const run = engine.runsOf(stitch.name);
  const next = engine.nextRunOf(stitch);
  return [
    `stitch: ${stitch.name}${next === null ? '' : ' (scheduled)'}`,
    `\tlocal hit: ${run.hits} ${NO_RELAY}`,
    `\tlast trigger:${when(run.lastAt)}`,
    '\tlast relay:',
    '\tactions:',
    ...stitch.steps.flatMap(step => {
      const ran = engine.actionRunsOf(stitch.name, step.action);
      return [
        `\t\t${step.action}:`,
        `\t\t\tdone: ${ran.hits} ${NO_RELAY}`,
        `\t\t\tlast trigger:${when(ran.lastAt)}`,
        '\t\t\tlast relay:',
      ];
    }),
  ];
}

export function renderAutodStatistics(engine: AutomationEngine, when: (at: number | null) => string): string {
  const activated = engine.activated();
  const byMessage = new Map<number, string[]>();
  for (const stitch of activated) {
    for (const id of engine.trigger(stitch.trigger)?.logIds ?? []) byMessage.set(id, [...byMessage.get(id) ?? [], stitch.name]);
  }
  const deliveries = DELIVERY_FLAGS.map(([type, flags]) => ({ type, flags, ...engine.deliveriesOf(type) }));
  const sum = (pick: (row: typeof deliveries[number]) => number): number => deliveries.reduce((total, row) => total + pick(row), 0);
  return [
    ...activated.flatMap(stitch => [...statisticsOf(engine, stitch, when), '']),
    'logid2stitch mapping:',
    ...[...byMessage].sort(([a], [b]) => a - b).flatMap(([id, names]) => [
      `id:${id}  local hit: ${engine.hitsOfMessage(id)} ${NO_RELAY}`, ...names.map(name => `\t${name}`),
    ]),
    '',
    'action run cfg&stats:',
    `total:${sum(row => row.total)} cur:${sum(row => row.running)} done:${sum(row => row.done)} drop:${sum(row => row.dropped)}`,
    ...deliveries.flatMap(row => [
      `\t${row.type}:`, `\t\tflags:${row.flags}`,
      `\t\tstats: total:${row.total} cur:${row.running} done:${row.done} drop:${row.dropped}`,
    ]),
  ].join('\n');
}
