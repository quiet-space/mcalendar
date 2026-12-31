// 와이어프레임 3.2: 내용 자리의 불러오는 중, 불러오기 실패
export function LoadStatus({ failed, onRetry }: { failed?: string; onRetry?: () => void }) {
  if (!failed) return <p className="status" role="status">불러오는 중</p>;
  return (
    <div className="status" role="alert">
      <p>{failed} 불러오지 못했습니다.</p>
      <button type="button" className="button" onClick={onRetry}>다시 시도</button>
    </div>
  );
}
