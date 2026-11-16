import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { APP_ICONS, getSectionIcon } from './icons';
import Navigation from './components/Navigation';

describe('PDLC visual identity', () => {
  it('maps stable workflow IDs to approved icons', () => {
    expect(['business-idea', 'requirements', 'architecture', 'development', 'testing', 'code-review', 'release'].map(getSectionIcon))
      .toEqual(['🤖', '📋', '📐', '💻', '🧪', '🔍', '⚙️']);
    expect(getSectionIcon('unknown')).toBe('');
    expect(APP_ICONS.metricsDashboard).toBe('📊');
    expect(APP_ICONS.guardrails).toBe('🛡️');
  });

  it('keeps navigation names, active state and technical IDs independent of decorative icons', () => {
    const selected = [];
    render(<Navigation activeTab="requirements" steps={[{ id: 'requirements', label: 'Requirements' }, { id: 'architecture', label: 'Architecture' }]} setActiveTab={(id) => selected.push(id)} />);
    const requirements = screen.getByRole('button', { name: 'Requirements' });
    expect(requirements.getAttribute('aria-current')).toBe('step');
    expect(requirements.querySelector('[aria-hidden="true"]').textContent).toBe('📋');
    fireEvent.click(screen.getByRole('button', { name: 'Architecture' }));
    expect(selected).toEqual(['architecture']);
  });
});
