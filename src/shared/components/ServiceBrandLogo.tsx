export type ServiceLogoName = 'gmail' | 'jira' | 'github' | 'slack'

export function ServiceBrandLogo({
  name,
  size,
  className,
}: {
  name: ServiceLogoName
  size?: number
  className?: string
}) {
  const cls = ['wv-int-brand-logo', `wv-int-brand-logo--${name}`, className].filter(Boolean).join(' ')
  const style = size ? { width: size, height: size, flexShrink: 0 as const } : undefined

  if (name === 'gmail') {
    return (
      <svg className={cls} style={style} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <path d="M7 13v23" fill="none" stroke="#4285F4" strokeWidth="5" strokeLinecap="round" />
        <path d="M41 13v23" fill="none" stroke="#34A853" strokeWidth="5" strokeLinecap="round" />
        <path d="M7 13 24 26 41 13" fill="none" stroke="#EA4335" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M7 36h34" fill="none" stroke="#FBBC04" strokeWidth="5" strokeLinecap="round" />
      </svg>
    )
  }
  if (name === 'jira') {
    return (
      <svg className={cls} style={style} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <path d="M27.5 5H12.8c0 6.8 5.5 12.3 12.3 12.3h2.4v2.4c0 6.8 5.5 12.3 12.3 12.3V19.7C39.8 11.6 35.6 5 27.5 5Z" fill="#2684FF" />
        <path d="M20.5 18.5H8.2c0 6.8 5.5 12.3 12.3 12.3h2.4v2.4c0 6.8 5.5 12.3 12.3 12.3V33.2c0-8.1-6.6-14.7-14.7-14.7Z" fill="#0052CC" />
      </svg>
    )
  }
  if (name === 'github') {
    return (
      <svg className={cls} style={style} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path
          fill="#181717"
          d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
        />
      </svg>
    )
  }
  return (
    <svg className={cls} style={style} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path d="M18 7a4 4 0 1 1 8 0v12h-8V7Zm0 12h-7a4 4 0 1 0 0 8h7v-8Z" fill="#36C5F0" />
      <path d="M41 18a4 4 0 1 1 0 8H29v-8h12Zm-12 0v-7a4 4 0 1 0-8 0v7h8Z" fill="#2EB67D" />
      <path d="M30 41a4 4 0 1 1-8 0V29h8v12Zm0-12h7a4 4 0 1 0 0-8h-7v8Z" fill="#ECB22E" />
      <path d="M7 30a4 4 0 1 1 0-8h12v8H7Zm12 0v7a4 4 0 1 0 8 0v-7h-8Z" fill="#E01E5A" />
    </svg>
  )
}
