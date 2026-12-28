import { strerror } from '@/network/core/Errno';
import { simulationNowMs } from '@/network/core/SystemClock';

import {
  NMAP_USAGE, NmapImmediateOutput, NmapOptionError, parseNmapArgs,
} from './NmapOptions';
import { scan } from './ScanEngine';
import {
  bannerLine, renderNormal, renderNormalFile, renderGreppable, totalSeconds, type NmapClock,
} from './NmapFormatter';
import { renderXml } from './NmapXml';
import { buildScanProbes, type ScanHost } from './NmapProbes';
import { IPAddress } from '@/network/core/types';
import {
  parseTargetSpec, randomTargets, readHostSpecs, type OctetSet,
} from './TargetSpec';
import { interfacesOf, renderIfList } from './NmapIfList';

export interface NmapRunResult {
  output: string;
  normal: string;
  greppable: string | null;
  xml: string | null;
  outputNormalPath: string | null;
  outputGreppablePath: string | null;
  outputXmlPath: string | null;
}

/**
 * `nmap` du premier argument au texte rendu. Les deux plateformes lisent
 * ce corps : ce que la machine EMET est decide par le `ScanHost` qu'elle
 * fournit, ce qu'elle ECRIT reste a l'appelant, un fichier ne s'ecrivant
 * pas de la meme facon sous Linux et sous Windows.
 */
export async function runNmap(host: ScanHost, args: string[]): Promise<NmapRunResult> {
  const refuse = (line: string): NmapRunResult => ({
    output: line, normal: line, greppable: null, xml: null,
    outputNormalPath: null, outputGreppablePath: null, outputXmlPath: null,
  });

  let options;
  try {
    options = parseNmapArgs(args, host.privileged);
  } catch (e) {
    // Une option refusee n'est pas un balayage rate, c'est un balayage
    // qui n'a pas eu lieu : rien n'est emis et aucun fichier n'est ecrit.
    // `-h` et `-V` sortent par le meme chemin, pour la meme raison.
    const text = e instanceof NmapOptionError ? e.lines.join('\n')
      : e instanceof NmapImmediateOutput ? e.text
        : null;
    if (text === null) throw e;
    return refuse(text);
  }

  const clock: NmapClock = (format, atMs) => host.localTime(format, atMs);
  if (options.fatalAfterBanner !== undefined) {
    return refuse([
      ...options.warnings, bannerLine(clock, (host.nowMs ?? simulationNowMs)()), options.fatalAfterBanner, 'QUITTING!',
    ].join('\n'));
  }

  const interfaces = interfacesOf(host.device);

  if (options.ifList) {
    return refuse(renderIfList(interfaces, host.routes?.() ?? []));
  }

  if (options.device !== undefined) {
    const chosen = interfaces.find((i) => i.name === options.device);
    if (!chosen || chosen.ip === null) {
      return refuse('I cannot figure out what source address to use for device'
        + ` ${options.device}, does it even exist?`);
    }
  }

  if (options.inputFile !== undefined) {
    const text = host.readFile(options.inputFile);
    if (text === null) {
      return refuse(`Failed to open input file ${options.inputFile}`
        + ` for reading: ${host.readFailure?.(options.inputFile) ?? strerror('ENOENT')}`);
    }
    options.targets = [...options.targets, ...readHostSpecs(text)];
  }

  const excludeSpecs = [...(options.excludeSpecs ?? [])];
  if (options.excludeFile !== undefined) {
    const text = host.readFile(options.excludeFile);
    if (text === null) {
      return refuse(`Failed to open exclude file ${options.excludeFile}`
        + ` for reading: ${host.readFailure?.(options.excludeFile) ?? strerror('ENOENT')}`);
    }
    excludeSpecs.push(...readHostSpecs(text));
  }
  if (excludeSpecs.length > 0) {
    const parsed: OctetSet[] = [];
    for (const spec of excludeSpecs) {
      const octets = parseTargetSpec(spec);
      if (octets === null) return refuse(`Invalid address specification: ${spec}`);
      parsed.push(octets);
    }
    options.excluded = parsed;
  }

  if (options.randomTargets !== undefined) {
    options.targets = [
      ...options.targets,
      ...randomTargets(options.randomTargets, options.excluded ?? []),
    ];
  }

  if (options.targets.length === 0) return refuse(NMAP_USAGE);

  const scanProbes = buildScanProbes(host, options.noDns, options.ipv6);
  for (const decoy of options.decoys ?? []) {
    if (decoy.kind === 'me' || IPAddress.tryParse(decoy.ip) !== null) continue;
    const resolved = await scanProbes.resolveTarget(decoy.ip);
    if (!resolved) {
      return refuse(`Failed to resolve decoy host "${decoy.ip}":`
        + ' Name or service not known');
    }
    decoy.ip = resolved.ip;
  }

  const commandLine = `nmap ${args.join(' ')}`;
  const report = await scan(options, scanProbes);

  return {
    output: renderNormal(report, options, commandLine, clock),
    normal: renderNormalFile(report, options, commandLine, clock),
    greppable: options.outputGreppable ? renderGreppable(report, commandLine, clock) : null,
    xml: options.outputXml
      ? renderXml(report, options, commandLine, totalSeconds(report), clock) : null,
    outputNormalPath: options.outputNormal ?? null,
    outputGreppablePath: options.outputGreppable ?? null,
    outputXmlPath: options.outputXml ?? null,
  };
}
