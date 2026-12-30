import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Clock } from '../application/ports.ts';
import { BusinessError, ConflictError, InvalidInputError, LoginRequiredError, NotFoundError } from '../domain/errors.ts';
import type { ErrorCode, ErrorResponse } from './types.ts';

export class OriginNotAllowedError extends BusinessError {
  constructor() {
    super([{ field: null, message: '허용하지 않은 주소에서 보낸 요청입니다.' }]);
  }
}

export const notFound: RequestHandler = () => {
  throw new NotFoundError();
};

const businessErrors: [new (...args: never[]) => BusinessError, number, ErrorCode][] = [
  [InvalidInputError, 400, 'invalidInput'],
  [LoginRequiredError, 401, 'loginRequired'],
  [OriginNotAllowedError, 403, 'originNotAllowed'],
  [NotFoundError, 404, 'notFound'],
  [ConflictError, 409, 'conflict'],
];

// 인자가 네 개여야 Express가 오류 처리기로 본다
export function createErrorHandler(clock: Clock): ErrorRequestHandler {
  return (error, _req, res, _next) => {
    const send = (status: number, body: ErrorResponse) => void res.status(status).json(body);

    for (const [type, status, code] of businessErrors) {
      if (error instanceof type) return send(status, { code, errors: error.errors });
    }
    // 주소의 잘못된 % 인코딩은 없는 주소다. status가 400이라 아래 줄보다 먼저 본다
    if (error instanceof URIError) return send(404, { code: 'notFound', errors: new NotFoundError().errors });
    // 본문 해석 실패는 413, 415로도 오지만 CN-15에 없는 코드라 400으로 답한다
    if (error?.status >= 400 && error.status < 500) {
      return send(400, { code: 'invalidInput', errors: [{ field: null, message: '요청의 형식이 맞지 않습니다.' }] });
    }
    // 오류 문구와 detail에는 입력값이 들어갈 수 있어 남기지 않는다. 스택의 첫 줄도 문구다 (OP-13)
    const { name, code, constraint, stack } = Object(error);
    const frames = String(stack ?? '').split('\n').filter((line) => line.startsWith('    at '));
    const time = clock().toString({ timeZoneName: 'never', smallestUnit: 'millisecond' });
    console.error([`${time} error=${name} code=${code ?? '-'} constraint=${constraint ?? '-'}`, ...frames].join('\n'));
    send(500, { code: 'serverError', errors: [{ field: null, message: '잠시 뒤 다시 시도해 주세요.' }] });
  };
}
