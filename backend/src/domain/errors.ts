export type FieldError = { field: string | null; message: string };

export class BusinessError extends Error {
  readonly errors: FieldError[];

  constructor(errors: FieldError[]) {
    super(new.target.name);
    this.errors = errors;
  }
}

export class InvalidInputError extends BusinessError {}

export class ConflictError extends BusinessError {}

// 없는 것과 권한이 없는 것을 구분하지 않는다 (LY-18)
export class NotFoundError extends BusinessError {
  constructor(field: string | null = null) {
    super([{ field, message: '대상을 찾을 수 없습니다.' }]);
  }
}

export class LoginRequiredError extends BusinessError {
  constructor() {
    super([{ field: null, message: '로그인해 주세요.' }]);
  }
}
