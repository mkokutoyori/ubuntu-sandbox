import { ecnPolicyOfSetting, type TcpEcnPolicy } from '@/network/tcp/TcpEcn';
import type { TcpOptionPolicy } from '@/network/tcp/TcpStack';
import { TCP_INITIAL_RTO_MS } from '@/network/tcp/RttEstimator';
import { modelledRetransmitTimeoutMs, type TcpRetryPolicy } from '@/network/tcp/TcpRetryPolicy';

export const LINUX_RTO_MIN_MS = 200;
export const LINUX_RTO_MAX_MS = 120_000;
const KERNEL_HZ = 250;

export interface KernelIpFacts {
  readonly forwarding: boolean;
  readonly defaultTtl: number;
  readonly rtoMinMs: number;
  readonly rtoMaxMs: number;
}

export interface KernelIpFactsSource {
  getKernelIpFacts(): KernelIpFacts;
}

export interface KernelByteKnob {
  readonly name: string;
  readonly initial: number;
  readonly minimum: number;
  readonly maximum: number;
  readonly minimumFrom?: string;
  readonly maximumFrom?: string;
}

export const LINUX_IPV4_KNOBS: readonly KernelByteKnob[] = [
  { name: 'tcp_ecn', initial: 2, minimum: 0, maximum: 255 },
  { name: 'tcp_ecn_fallback', initial: 1, minimum: 0, maximum: 255 },
  { name: 'tcp_sack', initial: 1, minimum: 0, maximum: 255 },
  { name: 'tcp_timestamps', initial: 1, minimum: 0, maximum: 255 },
  { name: 'tcp_window_scaling', initial: 1, minimum: 0, maximum: 255 },
  { name: 'tcp_slow_start_after_idle', initial: 1, minimum: 0, maximum: 255 },
  { name: 'tcp_fastopen', initial: 1, minimum: 0, maximum: 0x7fffffff },
  { name: 'tcp_syncookies', initial: 1, minimum: 0, maximum: 2 },
  { name: 'tcp_tw_reuse', initial: 2, minimum: 0, maximum: 2 },
  { name: 'tcp_fin_timeout', initial: 60, minimum: 0, maximum: Math.floor(2_147_483_647 / KERNEL_HZ) },
  { name: 'ip_default_ttl', initial: 64, minimum: 1, maximum: 255 },
  { name: 'ip_nonlocal_bind', initial: 0, minimum: 0, maximum: 255 },
  { name: 'tcp_syn_retries', initial: 6, minimum: 1, maximum: 127 },
  { name: 'tcp_synack_retries', initial: 5, minimum: 0, maximum: 255 },
  { name: 'tcp_retries1', initial: 3, minimum: 0, maximum: 255 },
  { name: 'tcp_retries2', initial: 15, minimum: 0, maximum: 255 },
];

export const LINUX_CORE_KNOBS: readonly KernelByteKnob[] = [
  { name: 'somaxconn', initial: 4096, minimum: 0, maximum: 2_147_483_647 },
  { name: 'rmem_default', initial: 212992, minimum: 0, maximum: 2_147_483_647 },
  { name: 'wmem_default', initial: 212992, minimum: 0, maximum: 2_147_483_647 },
  { name: 'rmem_max', initial: 212992, minimum: 0, maximum: 2_147_483_647 },
  { name: 'wmem_max', initial: 212992, minimum: 0, maximum: 2_147_483_647 },
];

export const LINUX_KERNEL_KNOBS: readonly KernelByteKnob[] = [
  { name: 'dmesg_restrict', initial: 1, minimum: 0, maximum: 1 },
  { name: 'kptr_restrict', initial: 1, minimum: 0, maximum: 2 },
  { name: 'printk_ratelimit', initial: 5, minimum: 0, maximum: Math.floor(2_147_483_647 / KERNEL_HZ) },
  { name: 'printk_ratelimit_burst', initial: 10, minimum: -2_147_483_648, maximum: 2_147_483_647 },
  { name: 'randomize_va_space', initial: 2, minimum: -2_147_483_648, maximum: 2_147_483_647 },
  { name: 'sysrq', initial: 176, minimum: 0, maximum: 2_147_483_647 },
  { name: 'yama/ptrace_scope', initial: 1, minimum: 0, maximum: 3 },
];

export const LINUX_VM_KNOBS: readonly KernelByteKnob[] = [
  { name: 'max_map_count', initial: 1048576, minimum: 0, maximum: 2_147_483_647 },
  { name: 'mmap_min_addr', initial: 65536, minimum: 0, maximum: 2_147_483_647 },
];

export interface KernelStringKnob {
  readonly name: string;
  readonly initial: string;
  readonly allowed: readonly string[];
}

export const DEFAULT_QDISC_FALLBACK = 'fq_codel';

export const LINUX_CORE_STRING_KNOBS: readonly KernelStringKnob[] = [
  { name: 'default_qdisc', initial: DEFAULT_QDISC_FALLBACK, allowed: ['pfifo_fast', 'fq_codel', 'fq', 'codel', 'sfq', 'cake'] },
];

export class KernelStringStore {
  private readonly values: Map<string, string>;

  constructor(private readonly knobs: readonly KernelStringKnob[]) {
    this.values = new Map(knobs.map((knob) => [knob.name, knob.initial]));
  }

  get(name: string): string {
    return this.values.get(name) ?? '';
  }

  write(name: string, text: string): boolean {
    const knob = this.knobs.find((candidate) => candidate.name === name);
    const value = text.trim();
    if (knob === undefined || !knob.allowed.includes(value)) return false;
    this.values.set(name, value);
    return true;
  }
}

export interface KernelVectorKnob {
  readonly name: string;
  readonly initial: readonly number[];
  readonly unordered?: boolean;
}

export const LINUX_KERNEL_VECTOR_KNOBS: readonly KernelVectorKnob[] = [
  { name: 'printk', initial: [4, 4, 1, 7], unordered: true },
];

export const LINUX_IPV4_VECTOR_KNOBS: readonly KernelVectorKnob[] = [
  { name: 'tcp_rmem', initial: [4096, 131072, 6291456] },
  { name: 'tcp_wmem', initial: [4096, 16384, 4194304] },
];

export class KernelVectorStore {
  private readonly values: Map<string, number[]>;

  constructor(private readonly knobs: readonly KernelVectorKnob[]) {
    this.values = new Map(knobs.map((knob) => [knob.name, [...knob.initial]]));
  }

  get(name: string): readonly number[] {
    return this.values.get(name) ?? [];
  }

  text(name: string): string {
    return this.get(name).join('\t');
  }

  write(name: string, text: string): boolean {
    const knob = this.knobs.find((candidate) => candidate.name === name);
    const fields = text.trim().split(/\s+/);
    if (knob === undefined || fields.length !== knob.initial.length || !fields.every((field) => /^\d+$/.test(field))) return false;
    const numbers = fields.map(Number);
    if (knob.unordered !== true && numbers.some((value, index) => index > 0 && value < numbers[index - 1])) return false;
    this.values.set(name, numbers);
    return true;
  }
}

export class KernelKnobStore {
  private readonly values: Map<string, number>;

  constructor(private readonly knobs: readonly KernelByteKnob[]) {
    this.values = new Map(knobs.map((knob) => [knob.name, knob.initial]));
  }

  has(name: string): boolean {
    return this.values.has(name);
  }

  get(name: string): number {
    return this.values.get(name) ?? 0;
  }

  set(name: string, value: number): boolean {
    const knob = this.knobs.find((candidate) => candidate.name === name);
    if (knob === undefined) return false;
    const minimum = knob.minimumFrom === undefined ? knob.minimum : this.get(knob.minimumFrom);
    const maximum = knob.maximumFrom === undefined ? knob.maximum : this.get(knob.maximumFrom);
    if (value < minimum || value > maximum) return false;
    this.values.set(name, value);
    return true;
  }

  write(name: string, text: string): boolean {
    const value = text.trim();
    return /^\d+$/.test(value) && this.set(name, Number(value));
  }
}

export class LinuxCoreSettings extends KernelKnobStore {
  constructor() {
    super(LINUX_CORE_KNOBS);
  }

  get listenBacklogLimit(): number {
    return this.get('somaxconn');
  }
}

export const LINUX_FS_KNOBS: readonly KernelByteKnob[] = [
  { name: 'protected_hardlinks', initial: 1, minimum: 0, maximum: 1 },
  { name: 'protected_symlinks', initial: 1, minimum: 0, maximum: 1 },
  { name: 'protected_regular', initial: 2, minimum: 0, maximum: 2 },
  { name: 'protected_fifos', initial: 1, minimum: 0, maximum: 2 },
];

export class LinuxFsSettings extends KernelKnobStore {
  constructor() {
    super(LINUX_FS_KNOBS);
  }
}

export class LinuxVmSettings extends KernelKnobStore {
  constructor() {
    super(LINUX_VM_KNOBS);
  }
}


export class LinuxKernelSettings extends KernelKnobStore {
  constructor() {
    super(LINUX_KERNEL_KNOBS);
  }
}

export class LinuxIpv4Settings extends KernelKnobStore {
  constructor() {
    super(LINUX_IPV4_KNOBS);
  }

  get ecnPolicy(): TcpEcnPolicy {
    return ecnPolicyOfSetting(this.get('tcp_ecn'));
  }

  get ecnFallsBack(): boolean {
    return this.get('tcp_ecn_fallback') !== 0;
  }

  get optionPolicy(): TcpOptionPolicy {
    return {
      sack: this.get('tcp_sack') !== 0,
      timestamps: this.get('tcp_timestamps') !== 0,
      windowScaling: this.get('tcp_window_scaling') !== 0,
    };
  }

  get retryPolicy(): TcpRetryPolicy {
    const timeoutOf = (retries: number) => modelledRetransmitTimeoutMs(retries, LINUX_RTO_MIN_MS, LINUX_RTO_MAX_MS);
    return {
      initialRtoMs: TCP_INITIAL_RTO_MS,
      rtoFloor: { granularityMs: LINUX_RTO_MIN_MS, minRtoMs: 0 },
      maxRtoMs: LINUX_RTO_MAX_MS,
      activeOpen: { kind: 'retransmissions', count: this.get('tcp_syn_retries') },
      passiveOpen: { kind: 'retransmissions', count: this.get('tcp_synack_retries') },
      established: { kind: 'elapsed', ms: timeoutOf(this.get('tcp_retries2')), atExpiry: true },
      delivery: { kind: 'elapsed', ms: timeoutOf(this.get('tcp_retries1')), atExpiry: true },
      windowProbe: { form: 'old-sequence', unanswered: this.get('tcp_retries2') },
    };
  }

  get timeWaitReuse(): number {
    return this.get('tcp_tw_reuse');
  }

  get finWaitTimeoutMs(): number {
    return this.get('tcp_fin_timeout') * 1000;
  }

  get restartsAfterIdle(): boolean {
    return this.get('tcp_slow_start_after_idle') !== 0;
  }

  get bindsNonlocal(): boolean {
    return this.get('ip_nonlocal_bind') !== 0;
  }

  get defaultTtl(): number {
    return this.get('ip_default_ttl');
  }

  kernelIpFacts(forwarding: boolean): KernelIpFacts {
    return {
      forwarding,
      defaultTtl: this.defaultTtl,
      rtoMinMs: LINUX_RTO_MIN_MS,
      rtoMaxMs: LINUX_RTO_MAX_MS,
    };
  }
}

export const STANDALONE_KERNEL_IP_FACTS: KernelIpFacts = new LinuxIpv4Settings().kernelIpFacts(false);
