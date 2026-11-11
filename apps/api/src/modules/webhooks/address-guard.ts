import { BlockList, isIP } from 'node:net';

/**
 * Addresses a webhook must never be sent to: this machine, private networks,
 * and cloud metadata services. A merchant chooses the webhook URL, so without
 * this check they could make the gateway call its own internal systems.
 */
const forbidden = new BlockList();

for (const [network, prefix] of [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, including cloud metadata (169.254.169.254)
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // protocol assignments
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, including broadcast
] as const) {
  forbidden.addSubnet(network, prefix, 'ipv4');
}

for (const [network, prefix] of [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
] as const) {
  forbidden.addSubnet(network, prefix, 'ipv6');
}

const IPV4_MAPPED_PREFIX = '::ffff:';

/** True if the IP address is not on the public internet. Unparseable input counts as private. */
export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    return forbidden.check(address, 'ipv4');
  }
  if (version === 6) {
    // An IPv4 address written in IPv6 form must not slip past the IPv4 rules.
    const lower = address.toLowerCase();
    if (
      lower.startsWith(IPV4_MAPPED_PREFIX) &&
      isIP(lower.slice(IPV4_MAPPED_PREFIX.length)) === 4
    ) {
      return forbidden.check(lower.slice(IPV4_MAPPED_PREFIX.length), 'ipv4');
    }
    return forbidden.check(address, 'ipv6');
  }
  return true;
}

/** The host of a URL as a plain name or address, without the brackets URLs put around IPv6. */
export function hostOf(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, '');
}

const LOCAL_NAMES = /^(localhost|.*\.localhost|.*\.local|.*\.internal)$/i;

/** A cheap check on the URL text alone, for rejecting obvious cases when an endpoint is saved. */
export function looksPrivate(url: URL): boolean {
  const host = hostOf(url);
  return isIP(host) !== 0 ? isPrivateAddress(host) : LOCAL_NAMES.test(host);
}
