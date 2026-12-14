import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { GrammarMode } from '../../../components/GrammarMode/GrammarMode';
import type { GrammarPattern, GrammarExercise } from '../../../components/GrammarMode/types';
import { API_URL } from '../../../config/api';

const makePattern = (overrides: Partial<GrammarPattern> = {}): GrammarPattern => ({
  id: 1,
  pattern: '〜てもいいです',
  category: 'Permission',
  jlpt_level: 'N4',
  formation_rules: [{ rule: 'Verb-て + もいいです' }],
  examples: [{ jp: '行ってもいいです', en: 'You may go' }],
  common_mistakes: [],
  ...overrides,
});

const mockPatterns: GrammarPattern[] = [
  makePattern({ id: 1, pattern: '〜てもいいです', category: 'Permission', related_patterns: [2] }),
  makePattern({
    id: 2,
    pattern: '〜てはいけません',
    category: 'Prohibition',
    related_patterns: [1],
    formation_rules: [{ rule: 'Verb-て + はいけません' }],
    examples: [{ jp: '行ってはいけません', en: 'You must not go' }],
  }),
  makePattern({
    id: 3,
    pattern: 'は (topic marker)',
    category: 'Particles',
    jlpt_level: 'N5',
    related_patterns: [],
    formation_rules: [],
    examples: [],
  }),
];

const exercisesByPattern: Record<number, GrammarExercise & { pattern_id: number }> = {
  1: {
    id: 101,
    pattern_id: 1,
    type: 'construction',
    prompt: 'Ask for permission to go',
    context: 'Polite form',
    correct_answer: '行ってもいいです',
    hints: [],
    difficulty: 1,
  },
  2: {
    id: 102,
    pattern_id: 2,
    type: 'construction',
    prompt: 'Say you must not go',
    context: 'Polite form',
    correct_answer: '行ってはいけません',
    hints: [],
    difficulty: 1,
  },
};

const exercisesById = Object.fromEntries(
  Object.values(exercisesByPattern).map((ex) => [ex.id, ex])
);

const mockRelationships = [
  { id: 1, from_pattern_id: 1, to_pattern_id: 2, relationship_type: 'opposite', strength: 0.9 },
];

const LocationProbe = () => {
  const location = useLocation();
  return <div data-testid="location-path">{location.pathname}</div>;
};

const getPath = () => screen.getByTestId('location-path').textContent;

const jsonResponse = (body: unknown, ok = true) =>
  Promise.resolve({
    ok,
    json: () => Promise.resolve(body),
  } as Response);

const mockGrammarFetch = (duePatterns: GrammarPattern[] = []) => {
  const dueCount = duePatterns.length;
  vi.mocked(fetch).mockImplementation((input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();

    if (url.includes('/api/grammar/patterns') && url.endsWith('/related')) {
      const id = Number(url.split('/api/grammar/patterns/')[1].split('/')[0]);
      const related = mockPatterns.filter((p) => p.id !== id && p.related_patterns?.length);
      return jsonResponse({ patterns: related });
    }
    if (url.includes('/api/grammar/patterns') && url.endsWith('/exercise')) {
      const id = Number(url.split('/api/grammar/patterns/')[1].split('/')[0]);
      return jsonResponse({ exercise: exercisesByPattern[id] ?? null });
    }
    if (url.includes('/api/grammar/exercises/')) {
      const id = Number(url.split('/api/grammar/exercises/')[1]);
      return jsonResponse({ exercise: exercisesById[id] ?? null });
    }
    if (url.endsWith('/api/grammar/patterns')) {
      return jsonResponse({ patterns: mockPatterns, count: mockPatterns.length });
    }
    if (url.endsWith('/api/grammar/review')) {
      return jsonResponse({ patterns: duePatterns, count: dueCount });
    }
    if (url.endsWith('/api/grammar/confusion-stats')) {
      return jsonResponse({ topConfusions: [] });
    }
    if (url.endsWith('/api/grammar/relationships')) {
      return jsonResponse({ relationships: mockRelationships });
    }
    if (url.endsWith('/api/furigana')) {
      return jsonResponse({ with_furigana: '<ruby>行<rt>い</rt></ruby>ってもいいです' });
    }
    return jsonResponse({}, false);
  });
};

const renderGrammarMode = (opts: { duePatterns?: GrammarPattern[] } = {}) => {
  mockGrammarFetch(opts.duePatterns ?? []);
  return render(
    <MemoryRouter initialEntries={['/grammar']}>
      <LocationProbe />
      <GrammarMode />
    </MemoryRouter>
  );
};

const startPatternFromCard = async (patternText: string) => {
  fireEvent.click(await screen.findByText(patternText));
  return screen.findByPlaceholderText('Your answer in Japanese...');
};

describe('GrammarMode container', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(localStorage.getItem).mockReturnValue(null);
  });

  describe('header stats and navigation', () => {
    it('shows the pattern count and due badge on the selection screen when reviews are due', async () => {
      renderGrammarMode({ duePatterns: [mockPatterns[0], mockPatterns[1]] });

      await screen.findByLabelText('Permission');

      expect(screen.getByText('3 patterns')).toBeInTheDocument();
      expect(screen.getByText('2 due')).toBeInTheDocument();
      expect(screen.getByText('🔥 2 patterns ready for review')).toBeInTheDocument();
    });

    it('shows the pattern count without a due badge when no reviews are due', async () => {
      renderGrammarMode();

      await screen.findByLabelText('Permission');

      expect(screen.getByText('3 patterns')).toBeInTheDocument();
      expect(screen.queryByText(/^\d+ due$/)).not.toBeInTheDocument();
      expect(screen.queryByText(/patterns ready for review/)).not.toBeInTheDocument();
    });

    it('navigates home when Back is clicked on the selection screen with no due reviews', async () => {
      renderGrammarMode();

      await screen.findByLabelText('Permission');
      fireEvent.click(screen.getByRole('button', { name: /Back/i }));

      expect(getPath()).toBe('/');
    });

    it('navigates home when Back is clicked on the selection screen with due reviews', async () => {
      renderGrammarMode({ duePatterns: [mockPatterns[0]] });

      await screen.findByLabelText('Permission');
      fireEvent.click(screen.getByRole('button', { name: /Back/i }));

      expect(getPath()).toBe('/');
    });
  });

  describe('furigana preference', () => {
    it('restores the furigana preference from localStorage', async () => {
      vi.mocked(localStorage.getItem).mockImplementation((key: string) =>
        key === 'grammar_show_furigana' ? 'false' : null
      );

      renderGrammarMode();

      expect(await screen.findByTitle('Show furigana')).toHaveTextContent('漢');
    });

    it('toggles furigana display and persists the preference to localStorage', async () => {
      renderGrammarMode();

      const hideToggle = await screen.findByTitle('Hide furigana');
      expect(hideToggle).toHaveTextContent('あ');

      fireEvent.click(hideToggle);
      expect(screen.getByTitle('Show furigana')).toHaveTextContent('漢');
      expect(localStorage.setItem).toHaveBeenCalledWith('grammar_show_furigana', 'false');

      fireEvent.click(screen.getByTitle('Show furigana'));
      expect(screen.getByTitle('Hide furigana')).toHaveTextContent('あ');
      expect(localStorage.setItem).toHaveBeenCalledWith('grammar_show_furigana', 'true');
    });
  });

  describe('selection ↔ exercise switching', () => {
    it('starts an exercise when a pattern card is clicked and hides header stats', async () => {
      renderGrammarMode({ duePatterns: [mockPatterns[0]] });

      await startPatternFromCard('〜てもいいです');

      expect(screen.getByText('Ask for permission to go')).toBeInTheDocument();
      expect(screen.queryByText('3 patterns')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Permission')).not.toBeInTheDocument();
      await waitFor(() => expect(getPath()).toBe('/grammar/101'));
    });

    it('returns from an active exercise to the selection screen when Back is clicked', async () => {
      renderGrammarMode();

      await startPatternFromCard('〜てもいいです');
      await waitFor(() => expect(getPath()).toBe('/grammar/101'));

      fireEvent.click(screen.getByRole('button', { name: /Back/i }));

      expect(await screen.findByLabelText('Permission')).toBeChecked();
      expect(screen.getByText('3 patterns')).toBeInTheDocument();
      expect(screen.queryByPlaceholderText('Your answer in Japanese...')).not.toBeInTheDocument();
      expect(getPath()).toBe('/grammar');
    });

    it('expands and collapses the Quick Select Groups accordion', async () => {
      renderGrammarMode();

      await screen.findByLabelText('Permission');
      expect(screen.getByText('▶')).toBeInTheDocument();
      expect(screen.queryByText('Permission/Obligation')).not.toBeInTheDocument();

      fireEvent.click(screen.getByText('Quick Select Groups'));
      expect(screen.getByText('▼')).toBeInTheDocument();
      expect(screen.getByText('Permission/Obligation')).toBeInTheDocument();

      fireEvent.click(screen.getByText('Quick Select Groups'));
      expect(screen.getByText('▶')).toBeInTheDocument();
      expect(screen.queryByText('Permission/Obligation')).not.toBeInTheDocument();
    });
  });

  describe('comparison modal from pattern cards', () => {
    it('opens the comparison modal with related patterns and closes without opening the graph', async () => {
      renderGrammarMode();

      const compareButtons = await screen.findAllByTitle('Compare with similar patterns');
      fireEvent.click(compareButtons[0]);

      const comparison = await screen.findByText('🔍 Pattern Comparison');
      const modal = comparison.closest('.comparison-modal') as HTMLElement;
      expect(
        within(modal).getByRole('heading', { name: '〜てはいけません' })
      ).toBeInTheDocument();

      fireEvent.click(within(modal).getByRole('button', { name: '×' }));

      await waitFor(() =>
        expect(screen.queryByText('🔍 Pattern Comparison')).not.toBeInTheDocument()
      );
      expect(
        screen.queryByRole('heading', { name: '🕸️ Pattern Relationship Graph' })
      ).not.toBeInTheDocument();
      expect(screen.getByLabelText('Permission')).toBeInTheDocument();
    });

    it('starts a pattern directly from the comparison modal via Practice This', async () => {
      renderGrammarMode();

      const compareButtons = await screen.findAllByTitle('Compare with similar patterns');
      fireEvent.click(compareButtons[0]);

      const comparison = await screen.findByText('🔍 Pattern Comparison');
      const modal = comparison.closest('.comparison-modal') as HTMLElement;
      const practiceButtons = within(modal).getAllByRole('button', { name: /Practice This/ });
      fireEvent.click(practiceButtons[1]);

      expect(await screen.findByPlaceholderText('Your answer in Japanese...')).toBeInTheDocument();
      expect(screen.getByText('Say you must not go')).toBeInTheDocument();
      expect(screen.queryByText('🔍 Pattern Comparison')).not.toBeInTheDocument();
      await waitFor(() => expect(getPath()).toBe('/grammar/102'));
    });
  });

  describe('pattern graph modal orchestration', () => {
    const openGraph = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'View Graph' }));
      await screen.findByRole('heading', { name: '🕸️ Pattern Relationship Graph' });
      await waitFor(() =>
        expect(document.querySelector('.pattern-graph-footer')?.textContent).toContain(
          'Connections: 1 connections'
        )
      );
    };

    it('opens and closes the pattern relationship graph from the selection screen', async () => {
      renderGrammarMode();

      await openGraph();
      const graphModal = document.querySelector('.pattern-graph-modal') as HTMLElement;
      expect(within(graphModal).getByRole('button', { name: 'All' })).toBeInTheDocument();

      fireEvent.click(within(graphModal).getByRole('button', { name: '×' }));

      expect(
        screen.queryByRole('heading', { name: '🕸️ Pattern Relationship Graph' })
      ).not.toBeInTheDocument();
      expect(screen.getByLabelText('Permission')).toBeInTheDocument();
    });

    it('starts an exercise when a pattern node in the graph is clicked', async () => {
      renderGrammarMode();

      await openGraph();
      const node = document.querySelector('.node-group') as HTMLElement;
      expect(node).toHaveTextContent('〜てもいいです');
      fireEvent.click(node);

      expect(await screen.findByPlaceholderText('Your answer in Japanese...')).toBeInTheDocument();
      expect(screen.getByText('Ask for permission to go')).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: '🕸️ Pattern Relationship Graph' })
      ).not.toBeInTheDocument();
    });

    it('opens comparison from a graph connection and returns to the graph when closed', async () => {
      renderGrammarMode();

      await openGraph();
      fireEvent.click(document.querySelector('.connection-line') as HTMLElement);

      const comparison = await screen.findByText('🔍 Pattern Comparison');
      expect(
        screen.queryByRole('heading', { name: '🕸️ Pattern Relationship Graph' })
      ).not.toBeInTheDocument();

      const modal = comparison.closest('.comparison-modal') as HTMLElement;
      expect(
        within(modal).getByRole('heading', { name: '〜てはいけません' })
      ).toBeInTheDocument();

      fireEvent.click(within(modal).getByRole('button', { name: '×' }));

      await waitFor(() =>
        expect(screen.queryByText('🔍 Pattern Comparison')).not.toBeInTheDocument()
      );
      expect(
        screen.getByRole('heading', { name: '🕸️ Pattern Relationship Graph' })
      ).toBeInTheDocument();
    });

    it('does not reopen the graph after selecting a pattern from a graph-initiated comparison', async () => {
      renderGrammarMode();

      await openGraph();
      fireEvent.click(document.querySelector('.connection-line') as HTMLElement);

      const comparison = await screen.findByText('🔍 Pattern Comparison');
      const modal = comparison.closest('.comparison-modal') as HTMLElement;
      fireEvent.click(within(modal).getAllByRole('button', { name: /Practice This/ })[0]);

      expect(await screen.findByPlaceholderText('Your answer in Japanese...')).toBeInTheDocument();
      expect(screen.queryByText('🔍 Pattern Comparison')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: '🕸️ Pattern Relationship Graph' })
      ).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Back/i }));

      expect(await screen.findByLabelText('Permission')).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: '🕸️ Pattern Relationship Graph' })
      ).not.toBeInTheDocument();
    });
  });
});
