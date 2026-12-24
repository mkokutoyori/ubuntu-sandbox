import json
import re
import struct
import sys


def pcap_packets(data):
    little = data[:4] in (b'\xd4\xc3\xb2\xa1', b'\x4d\x3c\xb2\xa1')
    end = '<' if little else '>'
    snaplen = struct.unpack(end + 'I', data[16:20])[0]
    link = struct.unpack(end + 'I', data[20:24])[0]
    at = 24
    while at < len(data):
        _, _, captured, _ = struct.unpack(end + 'IIII', data[at:at + 16])
        at += 16
        yield link, data[at:at + min(captured, snaplen)]
        at += captured


def pcapng_packets(data):
    at = 0
    link = 1
    while at + 12 <= len(data):
        kind, size = struct.unpack('<II', data[at:at + 8])
        body = data[at + 8:at + size - 4]
        if kind == 1:
            link = struct.unpack('<H', body[:2])[0]
        elif kind == 6:
            captured = struct.unpack('<I', body[12:16])[0]
            yield link, body[20:20 + captured]
        at += size


def packets(path):
    data = open(path, 'rb').read()
    if data[:4] == b'\x0a\x0d\x0d\x0a':
        return pcapng_packets(data)
    return pcap_packets(data)


def tcp_payload(link, packet):
    offset = {1: 14, 9: 4, 101: 0, 113: 16}.get(link, 14)
    if packet[offset] >> 4 != 4 or packet[offset + 9] != 6:
        return None
    header = (packet[offset] & 15) * 4
    total = struct.unpack('>H', packet[offset + 2:offset + 4])[0]
    tcp = offset + header
    ports = struct.unpack('>HH', packet[tcp:tcp + 4])
    data_offset = (packet[tcp + 12] >> 4) * 4
    declared = total - header - data_offset
    source = '.'.join(str(b) for b in packet[offset + 12:offset + 16])
    destination = '.'.join(str(b) for b in packet[offset + 16:offset + 20])
    return source, destination, ports, packet[tcp + data_offset:], declared


def records(path):
    lines = open(path, encoding='utf-8', errors='replace').read().split('\n')
    starts = [i for i, line in enumerate(lines) if re.match(r'^\s+\d+\s+\d\d:\d\d:\d\d', line)]
    for index, start in enumerate(starts):
        stop = starts[index + 1] if index + 1 < len(starts) else len(lines)
        body = lines[start:stop]
        while body and body[-1] == '':
            body.pop()
        joined = '\n'.join(body)
        found = list(re.finditer(r', length \d+: ', joined))
        yield joined[found[-1].end():] if found else None


capture, output, label = sys.argv[1], sys.argv[2], sys.argv[3]
result = []
for (link, packet), text in zip(packets(capture), records(output)):
    extracted = tcp_payload(link, packet)
    if extracted is None or text is None:
        continue
    source, destination, ports, payload, declared = extracted
    result.append({'capture': label, 'source': source, 'destination': destination, 'sourcePort': ports[0], 'destinationPort': ports[1], 'length': declared, 'hex': payload.hex(), 'text': text})
json.dump(result, sys.stdout, indent=1)
