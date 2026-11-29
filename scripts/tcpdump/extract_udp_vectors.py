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


def udp_payload(link, packet):
    offset = {1: 14, 9: 4, 101: 0, 113: 16}.get(link, 14)
    if len(packet) < offset + 20:
        return None
    while link == 1 and packet[offset - 2:offset] == b'\x81\x00':
        offset += 4
    version = packet[offset] >> 4
    if version == 6:
        if packet[offset + 6] != 17:
            return None
        udp = offset + 40
    elif version == 4 and packet[offset + 9] == 17:
        if struct.unpack('>H', packet[offset + 6:offset + 8])[0] & 0x1fff:
            return None
        udp = offset + (packet[offset] & 15) * 4
    else:
        return None
    length = struct.unpack('>H', packet[udp + 4:udp + 6])[0]
    ports = struct.unpack('>HH', packet[udp:udp + 4])
    if version == 6:
        carried = struct.unpack('>H', packet[offset + 4:offset + 6])[0]
    else:
        carried = struct.unpack('>H', packet[offset + 2:offset + 4])[0] - (udp - offset)
    return ports, packet[udp + 8:udp + length], min(length, carried) - 8


def records(path):
    lines = open(path, encoding='utf-8', errors='replace').read().split('\n')
    starts = [i for i, line in enumerate(lines) if re.match(r'^\s+\d+\s+(\d\d:\d\d:\d\d|\[Error converting time\]|\[Invalid header)', line)]
    for index, start in enumerate(starts):
        stop = starts[index + 1] if index + 1 < len(starts) else len(lines)
        body = lines[start:stop]
        while body and body[-1] == '':
            body.pop()
        if re.search(r' > \S+: ', body[0]):
            head = re.sub(r'^\s+\d+\s+\d\d:\d\d:\d\d\.\d+ ', '', body[0])
            rest = body[1:]
        else:
            head = body[1] if len(body) > 1 else ''
            rest = body[2:]
        found = list(re.finditer(r'\S+ > \S+: ', head))
        if not found:
            yield None
            continue
        first = head[found[-1].end():]
        first = re.sub(r'^\[udp sum ok\] ', '', first)
        yield '\n'.join([first] + rest)


capture, output, label = sys.argv[1], sys.argv[2], sys.argv[3]
result = []
for (link, packet), text in zip(packets(capture), records(output)):
    extracted = udp_payload(link, packet)
    if extracted is None or text is None:
        continue
    ports, payload, declared = extracted
    result.append({'capture': label, 'sourcePort': ports[0], 'destinationPort': ports[1], 'length': declared, 'hex': payload.hex(), 'text': text})
json.dump(result, sys.stdout, indent=1)
