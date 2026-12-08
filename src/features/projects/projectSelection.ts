/** An explicit project URL must never resolve to a different project or demo data. */
export function selectProject<T extends { id: string }>(projects: T[], wanted: string | null, previous: string): T | undefined {
  if (wanted) return projects.find(project => project.id === wanted)
  return projects.find(project => project.id === previous) ?? projects[0]
}
export const projectUrl = (projectId: string) => `/project?project=${encodeURIComponent(projectId)}`
