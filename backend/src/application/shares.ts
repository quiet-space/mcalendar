import { checkEmail, normalizeEmail } from '../domain/email.ts';
import { ConflictError, InvalidInputError, LoginRequiredError, NotFoundError } from '../domain/errors.ts';
import { checkReason, type ReceivedRequest, type SentRequest, type Sharing, type Subscription } from '../domain/share.ts';
import { logEvent } from './log.ts';
import type { Clock, ShareRepository, Transaction, UserRepository } from './ports.ts';

export function createShareUseCases({ users, shares, transaction, clock }: {
  users: UserRepository; shares: ShareRepository; transaction: Transaction; clock: Clock;
}) {
  // 바뀐 행이 없을 때만 부른다. 당사자이면 409, 아니면 404
  async function rejectUnchanged(repository: ShareRepository, userId: number, requestId: number, role: 'requester' | 'recipient'): Promise<never> {
    const status = await repository.findRequestStatus(userId, requestId, role);
    if (!status) throw new NotFoundError();
    const message = role === 'recipient' && status === 'cancelled'
      ? '요청자가 취소한 요청이라 처리할 수 없습니다.'
      : '이미 처리된 요청입니다.';
    throw new ConflictError([{ field: null, message }]);
  }

  async function end(userId: number, shareId: number, role: 'owner' | 'subscriber', event: string): Promise<void> {
    if (!(await shares.endShare(userId, shareId, role))) {
      if (!(await shares.hasShare(userId, shareId, role))) throw new NotFoundError();
      throw new ConflictError([{ field: null, message: '이미 끝난 공유입니다.' }]);
    }
    logEvent(clock(), event, userId);
  }

  return {
    // 상대방의 가입 여부를 조회하지 않는다 (OP-7)
    async sendRequest(userId: number, input: { recipientEmail: string; reason: string }): Promise<SentRequest> {
      const me = await users.findUser(userId);
      if (!me) throw new LoginRequiredError();
      const email = normalizeEmail(input.recipientEmail);
      const errors = [
        ...checkEmail(email, 'recipientEmail'),
        // SH-7
        ...(email === me.email ? [{ field: 'recipientEmail', message: '자신의 이메일로는 요청할 수 없습니다. 상대방의 이메일을 입력해 주세요.' }] : []),
        ...checkReason(input.reason),
      ];
      if (errors.length > 0) throw new InvalidInputError(errors);
      if (await shares.isSubscribed(userId, email)) {
        throw new ConflictError([{ field: 'recipientEmail', message: "이미 구독 중인 상대입니다. 아래 '구독 중'에서 확인해 주세요." }]);
      }
      const now = clock();
      const request = await shares.createRequest(userId, email, input.reason, now.toInstant());
      logEvent(now, 'shareRequested', userId);
      return request;
    },

    listSentRequests(userId: number): Promise<SentRequest[]> {
      return shares.listSentRequests(userId);
    },

    listReceivedRequests(userId: number): Promise<ReceivedRequest[]> {
      return shares.listReceivedRequests(userId);
    },

    async cancelRequest(userId: number, requestId: number): Promise<void> {
      if (!(await shares.cancelRequest(userId, requestId))) await rejectUnchanged(shares, userId, requestId, 'requester');
      logEvent(clock(), 'shareRequestCancelled', userId);
    },

    async approveRequest(userId: number, requestId: number, categoryIds: number[]): Promise<void> {
      if (categoryIds.length === 0) {
        throw new InvalidInputError([{ field: 'categoryIds', message: '공개할 카테고리를 하나 이상 골라 주세요.' }]);
      }
      await transaction(async (repos) => {
        const requesterId = await repos.shares.answerRequest(userId, requestId, 'approved');
        if (requesterId === undefined) return rejectUnchanged(repos.shares, userId, requestId, 'recipient');
        await repos.shares.createShare(userId, requestId, requesterId);
        await repos.shares.replaceShareCategories(userId, requestId, categoryIds);
      });
      logEvent(clock(), 'shareRequestApproved', userId);
    },

    async rejectRequest(userId: number, requestId: number): Promise<void> {
      if ((await shares.answerRequest(userId, requestId, 'rejected')) === undefined) {
        await rejectUnchanged(shares, userId, requestId, 'recipient');
      }
      logEvent(clock(), 'shareRequestRejected', userId);
    },

    listShares(userId: number): Promise<{ sharing: Sharing[]; subscriptions: Subscription[] }> {
      return shares.listShares(userId);
    },

    async changeCategories(userId: number, shareId: number, categoryIds: number[]): Promise<void> {
      const ended = await transaction(async (repos) => {
        const status = await repos.shares.lockShare(userId, shareId); // LY-21
        if (!status) throw new NotFoundError();
        if (status === 'ended') throw new ConflictError([{ field: null, message: '이미 끝난 공유입니다.' }]);
        await repos.shares.replaceShareCategories(userId, shareId, categoryIds);
        return repos.shares.endSharesWithoutCategories(userId); // SH-9
      });
      const now = clock();
      logEvent(now, 'shareCategoriesChanged', userId);
      if (ended > 0) logEvent(now, 'sharesEnded', userId);
    },

    stopShare: (userId: number, shareId: number) => end(userId, shareId, 'owner', 'shareStopped'),

    unsubscribe: (userId: number, shareId: number) => end(userId, shareId, 'subscriber', 'shareUnsubscribed'),
  };
}

export type ShareUseCases = ReturnType<typeof createShareUseCases>;
