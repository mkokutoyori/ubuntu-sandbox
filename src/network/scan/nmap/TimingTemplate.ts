export interface TimingTemplate {
  readonly level: 0 | 1 | 2 | 3 | 4 | 5;
  readonly names: readonly string[];
  readonly minRttTimeoutUs: number;
  readonly maxRttTimeoutUs: number;
  readonly initialRttTimeoutUs: number;
  readonly scanDelayUs: number;
  readonly maxParallelism: number;
  readonly serviceParallelism: number;
}

const DEFAULT_MAX_PARALLELISM = 300;

const NORMAL_TIMING: TimingTemplate = {
  level: 3, names: ['3', 'normal'],
  minRttTimeoutUs: 100_000, maxRttTimeoutUs: 10_000_000, initialRttTimeoutUs: 1_000_000,
  scanDelayUs: 0, maxParallelism: DEFAULT_MAX_PARALLELISM, serviceParallelism: 20,
};

const TIMING_TEMPLATES: readonly TimingTemplate[] = [
  {
    ...NORMAL_TIMING, level: 0, names: ['0', 'paranoid'], scanDelayUs: 300_000_000,
    initialRttTimeoutUs: 300_000_000, maxRttTimeoutUs: 300_000_000, maxParallelism: 1, serviceParallelism: 1,
  },
  {
    ...NORMAL_TIMING, level: 1, names: ['1', 'sneaky'], scanDelayUs: 15_000_000,
    initialRttTimeoutUs: 15_000_000, maxRttTimeoutUs: 15_000_000, maxParallelism: 1, serviceParallelism: 1,
  },
  {
    ...NORMAL_TIMING, level: 2, names: ['2', 'polite'], scanDelayUs: 400_000, maxParallelism: 1, serviceParallelism: 1,
  },
  NORMAL_TIMING,
  {
    ...NORMAL_TIMING, level: 4, names: ['4', 'aggressive'],
    maxRttTimeoutUs: 1_250_000, initialRttTimeoutUs: 500_000, serviceParallelism: 30,
  },
  {
    ...NORMAL_TIMING, level: 5, names: ['5', 'insane'],
    minRttTimeoutUs: 50_000, maxRttTimeoutUs: 300_000, initialRttTimeoutUs: 250_000, serviceParallelism: 40,
  },
];

export const DEFAULT_TIMING = NORMAL_TIMING;

export function timingTemplateNamed(spec: string): TimingTemplate | null {
  const wanted = spec.toLowerCase();
  return TIMING_TEMPLATES.find((template) => template.names.includes(wanted)
    || (/^[0-5]/.test(wanted) && template.names[0] === wanted[0])) ?? null;
}
