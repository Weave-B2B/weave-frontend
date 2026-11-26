/// <reference types="vite/client" />

interface Window {
  google?: {
    accounts: {
      id: {
        initialize: (configuration: { client_id: string; callback: (response: { credential?: string }) => void; auto_select: boolean; cancel_on_tap_outside: boolean }) => void
        renderButton: (parent: HTMLElement, options: { theme: string; size: string; shape: string; text: 'signin_with' | 'signup_with'; width: number; locale: string }) => void
      }
    }
  }
}
