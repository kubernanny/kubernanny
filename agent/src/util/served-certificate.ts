import { connect } from 'node:tls';

/**
 * The validity of the certificate a server presents for `host`. The chain is
 * not verified on purpose: an expired or self-signed certificate is what the
 * caller wants to know about, and nothing is sent over the connection. Null
 * when there is no answer.
 */
export function servedCertificate(
  address: string,
  host: string,
  port = 443,
  timeout = 3000,
): Promise<{ notBefore: number; notAfter: number } | null> {
  return new Promise((resolve) => {
    const socket = connect({ host: address, port, servername: host, timeout, rejectUnauthorized: false }, () => {
      const cert = socket.getPeerCertificate();
      socket.destroy();
      const notBefore = Date.parse(cert?.valid_from ?? '');
      const notAfter = Date.parse(cert?.valid_to ?? '');
      resolve(Number.isFinite(notBefore) && Number.isFinite(notAfter) ? { notBefore, notAfter } : null);
    });
    socket.on('error', () => resolve(null));
    socket.on('timeout', () => {
      socket.destroy();
      resolve(null);
    });
  });
}
