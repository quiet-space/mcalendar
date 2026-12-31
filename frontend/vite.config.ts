import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// OP-16: 환경 변수가 없거나 형식이 틀리면 빌드를 멈춘다.
// (임시) 문서에 답이 없어, 로컬에서 빌드를 확인할 수 있게 localhost만 http 빌드를 허용한다.
export function checkApiBaseUrl(value: string | undefined, command: 'build' | 'serve'): void {
  const url = URL.parse(value ?? '');
  const valid = url
    && value === url.origin + url.pathname.replace(/\/$/, '')
    && (url.protocol === 'https:' || (url.protocol === 'http:' && (command === 'serve' || url.hostname === 'localhost')));
  if (!valid) {
    throw new Error(`VITE_API_BASE_URL: ${value ? '' : '값이 없습니다. '}http:// 또는 https://로 시작하고 끝에 /가 없어야 합니다. 빌드할 때는 localhost가 아니면 https여야 합니다.`);
  }
}

export default defineConfig(({ command, mode }) => {
  checkApiBaseUrl(loadEnv(mode, import.meta.dirname).VITE_API_BASE_URL, command);
  return { plugins: [react()] };
});
