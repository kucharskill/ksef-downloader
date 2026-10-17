import { createPrivateKey, createPublicKey, X509Certificate, webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Application, Parse, SignedXml, setNodeDependencies } from 'xadesjs';
import { DOMParser, XMLSerializer, DOMImplementation } from '@xmldom/xmldom';
import xpath from 'xpath';
import type { Settings } from './config.js';
import { KsefError } from './errors.js';
import type { KsefHttp } from './http.js';

interface Token {
  token: string;
  validUntil: string;
}
interface Tokens {
  accessToken: Token;
  refreshToken: Token;
}
interface AuthOperation {
  referenceNumber: string;
  authenticationToken: Token;
}

Application.setEngine('Node.js', webcrypto as unknown as typeof Application.crypto);
setNodeDependencies({ DOMParser, XMLSerializer, DOMImplementation, xpath });

export async function signChallenge(challenge: string, settings: Settings): Promise<string> {
  const [certificatePem, encryptedKey] = await Promise.all([
    readFile(settings.certificatePath),
    readFile(settings.privateKeyPath),
  ]);
  const certificate = new X509Certificate(certificatePem);
  const key = createPrivateKey({ key: encryptedKey, passphrase: settings.privateKeyPassword });
  const publicDer = createPublicKey(key).export({ format: 'der', type: 'spki' });
  if (!publicDer.equals(certificate.publicKey.export({ format: 'der', type: 'spki' }))) {
    throw new Error('Certificate does not match the private key');
  }
  const now = Date.now();
  if (Date.parse(certificate.validFrom) > now || Date.parse(certificate.validTo) <= now) {
    throw new Error('Certificate is not currently valid');
  }
  let algorithm: RsaHashedImportParams | EcKeyImportParams;
  let signing: Algorithm | EcdsaParams;
  if (key.asymmetricKeyType === 'rsa') {
    algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    signing = algorithm;
  } else if (key.asymmetricKeyType === 'ec') {
    const curves: Record<string, string> = {
      prime256v1: 'P-256',
      secp384r1: 'P-384',
      secp521r1: 'P-521',
    };
    const curve = curves[key.asymmetricKeyDetails?.namedCurve ?? ''];
    if (!curve) throw new Error('Unsupported certificate elliptic curve');
    algorithm = { name: 'ECDSA', namedCurve: curve };
    signing = { name: 'ECDSA', hash: 'SHA-256' };
  } else throw new Error('Supported private key types: RSA and EC');
  const pkcs8 = new Uint8Array(key.export({ format: 'der', type: 'pkcs8' }));
  const cryptoKey = await webcrypto.subtle.importKey('pkcs8', pkcs8, algorithm, false, ['sign']);
  if (!/^[A-Za-z0-9-]+$/.test(challenge) || !/^\d{10}$/.test(settings.nip))
    throw new Error('Invalid challenge or NIP');
  const document = Parse(
    `<AuthTokenRequest xmlns="http://ksef.mf.gov.pl/auth/token/2.0"><Challenge>${challenge}</Challenge><ContextIdentifier><Nip>${settings.nip}</Nip></ContextIdentifier><SubjectIdentifierType>certificateSubject</SubjectIdentifierType></AuthTokenRequest>`,
  );
  const signer = new SignedXml();
  const cert = certificate.raw.toString('base64');
  const signature = await signer.Sign(signing, cryptoKey as unknown as CryptoKey, document, {
    x509: [cert],
    signingCertificateV2: { certificate: cert, digestAlgorithm: 'SHA-256' },
    references: [{ uri: '', hash: 'SHA-256', transforms: ['enveloped', 'exc-c14n'] }],
  });
  document.documentElement.appendChild(signature.GetXml()!);
  return document.toString();
}

/** Keeps tokens in memory. Concurrent requests share one login/refresh operation. */
export class CertificateAuth {
  private tokens?: Tokens;
  private pending?: Promise<string>;
  constructor(
    private settings: Settings,
    private http: KsefHttp,
  ) {}
  accessToken(): Promise<string> {
    if (this.tokens && Date.parse(this.tokens.accessToken.validUntil) - Date.now() > 60000) {
      return Promise.resolve(this.tokens.accessToken.token);
    }
    if (!this.pending)
      this.pending = this.renew().finally(() => {
        this.pending = undefined;
      });
    return this.pending;
  }
  invalidate(): void {
    this.tokens = undefined;
  }
  private async renew(): Promise<string> {
    if (this.tokens && Date.parse(this.tokens.refreshToken.validUntil) > Date.now()) {
      try {
        const response = await this.http.request(
          '/auth/token/refresh',
          { method: 'POST' },
          'other',
          this.tokens.refreshToken.token,
        );
        const refreshed = (await response.json()) as Pick<Tokens, 'accessToken'>;
        this.tokens.accessToken = refreshed.accessToken;
        return refreshed.accessToken.token;
      } catch (error) {
        if (!(error instanceof KsefError) || ![400, 401, 403].includes(error.status ?? 0))
          throw error;
      }
    }
    const challengeResponse = await this.http.request(
      '/auth/challenge',
      { method: 'POST' },
      'anonymous',
    );
    const { challenge } = (await challengeResponse.json()) as { challenge: string };
    const xml = await signChallenge(challenge, this.settings);
    const response = await this.http.request(
      '/auth/xades-signature',
      {
        method: 'POST',
        body: xml,
        headers: { 'Content-Type': 'application/xml' },
      },
      'anonymous',
    );
    const operation = (await response.json()) as AuthOperation;
    for (let attempt = 0; attempt < 30; attempt++) {
      const statusResponse = await this.http.request(
        `/auth/${operation.referenceNumber}`,
        {},
        'other',
        operation.authenticationToken.token,
      );
      const status = ((await statusResponse.json()) as { status: { code: number } }).status;
      if (status.code === 200) {
        const redeemed = await this.http.request(
          '/auth/token/redeem',
          { method: 'POST' },
          'other',
          operation.authenticationToken.token,
        );
        this.tokens = (await redeemed.json()) as Tokens;
        return this.tokens.accessToken.token;
      }
      if (status.code !== 100)
        throw new KsefError(`Certificate authentication failed with status ${status.code}`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    throw new KsefError('Certificate authentication is still pending; retry later');
  }
}
