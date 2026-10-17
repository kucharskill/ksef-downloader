import 'reflect-metadata';
import { createPrivateKey, webcrypto } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { X509CertificateGenerator } from '@peculiar/x509';
import { Parse, SignedXml } from 'xadesjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CertificateAuth, signChallenge } from '../src/auth.js';
import { KsefHttp } from '../src/http.js';
import { RequestQueue } from '../src/rate-limit.js';
import { json, settings } from './helpers.js';

let directory: string;
const password = 'synthetic-test-password';
const credentials = { ...settings };
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'ksef-auth-'));
  const keys = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const certificate = await X509CertificateGenerator.createSelfSigned(
    {
      name: 'CN=Test',
      keys: keys as unknown as CryptoKeyPair,
      signingAlgorithm: { name: 'ECDSA', hash: 'SHA-256' },
      notBefore: new Date(Date.now() - 3600000),
      notAfter: new Date(Date.now() + 3600000),
    },
    webcrypto as unknown as Crypto,
  );
  const key = createPrivateKey({
    key: Buffer.from(await webcrypto.subtle.exportKey('pkcs8', keys.privateKey)),
    format: 'der',
    type: 'pkcs8',
  });
  credentials.certificatePath = join(directory, 'auth.crt');
  credentials.privateKeyPath = join(directory, 'auth.key');
  credentials.privateKeyPassword = password;
  await writeFile(credentials.certificatePath, certificate.toString('pem'));
  await writeFile(
    credentials.privateKeyPath,
    key.export({ format: 'pem', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase: password }),
  );
});
afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('certificate authentication', () => {
  it('also supports RSA certificate signatures', async () => {
    const keys = await webcrypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    );
    const certificate = await X509CertificateGenerator.createSelfSigned(
      {
        name: 'CN=RSA Test',
        keys: keys as unknown as CryptoKeyPair,
        notBefore: new Date(Date.now() - 3600000),
        notAfter: new Date(Date.now() + 3600000),
      },
      webcrypto as unknown as Crypto,
    );
    const certificatePath = join(directory, 'rsa.crt'),
      privateKeyPath = join(directory, 'rsa.key');
    await writeFile(certificatePath, certificate.toString('pem'));
    const key = createPrivateKey({
      key: Buffer.from(await webcrypto.subtle.exportKey('pkcs8', keys.privateKey)),
      type: 'pkcs8',
      format: 'der',
    });
    await writeFile(
      privateKeyPath,
      key.export({ format: 'pem', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase: password }),
    );
    const signed = await signChallenge('valid-challenge', {
      ...credentials,
      certificatePath,
      privateKeyPath,
    });
    expect(signed).toContain('rsa-sha256');
    await expect(
      signChallenge('valid-challenge', { ...credentials, privateKeyPath }),
    ).rejects.toThrow('does not match');
  });
  it('signs a complete AuthTokenRequest with a verifiable XAdES signature', async () => {
    const xml = await signChallenge('20261017-CR-0123456789-0123456789-AB', credentials);
    const document = Parse(xml);
    expect(xml).toContain('SignedProperties');
    expect(xml).toContain('SigningCertificateV2');
    expect(xml).toContain(`<Nip>${credentials.nip}</Nip>`);
    const verifier = new SignedXml(document);
    verifier.LoadXml(
      document.getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'Signature')[0],
    );
    expect(await verifier.Verify()).toBe(true);
  });
  it('rejects a wrong password and unsafe challenge input', async () => {
    await expect(
      signChallenge('valid', { ...credentials, privateKeyPassword: 'bad' }),
    ).rejects.toThrow();
    await expect(signChallenge('<injection>', credentials)).rejects.toThrow('Invalid challenge');
  });
  it('shares login and reuses a valid token across concurrent calls', async () => {
    const until = new Date(Date.now() + 3600000).toISOString();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ challenge: '20261017-CR-0123456789-0123456789-AB' }))
      .mockResolvedValueOnce(
        json({
          referenceNumber: 'reference',
          authenticationToken: { token: 'temporary', validUntil: until },
        }),
      )
      .mockResolvedValueOnce(json({ status: { code: 200 } }))
      .mockResolvedValueOnce(
        json({
          accessToken: { token: 'access', validUntil: until },
          refreshToken: { token: 'refresh', validUntil: until },
        }),
      );
    const auth = new CertificateAuth(
      credentials,
      new KsefHttp('https://test', new RequestQueue(), fetcher),
    );
    expect(await Promise.all([auth.accessToken(), auth.accessToken()])).toEqual([
      'access',
      'access',
    ]);
    expect(await auth.accessToken()).toBe('access');
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it('refreshes expiring access tokens without signing again', async () => {
    const until = new Date(Date.now() + 3600000).toISOString();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ challenge: '20261017-CR-0123456789-0123456789-AB' }))
      .mockResolvedValueOnce(
        json({ referenceNumber: 'ref', authenticationToken: { token: 'tmp', validUntil: until } }),
      )
      .mockResolvedValueOnce(json({ status: { code: 200 } }))
      .mockResolvedValueOnce(
        json({
          accessToken: { token: 'old', validUntil: new Date().toISOString() },
          refreshToken: { token: 'refresh', validUntil: until },
        }),
      )
      .mockResolvedValueOnce(json({ accessToken: { token: 'new', validUntil: until } }));
    const auth = new CertificateAuth(
      credentials,
      new KsefHttp('https://test', new RequestQueue(), fetcher),
    );
    expect(await auth.accessToken()).toBe('old');
    expect(await auth.accessToken()).toBe('new');
    expect(fetcher.mock.calls[4][0]).toBe('https://test/auth/token/refresh');
  });
});
