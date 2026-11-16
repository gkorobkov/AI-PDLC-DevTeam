import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import PlatformWorkspace from './PlatformWorkspace';

const json = (data, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 503, json: async () => data });
afterEach(() => vi.restoreAllMocks());

describe('persistent backend scenarios', () => {
  it('requires approval, submits a workflow and polls mode and source files', async () => {
    const calls = [];
    global.fetch = vi.fn((path, options) => {
      calls.push([path, options]);
      if (options?.method === 'POST') return json({ run_id: 'run-1', status: 'queued', mode: 'mock' });
      if (path.endsWith('/artifacts')) return json([{ agent_id: 'development', content: { summary: 'Draft', files: [{ path: 'main.py', content: 'print("<script>")' }] } }]);
      return json({ run_id: 'run-1', status: 'completed', mode: 'mock', current_step: 'code-review' });
    });
    render(<PlatformWorkspace locale="en" />);
    fireEvent.click(screen.getByText('Backend AI scenarios and run history'));
    const start = screen.getByRole('button', { name: 'Start scenario' });
    expect(start.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Business idea or question'), { target: { value: 'Hello endpoint' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(start);
    await screen.findByText('main.py');
    expect(screen.getByText('MOCK')).toBeTruthy();
    expect(screen.getByText('print("<script>")')).toBeTruthy();
    expect(JSON.parse(calls[0][1].body)).toEqual({ prompt: 'Hello endpoint' });
    expect(document.querySelector('.platform-results script')).toBeNull();
  });

  it.each([['tools', '/api/tools/query'], ['knowledge', '/api/knowledge/ask']])('routes %s requests and displays backend errors', async (scenario, endpoint) => {
    global.fetch = vi.fn(() => json({ detail: 'Runtime unavailable' }, false));
    render(<PlatformWorkspace locale="en" />);
    fireEvent.click(screen.getByText('Backend AI scenarios and run history'));
    fireEvent.change(screen.getByLabelText('Scenario'), { target: { value: scenario } });
    fireEvent.change(screen.getByLabelText('Business idea or question'), { target: { value: 'Question' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Start scenario' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Runtime unavailable');
    expect(global.fetch.mock.calls[0][0]).toBe(endpoint);
  });

  it('loads saved runs without starting a new execution', async () => {
    global.fetch = vi.fn((path) => {
      if (path === '/api/runs') return json([{ run_id: 'saved', kind: 'knowledge', mode: 'real', status: 'completed', created_at: 'today' }]);
      if (path.endsWith('/artifacts')) return json([{ agent_id: 'knowledge-agent', content: { answer: 'Policy answer', sources: ['ai_pdlc_policy.md'] } }]);
      return json({ run_id: 'saved', mode: 'real', status: 'completed' });
    });
    render(<PlatformWorkspace locale="en" />);
    fireEvent.click(screen.getByText('Backend AI scenarios and run history'));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh history' }));
    fireEvent.click(await screen.findByRole('button', { name: /today/ }));
    await waitFor(() => expect(screen.getByText('Policy answer')).toBeTruthy());
    expect(screen.getByText('Sources: ai_pdlc_policy.md')).toBeTruthy();
    expect(global.fetch.mock.calls.every(([, options]) => !options?.method)).toBe(true);
  });
});
