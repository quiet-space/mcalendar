import { createPublicKey, type KeyObject } from 'node:crypto';
import { errors, jwtVerify, SignJWT } from 'jose';
import type { AccessTokens } from '../application/ports.ts';

const issuer = 'mcalendar';
const audience = 'mcalendar-api';

export function createAccessTokens(privateKey: KeyObject): AccessTokens {
  const publicKey = createPublicKey(privateKey);
  const seconds = (instant: Temporal.Instant) => Math.floor(instant.epochMilliseconds / 1000);

  return {
    issue: ({ userId, sessionId }, issuedAt, expiresAt) =>
      new SignJWT({ sid: sessionId })
        .setProtectedHeader({ alg: 'ES256' })
        .setSubject(String(userId))
        .setIssuer(issuer)
        .setAudience(audience)
        .setIssuedAt(seconds(issuedAt))
        .setExpirationTime(seconds(expiresAt))
        .sign(privateKey),

    async verify(token, now) {
      try {
        const { payload } = await jwtVerify(token, publicKey, {
          algorithms: ['ES256'], issuer, audience, // 헤더의 알고리즘을 믿지 않는다 (OP-22)
          currentDate: new Date(now.epochMilliseconds), requiredClaims: ['exp', 'sub', 'sid'],
        });
        return { userId: Number(payload.sub), sessionId: payload.sid as number };
      } catch (error) {
        if (error instanceof errors.JOSEError) return undefined;
        throw error;
      }
    },
  };
}
