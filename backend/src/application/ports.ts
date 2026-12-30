export type Clock = () => Temporal.ZonedDateTime; // 시간대는 Asia/Seoul

export type PasswordHasher = {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>; // 해시 형식이 아니면 false
};

export type SessionTokens = { create(): string; hash(token: string): Uint8Array };

export type LoginSession = { userId: number; sessionId: number };

export type AccessTokens = {
  issue(session: LoginSession, issuedAt: Temporal.Instant, expiresAt: Temporal.Instant): Promise<string>;
  verify(token: string, now: Temporal.Instant): Promise<LoginSession | undefined>;
};

export type UserRepository = {
  createUser(user: { email: string; passwordHash: string; displayName: string }): Promise<number>;
  findUserByEmail(email: string): Promise<{ id: number; passwordHash: string } | undefined>;
  findUser(userId: number): Promise<{ email: string; displayName: string } | undefined>;
  createSession(userId: number, tokenHash: Uint8Array, expiresAt: Temporal.Instant): Promise<void>;
  findSession(tokenHash: Uint8Array, now: Temporal.Instant): Promise<{ id: number; userId: number; expiresAt: Temporal.Instant } | undefined>;
  hasSession(userId: number, sessionId: number, now: Temporal.Instant): Promise<boolean>;
  deleteSession(tokenHash: Uint8Array): Promise<number | undefined>; // 지운 세션의 userId
  deleteExpiredSessions(userId: number, now: Temporal.Instant): Promise<void>;
};

export type CategoryRepository = { createDefaultCategory(userId: number): Promise<void> };

export type Repositories = { users: UserRepository; categories: CategoryRepository };

export type Transaction = <T>(work: (repos: Repositories) => Promise<T>) => Promise<T>;
