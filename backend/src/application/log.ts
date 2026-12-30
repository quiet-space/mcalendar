// 이메일이나 제목을 넣을 자리가 없게 사건 이름과 숫자 ID만 받는다 (OP-12)
export function logEvent(now: Temporal.ZonedDateTime, event: string, userId?: number): void {
  const time = now.toString({ timeZoneName: 'never', smallestUnit: 'millisecond' });
  console.log(`${time} event=${event}${userId === undefined ? '' : ` user=${userId}`}`);
}
