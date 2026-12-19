import {
  BarChart3,
  Calculator,
  FilePenLine,
  FileText,
  GitCompare,
  Search,
} from 'lucide-react'
import { ServiceBrandLogo } from '../../../shared/components/ServiceBrandLogo'

export function WorkTypeIcon({
  type,
  size = 13,
  className,
}: {
  type?: string | null
  size?: number
  className?: string
}) {
  const cls = ['wv-aitask__work-icon', type ? `is-${type}` : null, className].filter(Boolean).join(' ')
  switch (type) {
    case 'search':
      return <Search size={size} className={cls} aria-hidden="true" />
    case 'document':
      return <FileText size={size} className={cls} aria-hidden="true" />
    case 'compare':
      return <GitCompare size={size} className={cls} aria-hidden="true" />
    case 'jira':
      return <ServiceBrandLogo name="jira" size={size} className={cls} />
    case 'github':
      return <ServiceBrandLogo name="github" size={size} className={cls} />
    case 'calculator':
      return <Calculator size={size} className={cls} aria-hidden="true" />
    case 'pen':
      return <FilePenLine size={size} className={cls} aria-hidden="true" />
    case 'analysis':
    default:
      return <BarChart3 size={size} className={cls} aria-hidden="true" />
  }
}
