import { isIP } from 'node:net';

/**
 * Address-range classification for the SSRF guard.
 *
 * Kept as pure functions with no I/O so the rules are trivially unit-testable in
 * Phase 5 and can be extended (extra deny ranges, allow-lists) without touching
 * the HTTP client.
 */

interface Cidr4 {
  /** Network address as a 32-bit unsigned integer. */
  network: number;
  prefix: number;
}

const BLOCKED_IPV4_RANGES: Cidr4[] = [
  cidr4('0.0.0.0', 8), //        "this network"
  cidr4('10.0.0.0', 8), //       RFC1918 private
  cidr4('100.64.0.0', 10), //    RFC6598 carrier-grade NAT
  cidr4('127.0.0.0', 8), //      loopback
  cidr4('169.254.0.0', 16), //   link-local, incl. 169.254.169.254 cloud metadata
  cidr4('172.16.0.0', 12), //    RFC1918 private
  cidr4('192.0.0.0', 24), //     IETF protocol assignments
  cidr4('192.0.2.0', 24), //     TEST-NET-1
  cidr4('192.168.0.0', 16), //   RFC1918 private
  cidr4('198.18.0.0', 15), //    benchmarking
  cidr4('198.51.100.0', 24), //  TEST-NET-2
  cidr4('203.0.113.0', 24), //   TEST-NET-3
  cidr4('224.0.0.0', 4), //      multicast
  cidr4('240.0.0.0', 4), //      reserved
];

function cidr4(address: string, prefix: number): Cidr4 {
  return { network: ipv4ToInt(address), prefix };
}

function ipv4ToInt(address: string): number {
  const parts = address.split('.');
  if (parts.length !== 4) return Number.NaN;

  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return Number.NaN;
    const octet = Number(part);
    if (octet > 255) return Number.NaN;
    value = (value << 8) + octet;
  }
  return value >>> 0;
}

function isInCidr4(address: number, range: Cidr4): boolean {
  const mask = range.prefix === 0 ? 0 : (0xffffffff << (32 - range.prefix)) >>> 0;
  return (address & mask) >>> 0 === (range.network & mask) >>> 0;
}

/** True when the literal IP must never be reached by user-configured requests. */
export function isBlockedIpAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isBlockedIpv4(address);
  if (version === 6) return isBlockedIpv6(address);
  // Not an IP literal: the caller resolves DNS first.
  return true;
}

function isBlockedIpv4(address: string): boolean {
  const value = ipv4ToInt(address);
  if (Number.isNaN(value)) return true;
  if (value === 0xffffffff) return true; // broadcast
  return BLOCKED_IPV4_RANGES.some((range) => isInCidr4(value, range));
}

function isBlockedIpv6(address: string): boolean {
  const normalized = address.toLowerCase().split('%')[0] ?? '';

  if (normalized === '::' || normalized === '::1') return true;

  // IPv4-mapped / IPv4-compatible: classify by the embedded IPv4 address.
  const mapped = /^(?:::ffff:|::)((?:\d{1,3}\.){3}\d{1,3})$/.exec(normalized);
  if (mapped?.[1]) return isBlockedIpv4(mapped[1]);

  const firstGroup = normalized.split(':')[0] ?? '';
  const leading = Number.parseInt(firstGroup.padStart(4, '0').slice(0, 4), 16);
  if (Number.isNaN(leading)) return true;

  if ((leading & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
  if ((leading & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((leading & 0xff00) === 0xff00) return true; // ff00::/8 multicast

  return false;
}

/** Hostnames that must never be resolved, regardless of what DNS says. */
const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  'instance-data.ec2.internal',
]);

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  // *.localhost and *.internal resolve to loopback / internal services in most setups.
  return host.endsWith('.localhost') || host.endsWith('.internal');
}
