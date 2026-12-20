/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Amplitude 브라우저 SDK 키. 없으면 사용 분석을 하지 않는다 (CI: Secrets) */
  readonly VITE_AMPLITUDE_API_KEY?: string
  /** 'true'면 스위치를 건드리지 않은 모든 브라우저에서 사용 분석을 켠다. 기본 꺼짐 (CI: Variables) */
  readonly VITE_AMPLITUDE_ENABLED?: string
  readonly VITE_GOOGLE_CLIENT_ID?: string
}
