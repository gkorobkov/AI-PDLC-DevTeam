import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, beforeEach, afterEach, expect, vi } from 'vitest';
import axios from 'axios';
import App from './App';

vi.mock('axios', () => ({
  default: {
    post: vi.fn(),
  },
}));

describe('App', () => {
  beforeEach(() => {
    window.localStorage.clear();
    global.fetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        json: async () => ({ status: 'healthy' }),
      })
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders the app header', async () => {
    render(<App />);
    const header = await screen.findByText('AI PDLC Development Team');
    expect(header).toBeTruthy();
  });

  it('toggles the settings drawer from the hamburger and exposes its state', async () => {
    render(<App />);
    await screen.findByText('API online');

    const menuButton = screen.getByRole('button', { name: 'Menu' });
    const drawer = document.getElementById('settings-drawer');
    expect(menuButton.getAttribute('aria-expanded')).toBe('false');
    expect(drawer?.getAttribute('aria-hidden')).toBe('true');

    fireEvent.click(menuButton);
    expect(menuButton.getAttribute('aria-expanded')).toBe('true');
    expect(drawer?.className).toContain('open');

    fireEvent.click(menuButton);
    expect(menuButton.getAttribute('aria-expanded')).toBe('false');
    expect(drawer?.className).not.toContain('open');
  });

  it('closes the settings drawer with Escape', async () => {
    render(<App />);
    await screen.findByText('API online');

    const menuButton = screen.getByRole('button', { name: 'Menu' });
    fireEvent.click(menuButton);
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(menuButton.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById('settings-drawer')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('generates the next-stage artifact and confirms it into the active tab', async () => {
    render(<App />);

    fireEvent.click(screen.getByText('Use Case 1'));
    fireEvent.click(screen.getByRole('button', { name: /Generate requirements/i }));

    await screen.findByText('Problem statement');
    const activeNextButton = document.querySelector('.stage-slide.stage-current .stage-panel-footer .flow-next');
    expect(activeNextButton).toBeTruthy();
    expect(activeNextButton.disabled).toBe(false);
    fireEvent.click(activeNextButton);

    await waitFor(() => {
      const requirementsTab = screen
        .getAllByRole('button', { name: /Requirements/i })
        .find((button) => button.className.includes('nav-item'));
      expect(requirementsTab?.getAttribute('aria-current')).toBe('step');
      expect(document.querySelector('.stage-train')?.getAttribute('style')).toContain('--stage-index: 1');
    }, { timeout: 2500 });
  }, 10000);

  it('opens metrics as a separate right-side drawer', async () => {
    render(<App />);
    await screen.findByText('API online');

    const metricsButton = screen.getByRole('button', { name: /Metrics/i });
    fireEvent.click(metricsButton);

    expect(metricsButton.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText('Metrics').className).toContain('open');
  });

  it('moves carousel by exactly one panel from any visible next or back button', async () => {
    render(<App />);

    const train = document.querySelector('.stage-train');
    const rightPanelNext = document.querySelector('.stage-slide.stage-next .flow-next');
    expect(rightPanelNext).toBeTruthy();

    fireEvent.click(rightPanelNext);
    await waitFor(() => {
      expect(train?.getAttribute('style')).toContain('--stage-index: 1');
    });

    const rightPanelBack = document.querySelector('.stage-slide.stage-next .flow-back');
    expect(rightPanelBack).toBeTruthy();
    fireEvent.click(rightPanelBack);
    await waitFor(() => {
      expect(train?.getAttribute('style')).toContain('--stage-index: 0');
    });
  });

  it('moves stages with a dominant horizontal swipe on phones', async () => {
    render(<App />);
    await screen.findByText('API online');
    const carousel = document.querySelector('.stage-carousel');

    fireEvent.touchStart(carousel, { touches: [{ clientX: 190, clientY: 240 }] });
    fireEvent.touchEnd(carousel, { changedTouches: [{ clientX: 90, clientY: 250 }] });

    await waitFor(() => {
      expect(document.querySelector('.stage-train')?.getAttribute('style')).toContain('--stage-index: 1');
    });

    fireEvent.touchStart(carousel, { touches: [{ clientX: 80, clientY: 240 }] });
    fireEvent.touchEnd(carousel, { changedTouches: [{ clientX: 170, clientY: 246 }] });

    await waitFor(() => {
      expect(document.querySelector('.stage-train')?.getAttribute('style')).toContain('--stage-index: 0');
    });
  });

  it('preserves the current stage during a vertical swipe', async () => {
    render(<App />);
    await screen.findByText('API online');
    const carousel = document.querySelector('.stage-carousel');

    fireEvent.touchStart(carousel, { touches: [{ clientX: 120, clientY: 100 }] });
    fireEvent.touchEnd(carousel, { changedTouches: [{ clientX: 130, clientY: 260 }] });

    expect(document.querySelector('.stage-train')?.getAttribute('style')).toContain('--stage-index: 0');
  });
});
