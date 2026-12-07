// Visual identity only: technical IDs and API values remain unchanged.
export const APP_ICONS = Object.freeze({
  app: '🤖',
  requirementAnalyst: '📋',
  solutionArchitect: '📐',
  implementationAgent: '💻',
  qaAgent: '🧪',
  codeReviewAgent: '🔍',
  devOpsAgent: '⚙️',
  incidentSupportAgent: '🚨',
  knowledgeBase: '📚',
  metricsDashboard: '📊',
  aiRuns: '▶️',
  guardrails: '🛡️',
});

const SECTION_ICONS = Object.freeze({
  'business-idea': APP_ICONS.app,
  requirements: APP_ICONS.requirementAnalyst,
  architecture: APP_ICONS.solutionArchitect,
  development: APP_ICONS.implementationAgent,
  testing: APP_ICONS.qaAgent,
  'code-review': APP_ICONS.codeReviewAgent,
  release: APP_ICONS.devOpsAgent,
});

export const getSectionIcon = (id) => SECTION_ICONS[id] || '';
