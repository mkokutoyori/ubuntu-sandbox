import { ipv4ToBytes, u16, u32 } from '@/network/core/WireBytes';
import {
  NETFLOW_V9_TEMPLATE_FIELDS, type NetFlowV5Packet, type NetFlowV5Record, type NetFlowV9DataFlowSet, type NetFlowV9Packet, type NetFlowV9TemplateFlowSet,
} from './types';

const FLOW_SET_HEADER_BYTES = 4;
const ALIGNMENT_BYTES = 4;

function v5Record(record: NetFlowV5Record): number[] {
  return [
    ...ipv4ToBytes(record.sourceIp), ...ipv4ToBytes(record.destinationIp), ...ipv4ToBytes(record.nextHopIp),
    ...u16(record.inputIfIndex & 0xffff), ...u16(record.outputIfIndex & 0xffff),
    ...u32(record.packets >>> 0), ...u32(record.octets >>> 0), ...u32(record.firstSwitchedMs >>> 0), ...u32(record.lastSwitchedMs >>> 0),
    ...u16(record.sourcePort), ...u16(record.destinationPort),
    0, record.tcpFlags & 0xff, record.protocol & 0xff, record.tos & 0xff,
    ...u16(record.sourceAs & 0xffff), ...u16(record.destinationAs & 0xffff), record.sourceMask & 0xff, record.destinationMask & 0xff, 0, 0,
  ];
}

export function netflowV5Bytes(packet: NetFlowV5Packet): number[] {
  const header = packet.header;
  return [
    ...u16(header.version), ...u16(packet.records.length), ...u32(header.sysUptimeMs >>> 0), ...u32(header.unixSecs >>> 0), ...u32(header.unixNsecs >>> 0),
    ...u32(header.flowSequence >>> 0), header.engineType & 0xff, header.engineId & 0xff, ...u16(header.samplingInterval & 0xffff),
    ...packet.records.flatMap(v5Record),
  ];
}

function v9Field(record: NetFlowV5Record, type: number, length: number): number[] {
  const values: Readonly<Record<number, number[]>> = {
    8: ipv4ToBytes(record.sourceIp), 12: ipv4ToBytes(record.destinationIp), 15: ipv4ToBytes(record.nextHopIp),
    10: u32(record.inputIfIndex >>> 0), 14: u32(record.outputIfIndex >>> 0), 2: u32(record.packets >>> 0), 1: u32(record.octets >>> 0),
    22: u32(record.firstSwitchedMs >>> 0), 21: u32(record.lastSwitchedMs >>> 0), 7: u16(record.sourcePort), 11: u16(record.destinationPort),
    6: [record.tcpFlags & 0xff], 4: [record.protocol & 0xff], 5: [record.tos & 0xff],
  };
  return (values[type] ?? new Array<number>(length).fill(0)).slice(0, length);
}

function aligned(bytes: number[]): number[] {
  const padding = (ALIGNMENT_BYTES - (bytes.length % ALIGNMENT_BYTES)) % ALIGNMENT_BYTES;
  return [...bytes, ...new Array<number>(padding).fill(0)];
}

function templateFlowSet(flowSet: NetFlowV9TemplateFlowSet): number[] {
  const body = flowSet.templates.flatMap((template) => [
    ...u16(template.templateId), ...u16(template.fields.length), ...template.fields.flatMap((field) => [...u16(field.type), ...u16(field.length)]),
  ]);
  return [...u16(flowSet.flowSetId), ...u16(FLOW_SET_HEADER_BYTES + body.length), ...body];
}

function dataFlowSet(flowSet: NetFlowV9DataFlowSet): number[] {
  return encodedFlowSet(flowSet.flowSetId, flowSet.records.flatMap((record) => NETFLOW_V9_TEMPLATE_FIELDS.flatMap((field) => v9Field(record, field.type, field.length))));
}

function encodedFlowSet(flowSetId: number, records: readonly number[]): number[] {
  const body = aligned([...records]);
  return [...u16(flowSetId), ...u16(FLOW_SET_HEADER_BYTES + body.length), ...body];
}

export function netflowV9Bytes(packet: NetFlowV9Packet): number[] {
  const header = packet.header;
  return [
    ...u16(header.version), ...u16(header.count), ...u32(header.sysUptimeMs >>> 0), ...u32(header.unixSecs >>> 0),
    ...u32(header.packetSequence >>> 0), ...u32(header.sourceId >>> 0),
    ...packet.flowSets.flatMap((flowSet) => ('templates' in flowSet ? templateFlowSet(flowSet) : 'encoded' in flowSet ? encodedFlowSet(flowSet.flowSetId, flowSet.encoded) : dataFlowSet(flowSet))),
  ];
}
