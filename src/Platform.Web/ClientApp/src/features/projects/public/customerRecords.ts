export { projectsBaseUrl, projectsPageSize, type ProjectListResponse } from '../api/projectApi'
export { formatOpportunityAmount, getStageName, useStageText } from '../model/projectLabels'
export { projectChoices } from '../model/workflow'
export { ProjectName } from '../components/ProjectName'

/** The same outcome must match its legend in both the portfolio and customer views. */
export const projectResultColors: Record<string, string> = {
  open: 'var(--app-measure-secondary)',
  won: 'var(--app-measure)',
  lost: 'var(--mantine-color-dimmed)',
  invalid: 'var(--app-measure-muted)',
}
