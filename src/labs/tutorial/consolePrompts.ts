export type NetworkConsole = 'fortios' | 'ios';

interface FortiLevel { readonly kind: 'config' | 'edit'; readonly label: string }

class FortiPrompt {
  private readonly levels: FortiLevel[] = [];
  private hostname: string;
  private inGlobal = false;

  constructor(initialHostname: string) { this.hostname = initialHostname; }

  prompt(): string {
    const top = this.levels[this.levels.length - 1];
    return top === undefined ? `${this.hostname} # ` : `${this.hostname} (${top.label}) # `;
  }

  type(command: string): void {
    if (command.includes('?')) return;
    const words = command.trim().split(/\s+/);
    const verb = words[0];
    if (verb === 'config') {
      this.levels.push({ kind: 'config', label: words[words.length - 1] });
      this.inGlobal = words.slice(1).join(' ') === 'system global';
    } else if (verb === 'edit') {
      this.levels.push({ kind: 'edit', label: (words[1] ?? '').replace(/"/g, '') });
    } else if (verb === 'next') {
      if (this.levels[this.levels.length - 1]?.kind === 'edit') this.levels.pop();
    } else if (verb === 'end') {
      while (this.levels.length > 0 && this.levels[this.levels.length - 1].kind === 'edit') this.levels.pop();
      this.levels.pop();
      this.inGlobal = false;
    } else if (verb === 'abort') {
      this.levels.length = 0;
      this.inGlobal = false;
    } else if (verb === 'set' && this.inGlobal && words[1] === 'hostname' && words[2] !== undefined) {
      this.hostname = words[2].replace(/"/g, '');
    }
  }
}

const IOS_SUBMODES: Readonly<Record<string, string>> = {
  interface: 'config-if', router: 'config-router', line: 'config-line', 'ip dhcp pool': 'dhcp-config', 'ip access-list': 'config-ext-nacl',
};

class IosPrompt {
  private mode: 'user' | 'privileged' | 'config' | string = 'user';
  private hostname: string;

  constructor(initialHostname: string) { this.hostname = initialHostname; }

  prompt(): string {
    if (this.mode === 'user') return `${this.hostname}> `;
    if (this.mode === 'privileged') return `${this.hostname}# `;
    if (this.mode === 'config') return `${this.hostname}(config)# `;
    return `${this.hostname}(${this.mode})# `;
  }

  type(command: string): void {
    const text = command.trim().replace(/\s+/g, ' ');
    if (this.mode === 'user') { if (text === 'enable') this.mode = 'privileged'; return; }
    if (text === 'end') { this.mode = 'privileged'; return; }
    if (text === 'disable' && this.mode === 'privileged') { this.mode = 'user'; return; }
    if (text === 'configure terminal' && this.mode === 'privileged') { this.mode = 'config'; return; }
    if (text === 'exit') { this.mode = this.mode === 'config' ? 'privileged' : this.mode === 'privileged' ? 'user' : 'config'; return; }
    const hostnameCommand = /^hostname (\S+)$/.exec(text);
    if (hostnameCommand !== null && this.mode === 'config') { this.hostname = hostnameCommand[1]; return; }
    if (this.mode === 'config' || this.mode.startsWith('config-') || this.mode === 'dhcp-config') {
      const entry = Object.entries(IOS_SUBMODES).find(([prefix]) => text === prefix || text.startsWith(`${prefix} `));
      if (entry !== undefined) this.mode = entry[1];
    }
  }
}

export class ConsolePrompts {
  private readonly consoles = new Map<string, FortiPrompt | IosPrompt>();

  private of(kind: NetworkConsole, device: string): FortiPrompt | IosPrompt {
    let console = this.consoles.get(device);
    if (console === undefined) {
      console = kind === 'fortios' ? new FortiPrompt(device) : new IosPrompt(device);
      this.consoles.set(device, console);
    }
    return console;
  }

  promptsFor(kind: NetworkConsole, device: string, commands: readonly string[]): string[] {
    const console = this.of(kind, device);
    return commands.map((command) => {
      const prompt = console.prompt();
      console.type(command);
      return prompt;
    });
  }
}
