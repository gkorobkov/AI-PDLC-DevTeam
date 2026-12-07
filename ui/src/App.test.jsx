import React from 'react';
import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, beforeEach, afterEach, expect, vi } from 'vitest';
import axios from 'axios';
import App, { createStageMotion, FOLD_LAYOUT_QUERY, STAGE_MOTION, supportsLinearTimingFunction } from './App';

const appCss = readFileSync('src/App.css', 'utf8');

vi.mock('axios', () => ({
  default: {
    post: vi.fn(),
  },
}));

describe('three-phase stage motion', () => {
  it('keeps the configured stage duration when reduced motion is requested', () => {
    const reducedMotionRules = appCss.slice(
      appCss.indexOf('@media (prefers-reduced-motion: reduce)'),
      appCss.indexOf('.app-header')
    );

    expect(reducedMotionRules).toContain('.app .stage-train');
    expect(reducedMotionRules).toContain(
      'transition-duration: var(--stage-navigation-transition, 1s) !important;'
    );
    expect(reducedMotionRules).not.toMatch(/\.stage-train[\s\S]*?transition-duration:\s*1ms/);
  });

  it('uses 0.7s and 15% for each edge of the default 3s motion', () => {
    expect(STAGE_MOTION.totalSeconds).toBe(3);
    expect(STAGE_MOTION.edgeSeconds).toBe(0.7);
    expect(STAGE_MOTION.edgePathPercent).toBe(15);
    expect(STAGE_MOTION.progressAt(0)).toBeCloseTo(0, 8);
    expect(STAGE_MOTION.progressAt(0.7 / 3)).toBeCloseTo(0.15, 8);
    expect(STAGE_MOTION.progressAt(2.3 / 3)).toBeCloseTo(0.85, 8);
    expect(STAGE_MOTION.progressAt(1)).toBeCloseTo(1, 8);
  });

  it('generates a valid monotonic sampled CSS timing function', () => {
    expect(STAGE_MOTION.easing.startsWith('linear(')).toBe(true);
    expect(STAGE_MOTION.easing).toMatch(/^linear\((?:\d(?:\.\d+)? \d+(?:\.\d+)?%)(?:, \d(?:\.\d+)? \d+(?:\.\d+)?%)*\)$/);
    expect(STAGE_MOTION.easing).not.toMatch(/linear\([^,]*%\s+\d/);
    const positions = Array.from({ length: 301 }, (_, index) => STAGE_MOTION.progressAt(index / 300));
    expect(positions.every((value, index) => index === 0 || value >= positions[index - 1])).toBe(true);
  });

  it('falls back safely when the middle would be too short or path settings are invalid', () => {
    const shortMiddle = createStageMotion({ totalSeconds: 1.5, edgeSeconds: 0.7, edgePathPercent: 10 });
    const invalidPath = createStageMotion({ totalSeconds: 3, edgeSeconds: 0.7, edgePathPercent: 60 });
    expect(shortMiddle.totalSeconds).toBe(3);
    expect(shortMiddle.edgeSeconds).toBe(0.7);
    expect(invalidPath.edgePathPercent).toBe(15);
  });

  it('keeps the configured 15% edge target for an adjacent jump', () => {
    const distance = 1;
    const motion = createStageMotion(undefined, distance);
    expect(motion.progressAt(0.7 / 3) * distance).toBeCloseTo(0.15, 8);
    expect((1 - motion.progressAt(2.3 / 3)) * distance).toBeCloseTo(0.15, 8);
    expect(motion.progressAt(1) * distance).toBeCloseTo(distance, 8);
  });

  it.each([3, 6])('softens the edge target when distance %i would otherwise require a speed jump', (distance) => {
    const motion = createStageMotion(undefined, distance);
    expect(motion.progressAt(0.7 / 3) * distance).toBeGreaterThan(0.15);
    expect(motion.progressAt(0.7 / 3)).toBeCloseTo(motion.effectiveEdgePath, 8);
    expect(motion.progressAt(1)).toBe(1);
  });

  it('falls back to one stage for invalid distances', () => {
    for (const distance of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      const motion = createStageMotion(undefined, distance);
      expect(motion.distanceInStages).toBe(1);
      expect(motion.easing).toBe(STAGE_MOTION.easing);
    }
  });

  it.each([1, 3, 6])('produces valid monotonic CSS linear() for distance %i', (distance) => {
    const motion = createStageMotion(undefined, distance);
    expect(motion.easing).toMatch(/^linear\((?:\d(?:\.\d+)? \d+(?:\.\d+)?%)(?:, \d(?:\.\d+)? \d+(?:\.\d+)?%)*\)$/);
    const positions = Array.from({ length: 301 }, (_, index) => motion.progressAt(index / 300));
    expect(positions.every((value, index) => index === 0 || value >= positions[index - 1])).toBe(true);
  });

  it('starts a six-stage jump visibly without a run of zero stops', () => {
    const motion = createStageMotion(undefined, 6);
    const at100ms = motion.progressAt(0.1 / motion.totalSeconds) * 6;
    const at300ms = motion.progressAt(0.3 / motion.totalSeconds) * 6;
    expect(at100ms).toBeGreaterThan(0.005);
    expect(at300ms).toBeGreaterThan(at100ms);
    expect(at300ms).toBeLessThan(0.15);
    expect((motion.easing.match(/0\.00000 /g) || [])).toHaveLength(1);
  });

  it.each([1, 6])('has no velocity jump at either edge boundary for distance %i', (distance) => {
    const motion = createStageMotion(undefined, distance);
    const boundary = motion.edgeSeconds / motion.totalSeconds;
    const delta = 0.0001;
    const startLeft = (motion.progressAt(boundary) - motion.progressAt(boundary - delta)) / delta;
    const startRight = (motion.progressAt(boundary + delta) - motion.progressAt(boundary)) / delta;
    const finishLeft = (motion.progressAt(1 - boundary) - motion.progressAt(1 - boundary - delta)) / delta;
    const finishRight = (motion.progressAt(1 - boundary + delta) - motion.progressAt(1 - boundary)) / delta;

    expect(Math.abs(startLeft - startRight)).toBeLessThan(0.002);
    expect(Math.abs(finishLeft - finishRight)).toBeLessThan(0.002);
  });

  it.each([1, 6])('is symmetric from departure to arrival for distance %i', (distance) => {
    const motion = createStageMotion(undefined, distance);
    for (let index = 0; index <= 100; index += 1) {
      const time = index / 100;
      expect(motion.progressAt(time) + motion.progressAt(1 - time)).toBeCloseTo(1, 8);
    }
  });

  it('provides a safe easing when CSS linear() is unsupported', () => {
    expect(supportsLinearTimingFunction({ supports: () => false })).toBe(false);
    expect(STAGE_MOTION.fallbackEasing).toBe('cubic-bezier(0.42, 0, 0.58, 1)');
  });
});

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
    const header = await screen.findByText('AI PDLC Platform');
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
    expect(document.activeElement).toBe(menuButton);
  });

  it('uses modal semantics, locks scrolling, focuses close, and closes from the overlay', async () => {
    render(<App />);
    const menuButton = screen.getByRole('button', { name: 'Menu' });
    fireEvent.click(menuButton);

    const drawer = screen.getByRole('dialog', { name: 'Menu' });
    const closeButton = screen.getByRole('button', { name: 'Close' });
    expect(drawer.getAttribute('aria-modal')).toBe('true');
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.activeElement).toBe(closeButton);

    fireEvent.click(document.querySelector('.drawer-overlay'));
    expect(drawer.getAttribute('aria-hidden')).toBe('true');
    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(menuButton);
  });

  it('restores the previous scroll style when unmounted while open', () => {
    document.body.style.overflow = 'scroll';
    const { unmount } = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('scroll');
    document.body.style.overflow = '';
  });

  it('updates and persists the phone and tablet font scale live', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    const slider = screen.getByRole('slider', { name: 'Phone and tablet font size' });

    expect(slider.value).toBe('0');
    fireEvent.change(slider, { target: { value: '3' } });

    expect(document.documentElement.style.getPropertyValue('--mobile-font-scale')).toBe('1.3');
    expect(window.localStorage.getItem('ai-pdlc-mobile-font-scale')).toBe('130');
    expect(screen.getByText('130%')).toBeTruthy();
  });

  it('falls back to the default mobile font scale for invalid stored data', () => {
    window.localStorage.setItem('ai-pdlc-mobile-font-scale', '999');
    render(<App />);
    expect(document.documentElement.style.getPropertyValue('--mobile-font-scale')).toBe('1');
  });

  it('uses fixed code defaults for stage sliding and hides motion controls', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    const app = document.querySelector('.app');
    expect(app.style.getPropertyValue('--stage-motion-easing')).toBe(STAGE_MOTION.easing);
    expect(app.style.getPropertyValue('--stage-transition')).toBe('3s');
    expect(app.style.getPropertyValue('--stage-navigation-transition')).toBe('3s');
    expect(screen.queryByRole('combobox', { name: 'Sliding profile' })).toBeNull();
    expect(screen.queryByRole('slider', { name: 'Sliding duration' })).toBeNull();
  });

  it('uses the same distance-aware curve for forward and backward direct jumps', () => {
    render(<App />);
    const app = document.querySelector('.app');
    const tabs = () => document.querySelectorAll('.nav-top .nav-item');

    fireEvent.click(tabs()[6]);
    const forward = app.style.getPropertyValue('--stage-motion-easing');
    // Desktop keeps Testing + Release visible as the terminal pair, so its
    // carousel physically moves five card intervals for this six-stage jump.
    expect(forward).toBe(createStageMotion(undefined, 5).easing);

    fireEvent.click(tabs()[0]);
    const backward = app.style.getPropertyValue('--stage-motion-easing');
    expect(backward).toBe(forward);
  });

  it('highlights the focused visible agent and its navigation without moving the carousel', () => {
    render(<App />);
    const left = document.querySelector('.stage-slide.stage-current');
    const right = document.querySelector('.stage-slide.stage-next');
    const train = document.querySelector('.stage-train');
    const tabs = document.querySelectorAll('.nav-top .nav-item');
    const position = train.style.getPropertyValue('--stage-index');
    fireEvent.focus(right.querySelector('textarea'));
    expect(right.classList.contains('active')).toBe(true);
    expect(left.classList.contains('active')).toBe(false);
    expect(tabs[1].getAttribute('aria-current')).toBe('step');
    expect(tabs[0].getAttribute('aria-current')).toBeNull();
    expect(train.style.getPropertyValue('--stage-index')).toBe(position);
    fireEvent.pointerDown(left.querySelector('.stage-agent-strip'));
    expect(left.classList.contains('active')).toBe(true);
    expect(right.classList.contains('active')).toBe(false);
    expect(tabs[0].getAttribute('aria-current')).toBe('step');
    expect(train.style.getPropertyValue('--stage-index')).toBe(position);
    fireEvent.focus(right.querySelector('.flow-generate'));
    expect(tabs[1].getAttribute('aria-current')).toBe('step');
    fireEvent.click(tabs[2]);
    expect(tabs[2].getAttribute('aria-current')).toBe('step');
    expect(train.style.getPropertyValue('--stage-index')).toBe('2');
  });

  it('keeps adjacent tab navigation on the original one-stage curve', () => {
    render(<App />);
    fireEvent.click(document.querySelectorAll('.nav-top .nav-item')[1]);
    expect(document.querySelector('.app').style.getPropertyValue('--stage-motion-easing')).toBe(STAGE_MOTION.easing);
  });

  it('ignores legacy stored sliding settings', () => {
    window.localStorage.setItem('ai-pdlc-motion-profile', 'fastStart');
    window.localStorage.setItem('ai-pdlc-transition-speed', '1');
    render(<App />);
    const app = document.querySelector('.app');
    expect(app.style.getPropertyValue('--stage-motion-easing')).toBe(STAGE_MOTION.easing);
    expect(app.style.getPropertyValue('--stage-transition')).toBe('3s');
    expect(app.style.getPropertyValue('--stage-navigation-transition')).toBe('3s');
    expect(window.localStorage.getItem('ai-pdlc-motion-profile')).toBe('fastStart');
    expect(window.localStorage.getItem('ai-pdlc-transition-speed')).toBe('1');
  });

  it('keeps settings concise and does not render explanatory helper copy', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(screen.queryByText(/Generated artifact content is not translated automatically/)).toBeNull();
    expect(screen.queryByText(/without changing workflow data/)).toBeNull();
    expect(screen.queryByText(/Desktop text is unchanged/)).toBeNull();
    expect(screen.getByRole('slider', { name: 'Phone and tablet font size' })).toBeTruthy();
    expect(document.querySelector('.drawer select')).toBeNull();
    expect(screen.getAllByRole('button', { name: /^(en|ru|Light|Dark)$/ })).toHaveLength(4);
  });

  it('falls back to 100% for a stored scale below the supported range', () => {
    window.localStorage.setItem('ai-pdlc-mobile-font-scale', '95');
    render(<App />);
    expect(document.documentElement.style.getPropertyValue('--mobile-font-scale')).toBe('1');
    expect(window.localStorage.getItem('ai-pdlc-mobile-font-scale')).toBe('100');
  });

  it('keeps field highlight timing as fixed code settings, not UI controls', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    const app = document.querySelector('.app');
    expect(screen.queryByRole('slider', { name: 'Field highlight duration' })).toBeNull();
    expect(screen.queryByRole('slider', { name: 'Field highlight repeats' })).toBeNull();
    expect(app.style.getPropertyValue('--validation-pulse-cycle')).toBe('2s');
    expect(app.style.getPropertyValue('--validation-pulse-iterations')).toBe('3');
    expect(window.localStorage.getItem('ai-pdlc-field-highlight-duration')).toBeNull();
    expect(window.localStorage.getItem('ai-pdlc-field-highlight-repeats')).toBeNull();
  });

  it('ignores legacy stored field highlight settings', () => {
    window.localStorage.setItem('ai-pdlc-field-highlight-duration', '9');
    window.localStorage.setItem('ai-pdlc-field-highlight-repeats', '0');
    render(<App />);

    const app = document.querySelector('.app');
    expect(app.style.getPropertyValue('--validation-pulse-cycle')).toBe('2s');
    expect(app.style.getPropertyValue('--validation-pulse-iterations')).toBe('3');
    expect(window.localStorage.getItem('ai-pdlc-field-highlight-duration')).toBe('9');
    expect(window.localStorage.getItem('ai-pdlc-field-highlight-repeats')).toBe('0');
  });

  it('keeps validation active for duration times repeats and then cleans it up', () => {
    vi.useFakeTimers();
    render(<App />);
    document.querySelectorAll('.stage-slide.stage-current textarea').forEach((field) => {
      fireEvent.change(field, { target: { value: '' } });
    });
    const generateButton = document.querySelector('.stage-slide.stage-current .flow-generate');
    fireEvent.click(generateButton);

    expect(document.querySelector('textarea.validation-pulse')).toBeTruthy();
    act(() => vi.advanceTimersByTime(6000));
    expect(document.querySelector('textarea.validation-pulse')).toBeTruthy();
    act(() => vi.advanceTimersByTime(101));
    expect(document.querySelector('textarea.validation-pulse')).toBeNull();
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

  it('explains why generation cannot start when current-stage data is missing', () => {
    render(<App />);
    document.querySelectorAll('.stage-slide.stage-current textarea').forEach((field) => {
      fireEvent.change(field, { target: { value: '' } });
    });
    const generateButton = document.querySelector('.stage-slide.stage-current .flow-generate');

    expect(generateButton?.getAttribute('aria-disabled')).toBe('true');
    expect(generateButton?.disabled).toBe(false);
    fireEvent.click(generateButton);

    expect(screen.getByRole('status').textContent).toContain('Enter data in the current “Business idea” block before generating Requirements.');
  });

  it('pulses only empty fields in the clicked current-stage block', () => {
    render(<App />);
    document.querySelectorAll('.stage-slide.stage-current textarea').forEach((field) => {
      fireEvent.change(field, { target: { value: '' } });
    });
    const generateButton = document.querySelector('.stage-slide.stage-current .flow-generate');
    fireEvent.click(generateButton);

    expect(document.querySelectorAll('.stage-slide.stage-current textarea.validation-pulse')).toHaveLength(3);
    expect(document.querySelectorAll('.stage-slide.stage-next textarea.validation-pulse')).toHaveLength(0);
  });

  it('treats whitespace-only fields as empty and restarts validation on repeated clicks', () => {
    render(<App />);
    document.querySelectorAll('.stage-slide.stage-current textarea').forEach((field) => {
      fireEvent.change(field, { target: { value: '' } });
    });
    const currentSlide = document.querySelector('.stage-slide.stage-current');
    const generateButton = currentSlide.querySelector('.flow-generate');
    fireEvent.change(currentSlide.querySelector('textarea'), { target: { value: ' \n  ' } });
    fireEvent.click(generateButton);
    const firstAnimatedField = currentSlide.querySelector('textarea.validation-pulse');

    fireEvent.click(generateButton);
    const restartedField = currentSlide.querySelector('textarea.validation-pulse');
    expect(firstAnimatedField).toBeTruthy();
    expect(restartedField).toBeTruthy();
    expect(restartedField).not.toBe(firstAnimatedField);
    expect(generateButton.getAttribute('aria-busy')).toBeNull();
  });

  it('allows generation when any one current-block field has meaningful content', () => {
    render(<App />);
    const currentSlide = document.querySelector('.stage-slide.stage-current');
    const fields = currentSlide.querySelectorAll('textarea');
    const generateButton = currentSlide.querySelector('.flow-generate');
    fireEvent.change(fields[1], { target: { value: 'Customer account context' } });
    fireEvent.click(generateButton);

    expect(generateButton.getAttribute('aria-busy')).toBe('true');
    expect(currentSlide.querySelectorAll('textarea.validation-pulse')).toHaveLength(0);
  });

  it('does not use Business idea data to generate Architecture from an empty Requirements block', async () => {
    render(<App />);
    fireEvent.click(screen.getByText('Use Case 2'));

    const requirementsSlide = document.querySelector('.stage-slide.stage-next');
    const generateArchitecture = requirementsSlide.querySelector('.flow-generate');
    fireEvent.click(generateArchitecture);

    expect(screen.getByRole('status').textContent).toContain(
      'Enter data in the current “Requirements” block before generating Architecture.'
    );
    expect(generateArchitecture.getAttribute('aria-busy')).toBeNull();
    expect(generateArchitecture.querySelector('.btn-spinner')).toBeNull();

    await new Promise((resolve) => window.setTimeout(resolve, 800));
    const architectureSlide = document.querySelectorAll('.stage-slide')[2];
    expect(architectureSlide.querySelector('textarea')?.value).toBe('');
  });

  it('generates Architecture from manually entered Requirements data', async () => {
    render(<App />);
    const requirementsSlide = document.querySelector('.stage-slide.stage-next');
    const requirementsInput = requirementsSlide.querySelector('textarea');
    const generateArchitecture = requirementsSlide.querySelector('.flow-generate');

    fireEvent.change(requirementsInput, {
      target: { value: 'Manual requirements: support SSO and retain audit events for 24 months.' },
    });
    fireEvent.click(generateArchitecture);

    expect(generateArchitecture.getAttribute('aria-busy')).toBe('true');
    await waitFor(() => {
      const architectureSlide = document.querySelectorAll('.stage-slide')[2];
      expect(architectureSlide.querySelector('textarea')?.value).toContain('Manual requirements: support SSO');
    }, { timeout: 2000 });
  });

  it('shows busy feedback only on the action that is running', () => {
    render(<App />);
    const currentSlide = document.querySelector('.stage-slide.stage-current');
    const analyzeButton = currentSlide.querySelector('.flow-analyze');
    const generateButton = currentSlide.querySelector('.flow-generate');

    fireEvent.click(analyzeButton);

    expect(analyzeButton.getAttribute('aria-busy')).toBe('true');
    expect(analyzeButton.querySelector('.btn-spinner')).toBeTruthy();
    expect(generateButton.getAttribute('aria-busy')).toBeNull();
    expect(generateButton.querySelector('.btn-spinner')).toBeNull();
  });

  it('locks actions in the adjacent visible panel while an action is running', () => {
    render(<App />);
    const currentSlide = document.querySelector('.stage-slide.stage-current');
    const nextSlide = document.querySelector('.stage-slide.stage-next');
    const currentAnalyze = currentSlide.querySelector('.flow-analyze');
    const nextAnalyze = nextSlide.querySelector('.flow-analyze');
    const nextGenerate = nextSlide.querySelector('.flow-generate');

    fireEvent.click(currentAnalyze);

    expect(nextAnalyze.disabled).toBe(true);
    expect(nextGenerate.disabled).toBe(true);
    fireEvent.click(nextAnalyze);
    expect(currentAnalyze.getAttribute('aria-busy')).toBe('true');
    expect(nextAnalyze.getAttribute('aria-busy')).toBeNull();
    expect(nextAnalyze.querySelector('.btn-spinner')).toBeNull();
  });

  it('opens metrics as a separate right-side drawer', async () => {
    render(<App />);
    await screen.findByText('API online');

    const metricsButton = screen.getByRole('button', { name: /Metrics/i });
    fireEvent.click(metricsButton);

    expect(metricsButton.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText('Metrics').className).toContain('open');
  });

  it('opens AI Runs directly after Metrics and preserves its form when switching stages', async () => {
    render(<App />);
    await screen.findByText('API online');
    const metrics = screen.getByRole('button', { name: 'Metrics' });
    const runs = screen.getByRole('button', { name: 'AI Runs' });
    const workspace = document.getElementById('ai-runs-workspace');
    expect(metrics.nextElementSibling).toBe(runs);
    expect(workspace.hidden).toBe(true);
    fireEvent.click(metrics);
    fireEvent.click(runs);
    expect(metrics.getAttribute('aria-pressed')).toBe('false');
    expect(runs.getAttribute('aria-pressed')).toBe('true');
    expect(workspace.hidden).toBe(false);
    expect(document.querySelector('.stage-carousel').hidden).toBe(true);
    fireEvent.change(screen.getByLabelText('Business idea or question'), { target: { value: 'Retained draft' } });
    fireEvent.click(document.querySelector('.nav-top .nav-item'));
    expect(workspace.hidden).toBe(true);
    expect(document.querySelector('.stage-carousel').hidden).toBe(false);
    fireEvent.click(runs);
    expect(screen.getByLabelText('Business idea or question').value).toBe('Retained draft');
    fireEvent.click(runs);
    expect(workspace.hidden).toBe(true);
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

  it('uses the shared Fold query and one full-width panel on an unfolded primary-touch viewport', async () => {
    const listeners = new Set();
    const media = {
      matches: true,
      media: FOLD_LAYOUT_QUERY,
      addEventListener: vi.fn((event, listener) => listeners.add(listener)),
      removeEventListener: vi.fn((event, listener) => listeners.delete(listener)),
    };
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn((query) => {
      expect(query).toBe(
        '(max-width: 920px), (min-width: 921px) and (max-width: 1180px) and (hover: none) and (pointer: coarse)'
      );
      return media;
    });

    const { unmount } = render(<App />);
    await waitFor(() => {
      expect(document.querySelector('.stage-train')?.style.getPropertyValue('--stage-visible')).toBe('1');
      expect(document.querySelector('.stage-slide.stage-next')?.getAttribute('aria-hidden')).toBe('true');
    });

    unmount();
    expect(media.removeEventListener).toHaveBeenCalled();
    window.matchMedia = originalMatchMedia;
  });

  it('keeps two carousel panels at the same medium width without primary touch', async () => {
    const media = {
      matches: false,
      media: FOLD_LAYOUT_QUERY,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn((query) => {
      expect(query).toBe(FOLD_LAYOUT_QUERY);
      return media;
    });

    const { unmount } = render(<App />);
    await waitFor(() => {
      expect(document.querySelector('.stage-train')?.style.getPropertyValue('--stage-visible')).toBe('2');
      expect(document.querySelector('.stage-slide.stage-next')?.getAttribute('aria-hidden')).toBe('false');
    });

    unmount();
    window.matchMedia = originalMatchMedia;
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

  it('keeps short artifact editors at three rows when the first character is typed', () => {
    render(<App />);
    const editor = document.querySelector('.stage-slide.stage-current textarea');
    expect(editor.getAttribute('rows')).toBe('3');
    fireEvent.change(editor, { target: { value: 'A' } });
    expect(document.querySelector('.stage-slide.stage-current textarea').getAttribute('rows')).toBe('3');
  });

  it('moves a valid right-panel generation source to the left', () => {
    render(<App />);
    const right = document.querySelector('.stage-slide.stage-next');
    fireEvent.change(right.querySelector('textarea'), { target: { value: 'One requirement is enough' } });
    fireEvent.click(right.querySelector('.flow-generate'));
    expect(document.querySelector('.stage-train').getAttribute('style')).toContain('--stage-index: 1');
  });

  it('does not shift when generation starts from the left panel', () => {
    render(<App />);
    fireEvent.click(screen.getByText('Use Case 1'));
    fireEvent.click(document.querySelector('.stage-slide.stage-current .flow-generate'));
    expect(document.querySelector('.stage-train').getAttribute('style')).toContain('--stage-index: 0');
  });

  it('keeps Release selected while displaying the terminal Testing and Release pair', () => {
    render(<App />);
    const releaseTab = screen.getAllByRole('button', { name: /Release/i }).find((button) => button.className.includes('nav-item'));
    fireEvent.click(releaseTab);
    expect(releaseTab.getAttribute('aria-current')).toBe('step');
    expect(document.querySelector('.stage-train').getAttribute('style')).toContain('--stage-index: 5');
    expect(document.querySelector('.stage-slide.stage-current').getAttribute('aria-label')).toBeNull();
    expect(document.querySelector('.stage-slide.stage-current section').getAttribute('aria-label')).toBe('Testing');
    expect(document.querySelector('.stage-slide.stage-next section').getAttribute('aria-label')).toBe('Release');
    expect(document.querySelector('.stage-slide.stage-next').classList.contains('active')).toBe(true);
    expect(document.querySelector('.stage-slide.stage-current').classList.contains('active')).toBe(false);
  });

  it('keeps empty Release Deploy actionable and explains what is missing', () => {
    render(<App />);
    const releaseTab = screen.getAllByRole('button', { name: /Release/i }).find((button) => button.className.includes('nav-item'));
    fireEvent.click(releaseTab);
    const releasePanel = document.querySelector('.stage-slide.stage-next section');
    const deploy = releasePanel.querySelector('.flow-deploy');
    expect(deploy.disabled).toBe(false);
    fireEvent.click(deploy);
    expect(screen.getByText(/Enter data in the current “Release” block/)).toBeTruthy();
    expect(releasePanel.querySelector('textarea.validation-pulse')).toBeTruthy();
  });

  it('deploys a populated Release in demo mode with approval feedback', async () => {
    render(<App />);
    const releaseTab = screen.getAllByRole('button', { name: /Release/i }).find((button) => button.className.includes('nav-item'));
    fireEvent.click(releaseTab);
    const releasePanel = document.querySelector('.stage-slide.stage-next section');
    fireEvent.change(releasePanel.querySelector('textarea'), { target: { value: 'Release plan is ready' } });
    const deploy = releasePanel.querySelector('.flow-deploy');
    fireEvent.click(deploy);
    expect(deploy.getAttribute('aria-busy')).toBe('true');
    expect(deploy.textContent).toContain('Deploying');
    await waitFor(() => expect(deploy.textContent).toContain('Deployed'), { timeout: 1200 });
    expect(screen.getByText(/Production approval is still required/)).toBeTruthy();
  });

  it('uses the fixed code speed for carousel and metrics motion', () => {
    render(<App />);
    const app = document.querySelector('.app');
    expect(app.style.getPropertyValue('--stage-transition')).toBe('3s');
    expect(app.style.getPropertyValue('--stage-navigation-transition')).toBe('3s');
  });

  it('renders localized role-first agent headings without changing tabs', () => {
    render(<App />);
    expect(screen.getByText('Business Idea Agent')).toBeTruthy();
    expect(screen.getByText('Requirements Agent')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'ru' })[0]);
    expect(screen.getByText('Агент бизнес-идеи')).toBeTruthy();
    expect(screen.getByText('Агент требований')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Бизнес идея/ }).length).toBeGreaterThan(0);
  });
});
