import { checkDisplayName } from '../domain/category.ts';
import { checkEmail, normalizeEmail } from '../domain/email.ts';
import { InvalidInputError, LoginRequiredError } from '../domain/errors.ts';
import { checkPassword } from '../domain/password-rule.ts';
import { logEvent } from './log.ts';
import type { AccessTokens, Clock, PasswordHasher, SessionTokens, Transaction, UserRepository } from './ports.ts';

export function createAuthUseCases(deps: {
  users: UserRepository; transaction: Transaction; clock: Clock;
  passwordHasher: PasswordHasher; sessionTokens: SessionTokens; accessTokens: AccessTokens;
  accessTokenTtlMinutes: number; refreshTokenTtlDays: number;
}) {
  const { users, transaction, clock, passwordHasher, sessionTokens, accessTokens } = deps;

  return {
    async signUp(input: { email: string; password: string; displayName: string }): Promise<void> {
      const email = normalizeEmail(input.email);
      const errors = [...checkEmail(email), ...checkPassword(input.password), ...checkDisplayName(input.displayName)];
      if (errors.length > 0) throw new InvalidInputError(errors);
      // 해시하는 동안 연결을 잡지 않는다
      const passwordHash = await passwordHasher.hash(input.password);
      const userId = await transaction(async (repos) => {
        const id = await repos.users.createUser({ email, passwordHash, displayName: input.displayName });
        await repos.categories.createDefaultCategory(id);
        return id;
      });
      logEvent(clock(), 'signedUp', userId);
    },

    async logIn(input: { email: string; password: string }): Promise<{ sessionToken: string; expiresAt: Temporal.Instant }> {
      const user = await users.findUserByEmail(normalizeEmail(input.email));
      // 가입하지 않은 이메일에도 해시를 계산해 응답 시간을 비슷하게 한다
      const matches = user
        ? await passwordHasher.verify(input.password, user.passwordHash)
        : (await passwordHasher.hash(input.password), false);
      const now = clock();
      if (!user || !matches) {
        logEvent(now, 'loginFailed');
        throw new InvalidInputError([{ field: null, message: '이메일 또는 비밀번호가 맞지 않습니다. 다시 입력해 주세요.' }]);
      }
      await users.deleteExpiredSessions(user.id, now.toInstant());
      const sessionToken = sessionTokens.create();
      const expiresAt = now.add({ days: deps.refreshTokenTtlDays }).toInstant();
      await users.createSession(user.id, sessionTokens.hash(sessionToken), expiresAt);
      logEvent(now, 'loggedIn', user.id);
      return { sessionToken, expiresAt };
    },

    async issueToken(sessionToken: string | undefined): Promise<string> {
      const now = clock().toInstant();
      const session = sessionToken ? await users.findSession(sessionTokens.hash(sessionToken), now) : undefined;
      if (!session) throw new LoginRequiredError();
      const limit = now.add({ minutes: deps.accessTokenTtlMinutes });
      const expiresAt = Temporal.Instant.compare(limit, session.expiresAt) < 0 ? limit : session.expiresAt;
      return accessTokens.issue({ userId: session.userId, sessionId: session.id }, now, expiresAt);
    },

    async logOut(sessionToken: string | undefined): Promise<void> {
      if (!sessionToken) return;
      const userId = await users.deleteSession(sessionTokens.hash(sessionToken));
      if (userId !== undefined) logEvent(clock(), 'loggedOut', userId);
    },

    // 로그아웃과 탈퇴가 바로 반영되게 세션도 확인한다 (OP-1)
    async authenticate(accessToken: string | undefined): Promise<number> {
      const now = clock().toInstant();
      const session = accessToken ? await accessTokens.verify(accessToken, now) : undefined;
      if (!session || !(await users.hasSession(session.userId, session.sessionId, now))) throw new LoginRequiredError();
      return session.userId;
    },

    async getMe(userId: number): Promise<{ email: string; displayName: string; today: string }> {
      const user = await users.findUser(userId);
      if (!user) throw new LoginRequiredError();
      return { email: user.email, displayName: user.displayName, today: clock().toPlainDate().toString() };
    },

    // DELETE 한 문장이 연쇄 삭제하므로 트랜잭션을 열지 않는다 (ERD 6장)
    async withdraw(userId: number, password: string): Promise<void> {
      const user = await users.findUser(userId);
      if (!user) throw new LoginRequiredError();
      if (!password || !(await passwordHasher.verify(password, user.passwordHash))) {
        throw new InvalidInputError([{ field: 'password', message: '현재 비밀번호가 맞지 않습니다. 다시 입력해 주세요.' }]);
      }
      await users.deleteUser(userId);
      logEvent(clock(), 'withdrawn', userId);
    },
  };
}

export type AuthUseCases = ReturnType<typeof createAuthUseCases>;
