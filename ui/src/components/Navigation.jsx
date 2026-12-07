import React from 'react';
import { APP_ICONS, getSectionIcon } from '../icons';
import EmojiIcon from './EmojiIcon';

function Navigation({
  activeTab,
  setActiveTab,
  labels,
  variant = 'drawer',
  steps,
  metricsLabel,
  metricsOpen = false,
  onToggleMetrics,
  aiRunsOpen = false,
  onToggleAiRuns,
}) {
  const tabs = steps || [
    { id: 'business-idea', label: labels.businessIdea },
    { id: 'requirements', label: labels.requirements },
    { id: 'architecture', label: labels.architecture },
    { id: 'development', label: labels.development },
    { id: 'code-review', label: labels.codeReview },
    { id: 'testing', label: labels.testing },
    { id: 'release', label: labels.release },
  ];

  return (
    <nav className={`nav nav-${variant}`} aria-label="PDLC workflow steps">
      {tabs.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
        <button
          key={tab.id}
          type="button"
          className={`nav-item ${isActive ? 'active' : ''}`}
          onClick={() => setActiveTab(tab.id)}
          aria-current={isActive ? 'step' : undefined}
        >
          <EmojiIcon icon={getSectionIcon(tab.id)} />
          <span className="nav-step-copy">
            <span>{tab.label}</span>
          </span>
          {variant === 'drawer' && <span className="nav-arrow" aria-hidden="true">&gt;</span>}
        </button>
        );
      })}
      {metricsLabel && (
        <button
          type="button"
          className={`nav-item nav-metrics ${metricsOpen ? 'active' : ''}`}
          onClick={onToggleMetrics}
          aria-pressed={metricsOpen}
        >
          <EmojiIcon icon={APP_ICONS.metricsDashboard} />
          <span className="nav-step-copy">
            <span>{metricsLabel}</span>
          </span>
        </button>
      )}
      {onToggleAiRuns && (
        <button
          type="button"
          className={`nav-item nav-ai-runs ${aiRunsOpen ? 'active' : ''}`}
          onClick={onToggleAiRuns}
          aria-pressed={aiRunsOpen}
          aria-controls="ai-runs-workspace"
        >
          <EmojiIcon icon={APP_ICONS.aiRuns} />
          <span className="nav-step-copy"><span>AI Runs</span></span>
        </button>
      )}
    </nav>
  );
}

export default Navigation;
