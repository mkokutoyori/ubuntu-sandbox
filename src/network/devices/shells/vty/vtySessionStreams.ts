import type { IRouterShell } from '../IRouterShell';

type LineSink = (line: string) => void;

export type VtyStreamShell = Pick<IRouterShell, 'receivesAsyncOutput' | 'setAsyncOutputLive' | 'releaseDebugSource' | 'releaseCommandTable'>;

export interface VtyDebugSource {
  subscribe(listener: LineSink): () => void;
}

export interface VtySyslogSource {
  subscribeMonitor(listener: LineSink): () => void;
}

export interface VtyStreamSources {
  debug(): VtyDebugSource | null;
  syslog(): VtySyslogSource | null;
}

export function vtySessionStreams(shell: VtyStreamShell, sources: VtyStreamSources): {
  subscribeAsyncOutput(sink: LineSink): () => void;
  dispose(): void;
} {
  return {
    subscribeAsyncOutput: (sink) => {
      const offs = [
        sources.debug()?.subscribe((line) => {
          if (shell.receivesAsyncOutput?.().debug) sink(line);
        }),
        sources.syslog()?.subscribeMonitor((line) => {
          if (shell.receivesAsyncOutput?.().syslog) sink(line);
        }),
      ];
      shell.setAsyncOutputLive?.(true);
      return () => {
        shell.setAsyncOutputLive?.(false);
        for (const off of offs) off?.();
      };
    },
    dispose: () => {
      shell.releaseDebugSource?.();
      shell.releaseCommandTable?.();
    },
  };
}
