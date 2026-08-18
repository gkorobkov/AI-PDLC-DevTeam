import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
    const header = await screen.findByText('AI PDLC Development Team Platform');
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

    expect(document.documentElement.style.getPropertyValue('--mobile-font-scale')).toBe('1.15');
    expect(window.localStorage.getItem('ai-pdlc-mobile-font-scale')).toBe('115');
    expect(screen.getByText('115%')).toBeTruthy();
  });

  it('falls back to the default mobile font scale for invalid stored data', () => {
    window.localStorage.setItem('ai-pdlc-mobile-font-scale', '999');
    render(<App />);
    expect(document.documentElement.style.getPropertyValue('--mobile-font-scale')).toBe('1');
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
    expect(app.style.getPropertyValue('--validation-pulse-cycle')).toBe('4s');
    expect(app.style.getPropertyValue('--validation-pulse-iterations')).toBe('3');
    expect(window.localStorage.getItem('ai-pdlc-field-highlight-duration')).toBeNull();
    expect(window.localStorage.getItem('ai-pdlc-field-highlight-repeats')).toBeNull();
  });

  it('ignores legacy stored field highlight settings', () => {
    window.localStorage.setItem('ai-pdlc-field-highlight-duration', '9');
    window.localStorage.setItem('ai-pdlc-field-highlight-repeats', '0');
    render(<App />);

    const app = document.querySelector('.app');
    expect(app.style.getPropertyValue('--validation-pulse-cycle')).toBe('4s');
    expect(app.style.getPropertyValue('--validation-pulse-iterations')).toBe('3');
    expect(window.localStorage.getItem('ai-pdlc-field-highlight-duration')).toBe('9');
    expect(window.localStorage.getItem('ai-pdlc-field-highlight-repeats')).toBe('0');
  });

  it('keeps validation active for duration times repeats and then cleans it up', () => {
    vi.useFakeTimers();
    render(<App />);
    const generateButton = document.querySelector('.stage-slide.stage-current .flow-generate');
    fireEvent.click(generateButton);

    expect(document.querySelector('textarea.validation-pulse')).toBeTruthy();
    act(() => vi.advanceTimersByTime(12000));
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
    const generateButton = document.querySelector('.stage-slide.stage-current .flow-generate');

    expect(generateButton?.getAttribute('aria-disabled')).toBe('true');
    expect(generateButton?.disabled).toBe(false);
    fireEvent.click(generateButton);

    expect(screen.getByRole('status').textContent).toContain('Enter data in the current “Business idea” block before generating Requirements.');
  });

  it('pulses only empty fields in the clicked current-stage block', () => {
    render(<App />);
    const generateButton = document.querySelector('.stage-slide.stage-current .flow-generate');
    fireEvent.click(generateButton);

    expect(document.querySelectorAll('.stage-slide.stage-current textarea.validation-pulse')).toHaveLength(3);
    expect(document.querySelectorAll('.stage-slide.stage-next textarea.validation-pulse')).toHaveLength(0);
  });

  it('treats whitespace-only fields as empty and restarts validation on repeated clicks', () => {
    render(<App />);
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

  it('uses the visual speed for carousel and metrics motion', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    fireEvent.change(screen.getByRole('slider', { name: 'Visual speed' }), { target: { value: '0' } });
    const app = document.querySelector('.app');
    expect(app.style.getPropertyValue('--stage-transition')).toBe('1s');
    expect(app.style.getPropertyValue('--stage-navigation-transition')).toBe('1s');
  });

  it('renders localized role-first agent headings without changing tabs', () => {
    render(<App />);
    expect(screen.getByText('Business Idea Agent')).toBeTruthy();
    expect(screen.getByText('Requirements Agent')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'ru' })[0]);
    expect(screen.getByText('Агент бизнес-идеи')).toBeTruthy();
    expect(screen.getByText('Агент требований')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /\d\s+Бизнес идея/ }).length).toBeGreaterThan(0);
  });
});
