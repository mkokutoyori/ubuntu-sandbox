export type SmbSettingValue = boolean | number | string;

export type SmbSettingKind = 'boolean' | 'unsigned' | 'string';

export interface SmbSettingDefinition {
  readonly name: string;
  readonly kind: SmbSettingKind;
  readonly initial: SmbSettingValue;
  readonly registryValue?: string;
}

export interface SmbParameterStore {
  read(name: string): number | undefined;
  write(name: string, value: number): void;
}

export type SmbSettingResult = { ok: true } | { ok: false; message: string };

export abstract class SmbConfiguration {
  private readonly values = new Map<string, SmbSettingValue>();

  protected constructor(private readonly settings: readonly SmbSettingDefinition[], private readonly store?: SmbParameterStore) {
    for (const setting of settings) this.values.set(setting.name, setting.initial);
  }

  private settingNamed(name: string): SmbSettingDefinition | undefined {
    return this.settings.find((setting) => setting.name.toLowerCase() === name.toLowerCase());
  }

  snapshot(): Array<[string, SmbSettingValue]> {
    return this.settings.map((setting) => [setting.name, this.valueOf(setting)]);
  }

  get(name: string): SmbSettingValue | undefined {
    const setting = this.settingNamed(name);
    return setting === undefined ? undefined : this.valueOf(setting);
  }

  private valueOf(setting: SmbSettingDefinition): SmbSettingValue {
    const stored = setting.registryValue === undefined ? undefined : this.store?.read(setting.registryValue);
    return stored === undefined ? this.values.get(setting.name) ?? setting.initial : stored !== 0;
  }

  set(name: string, value: SmbSettingValue): SmbSettingResult {
    const setting = this.settingNamed(name);
    if (setting === undefined) return { ok: false, message: `A parameter cannot be found that matches parameter name '${name}'.` };
    if (setting.kind === 'boolean' && typeof value !== 'boolean') return { ok: false, message: `Cannot convert value "${String(value)}" to type "System.Boolean".` };
    if (setting.kind === 'unsigned' && !(typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 4294967295)) {
      return { ok: false, message: `Cannot convert value "${String(value)}" to type "System.UInt32".` };
    }
    if (setting.kind === 'string' && typeof value !== 'string') return { ok: false, message: `Cannot convert value "${String(value)}" to type "System.String".` };
    if (setting.registryValue !== undefined && this.store !== undefined) this.store.write(setting.registryValue, value === true ? 1 : 0);
    else this.values.set(setting.name, value);
    return { ok: true };
  }
}
