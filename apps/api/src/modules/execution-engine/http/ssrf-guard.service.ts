import { Injectable, Logger } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { SsrfBlockedError } from '../errors/node-execution.error';
import { isBlockedHostname, isBlockedIpAddress } from './ip-range.util';

export interface CheckedUrl {
  url: URL;
  /** Resolved addresses, all verified public. Empty when the host was an IP literal. */
  addresses: string[];
}

/**
 * SSRF protection for user-configured outbound requests (§33).
 *
 * What it enforces:
 *  - only http: and https:;
 *  - no credentials embedded in the URL;
 *  - deny-listed hostnames (localhost, *.internal, cloud metadata names);
 *  - DNS resolution up front, with *every* resolved address checked against
 *    loopback / private / link-local / CGNAT / multicast / reserved ranges;
 *  - the same check re-applied to every redirect hop (see SafeHttpService).
 *
 * Known limitation, deliberately documented rather than hidden: this is a
 * pre-flight check, so a DNS-rebinding attacker can in principle return a public
 * address here and a private one to the socket. Closing that requires pinning the
 * connection to the verified address (custom dispatcher/agent) — a Phase 3+ change
 * inside this service. Production deployments must additionally restrict egress at
 * the network level (security groups / egress proxy); the application-level guard
 * is not a substitute for that.
 */
@Injectable()
export class SsrfGuardService {
  private readonly logger = new Logger(SsrfGuardService.name);

  async check(rawUrl: string, allowPrivateNetwork: boolean): Promise<CheckedUrl> {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new SsrfBlockedError(
        `"${truncate(rawUrl)}" is not a valid absolute URL (expected http:// or https://)`,
      );
    }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new SsrfBlockedError(
        `Protocol "${url.protocol}" is not allowed. Only http and https requests are supported.`,
      );
    }

    if (url.username !== '' || url.password !== '') {
      throw new SsrfBlockedError(
        'Credentials must not be embedded in the URL. Use a header instead.',
      );
    }

    if (allowPrivateNetwork) {
      this.logger.warn(
        `HTTP_NODE_ALLOW_PRIVATE_NETWORK is enabled — SSRF protection bypassed for ${url.host}`,
      );
      return { url, addresses: [] };
    }

    const hostname = url.hostname.replace(/^\[|\]$/g, '');

    if (isBlockedHostname(hostname)) {
      throw new SsrfBlockedError(
        `Requests to "${hostname}" are blocked: internal and loopback hosts are not reachable.`,
      );
    }

    if (isIP(hostname) !== 0) {
      if (isBlockedIpAddress(hostname)) {
        throw new SsrfBlockedError(
          `Requests to "${hostname}" are blocked: the address is in a private, loopback or reserved range.`,
        );
      }
      return { url, addresses: [hostname] };
    }

    let resolved: { address: string }[];
    try {
      resolved = await lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new SsrfBlockedError(`Could not resolve host "${hostname}"`);
    }

    if (resolved.length === 0) {
      throw new SsrfBlockedError(`Host "${hostname}" did not resolve to any address`);
    }

    for (const entry of resolved) {
      if (isBlockedIpAddress(entry.address)) {
        throw new SsrfBlockedError(
          `Requests to "${hostname}" are blocked: it resolves to the internal address ${entry.address}.`,
        );
      }
    }

    return { url, addresses: resolved.map((entry) => entry.address) };
  }
}

function truncate(value: string, max = 120): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}
