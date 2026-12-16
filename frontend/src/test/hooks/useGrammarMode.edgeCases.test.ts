import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useGrammarMode } from '../../hooks/useGrammarMode';
import type { GrammarPattern } from '../../components/GrammarMode/types';

const mockNavigate = vi.fn();
const mockUseParams: { exerciseId?: string } = { exerciseId: undefined };

vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useParams: () => mockUseParams,
}));

describe('useGrammarMode edge cases', () => {
  const permissionPattern: GrammarPattern = {
    id: 1,
    pattern: '〜てもいいです',
    category: 'Permission',
    jlpt_level: 'N5',
    formation_rules: [],
    examples: [],
    common_mistakes: [],
    related_patterns: [2],
  };

  const prohibitionPattern: GrammarPattern = {
    id: 2,
    pattern: '〜てはいけません',
    category: 'Prohibition',
    jlpt_level: 'N5',
    formation_rules: [],
    examples: [],
    common_mistakes: [],
    related_patterns: [1],
  };

  const topicPattern: GrammarPattern = {
    id: 3,
    pattern: 'は (topic marker)',
    category: 'Particles',
    jlpt_level: 'N5',
    formation_rules: [],
    examples: [],
    common_mistakes: [],
  };

  const subjectPattern: GrammarPattern = {
    id: 4,
    pattern: 'が (subject marker)',
    category: 'Particles',
    jlpt_level: 'N5',
    formation_rules: [],
    examples: [],
    common_mistakes: [],
  };

  const basePatterns = [permissionPattern, prohibitionPattern, topicPattern, subjectPattern];

  const mockExercise = {
    id: 101,
    type: 'construction' as const,
    prompt: 'Complete the sentence',
    context: 'You want to ask for permission',
    correct_answer: '行ってもいいです',
    hints: [],
    difficulty: 1,
  };

  let alertMock: ReturnType<typeof vi.fn>;
  let savedCategories: string | null;

  beforeEach(() => {
    vi.clearAllMocks();
    mockUseParams.exerciseId = undefined;
    savedCategories = null;

    vi.mocked(localStorage.getItem).mockImplementation((key: string) => {
      if (key === 'grammar_selected_categories') return savedCategories;
      return null;
    });
    vi.mocked(localStorage.setItem).mockImplementation(() => {});

    alertMock = vi.fn();
    Object.defineProperty(window, 'alert', {
      writable: true,
      configurable: true,
      value: alertMock,
    });

    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  const jsonResponse = (body: unknown, ok = true) =>
    Promise.resolve({
      ok,
      status: ok ? 200 : 500,
      json: () => Promise.resolve(body),
    } as Response);

  const setupFetchMock = (overrides: Record<string, unknown> = {}) => {
    (global.fetch as ReturnType<typeof vi.fn>).mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/grammar/patterns')) {
        return jsonResponse({ patterns: overrides.patterns ?? basePatterns });
      }
      if (url.includes('/api/grammar/mixed-review')) {
        return jsonResponse({ patterns: overrides.mixedReview ?? [permissionPattern] });
      }
      if (url.includes('/api/grammar/review')) {
        return jsonResponse(overrides.review ?? { count: 0, patterns: [] });
      }
      if (url.includes('/api/grammar/confusion-stats')) {
        return jsonResponse(overrides.confusionStats ?? { topConfusions: [] });
      }
      if (/\/api\/grammar\/patterns\/\d+\/exercise/.test(url)) {
        return jsonResponse({ exercise: overrides.exercise ?? mockExercise });
      }
      if (/\/api\/grammar\/exercises\/\d+/.test(url)) {
        return jsonResponse({ exercise: overrides.exerciseById ?? { ...mockExercise, pattern_id: 1 } });
      }
      if (/\/api\/grammar\/patterns\/\d+\/discrimination/.test(url)) {
        return jsonResponse({ exercise: overrides.discriminationExercise ?? { ...mockExercise, type: 'discrimination' } });
      }
      if (/\/api\/grammar\/patterns\/\d+\/related/.test(url)) {
        return jsonResponse({ patterns: overrides.relatedPatterns ?? [prohibitionPattern] });
      }
      if (url.includes('/api/grammar/check-confusion')) {
        return jsonResponse(overrides.confusionCheck ?? {});
      }
      if (url.includes('/api/grammar/confusion') && init?.method === 'POST') {
        return jsonResponse({});
      }
      if (url.includes('/api/grammar/progress')) {
        if (overrides.progressError) {
          return Promise.reject(overrides.progressError);
        }
        return jsonResponse(overrides.progress ?? { progress: { streak: 1, ease_factor: 2.5 } });
      }
      if (url.includes('/api/counters/')) {
        return jsonResponse({ variants: overrides.variants ?? [] });
      }
      return jsonResponse({}, false);
    });
  };

  const renderLoadedHook = async () => {
    const rendered = renderHook(() => useGrammarMode());
    await waitFor(() => {
      expect(rendered.result.current.patterns.length).toBeGreaterThan(0);
    });
    return rendered;
  };

  describe('Keyboard shortcuts', () => {
    it('submits a non-empty answer when Space is pressed outside form fields', async () => {
      setupFetchMock();
      const { result } = await renderLoadedHook();

      await act(async () => {
        await result.current.startPattern(permissionPattern);
      });
      act(() => {
        result.current.setUserAnswer('行ってもいいです');
      });

      document.body.focus();
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      });

      await waitFor(() => {
        expect(result.current.state).toBe('feedback');
      });
      expect(result.current.feedback?.correct).toBe(true);
    });

    it('does not submit when Space is pressed with a whitespace-only answer', async () => {
      setupFetchMock();
      const { result } = await renderLoadedHook();

      await act(async () => {
        await result.current.startPattern(permissionPattern);
      });
      act(() => {
        result.current.setUserAnswer('   ');
      });

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      });

      expect(result.current.state).toBe('input');
      const progressCalls = vi.mocked(global.fetch).mock.calls.filter(([url]) =>
        String(url).includes('/api/grammar/progress')
      );
      expect(progressCalls).toHaveLength(0);
    });

    it('advances to the next pattern when Space is pressed in feedback state', async () => {
      setupFetchMock();
      const { result } = await renderLoadedHook();

      await act(async () => {
        await result.current.startPattern(permissionPattern);
      });
      act(() => {
        result.current.setUserAnswer('行ってもいいです');
      });
      await act(async () => {
        await result.current.handleSubmit();
      });
      expect(result.current.state).toBe('feedback');

      await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      });

      await waitFor(() => {
        expect(result.current.reviewQueueIndex).toBe(1);
      });
      expect(result.current.currentPattern?.id).toBe(result.current.reviewQueue[1].id);
    });

    it('ignores Space when an input or textarea is focused', async () => {
      setupFetchMock();
      const { result } = await renderLoadedHook();

      await act(async () => {
        await result.current.startPattern(permissionPattern);
      });

      const input = document.createElement('input');
      const textarea = document.createElement('textarea');
      document.body.append(input, textarea);

      input.focus();
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      });
      expect(result.current.reviewQueueIndex).toBe(0);

      textarea.focus();
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      });
      expect(result.current.reviewQueueIndex).toBe(0);
    });

    it('ignores non-Space keys', async () => {
      setupFetchMock();
      const { result } = await renderLoadedHook();

      await act(async () => {
        await result.current.startPattern(permissionPattern);
      });
      act(() => {
        result.current.setUserAnswer('行ってもいいです');
      });

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });

      expect(result.current.state).toBe('input');
    });
  });

  describe('startReview empty states', () => {
    it('alerts when no patterns match the selected categories', async () => {
      savedCategories = JSON.stringify(['Nonexistent']);
      setupFetchMock();
      const { result } = await renderLoadedHook();

      await act(async () => {
        await result.current.startReview(true);
      });

      expect(alertMock).toHaveBeenCalledWith(
        'No patterns found in the selected categories.\n\nTry selecting different categories.'
      );
      expect(result.current.reviewQueue).toHaveLength(0);
      expect(result.current.currentPattern).toBeNull();
    });

    it('includes due-category counts in the alert when due patterns exist outside the pool', async () => {
      let returnEmptyReview = false;
      setupFetchMock();
      vi.mocked(global.fetch).mockImplementation((url: string, init?: RequestInit) => {
        if (url.includes('/api/grammar/review') && returnEmptyReview) {
          return jsonResponse({ count: 0, patterns: [] });
        }
        if (url.includes('/api/grammar/review')) {
          return jsonResponse({
            count: 3,
            patterns: [prohibitionPattern, prohibitionPattern, permissionPattern],
          });
        }
        if (url.endsWith('/api/grammar/patterns')) {
          return jsonResponse({ patterns: basePatterns });
        }
        if (url.includes('/api/grammar/confusion-stats')) {
          return jsonResponse({ topConfusions: [] });
        }
        return jsonResponse({}, false);
      });

      const { result } = await renderLoadedHook();
      await waitFor(() => {
        expect(result.current.duePatterns.length).toBeGreaterThan(0);
      });

      returnEmptyReview = true;
      await act(async () => {
        await result.current.startReview(false);
      });

      expect(alertMock).toHaveBeenCalledTimes(1);
      const message = alertMock.mock.calls[0][0] as string;
      expect(message).toContain('No patterns due for review.');
      expect(message).toContain('The 3 due patterns are from:');
      expect(message).toContain('Prohibition (2)');
      expect(message).toContain('Permission (1)');
    });
  });

  describe('startPattern with counter groups', () => {
    const counterGroup: GrammarPattern = {
      id: 50,
      pattern: '〜個',
      category: 'Numbers',
      jlpt_level: 'N5',
      formation_rules: [],
      examples: [],
      common_mistakes: [],
      isCounterGroup: true,
    };

    const variants: GrammarPattern[] = [
      { ...counterGroup, id: 51, pattern: '一個' },
      { ...counterGroup, id: 52, pattern: '二個' },
    ];

    it('loads a random counter variant enriched with base_form and variants', async () => {
      setupFetchMock({ variants });
      const { result } = await renderLoadedHook();

      await act(async () => {
        await result.current.startPattern(counterGroup);
      });

      expect(result.current.currentPattern?.id).toBeGreaterThanOrEqual(51);
      expect(result.current.currentPattern?.id).toBeLessThanOrEqual(52);
      expect(result.current.currentPattern?.base_form).toBe('〜個');
      expect(result.current.currentPattern?.variants).toEqual(variants);
      expect(result.current.reviewQueue[0].id).toBe(counterGroup.id);
      expect(result.current.state).toBe('input');

      const exerciseCalls = vi.mocked(global.fetch).mock.calls.filter(([url]) =>
        /\/api\/grammar\/patterns\/5[12]\/exercise/.test(String(url))
      );
      expect(exerciseCalls).toHaveLength(1);
    });

    it('falls back to the base pattern when no counter variants are returned', async () => {
      setupFetchMock({ variants: [] });
      const { result } = await renderLoadedHook();

      await act(async () => {
        await result.current.startPattern(counterGroup);
      });

      expect(result.current.currentPattern).toEqual(counterGroup);
      expect(result.current.state).toBe('input');
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/grammar/patterns/50/exercise'),
        expect.any(Object)
      );
    });
  });

  describe('handleCompare', () => {
    it('caps the comparison list at three patterns', async () => {
      setupFetchMock({
        relatedPatterns: [prohibitionPattern, topicPattern, subjectPattern],
      });
      const { result } = await renderLoadedHook();

      await act(async () => {
        await result.current.handleCompare(permissionPattern);
      });

      expect(result.current.comparisonPatterns).toEqual([
        permissionPattern,
        prohibitionPattern,
        topicPattern,
      ]);
    });
  });

  describe('handleDiscriminationSelect', () => {
    const correctOption = {
      pattern_id: 1,
      pattern: '〜てもいいです',
      category: 'Permission',
      is_correct: true,
      explanation: 'Correct: asking for permission.',
    };

    const wrongOption = {
      pattern_id: 2,
      pattern: '〜てはいけません',
      category: 'Prohibition',
      is_correct: false,
      explanation: 'Incorrect: this expresses prohibition.',
    };

    it('records correct feedback and transitions to input after two seconds', async () => {
      setupFetchMock();
      const { result } = await renderLoadedHook();

      await act(async () => {
        await result.current.startDiscriminationDrill();
      });
      expect(result.current.state).toBe('discrimination_select');

      vi.useFakeTimers();
      act(() => {
        result.current.handleDiscriminationSelect(correctOption, permissionPattern);
      });

      expect(result.current.selectedDiscriminationOption).toEqual(correctOption);
      expect(result.current.discriminationFeedback).toEqual({
        isCorrect: true,
        explanation: 'Correct: asking for permission.',
      });
      expect(result.current.state).toBe('discrimination_select');

      act(() => {
        vi.advanceTimersByTime(1999);
      });
      expect(result.current.state).toBe('discrimination_select');

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(result.current.state).toBe('input');

      const confusionPosts = vi.mocked(global.fetch).mock.calls.filter(
        ([url, init]) => String(url).endsWith('/api/grammar/confusion') && init?.method === 'POST'
      );
      expect(confusionPosts).toHaveLength(0);
    });

    it('logs confusion and refreshes stats when an incorrect option is selected', async () => {
      setupFetchMock();
      const { result } = await renderLoadedHook();

      await act(async () => {
        await result.current.startDiscriminationDrill();
      });
      const activePattern = result.current.currentPattern!;
      vi.mocked(global.fetch).mockClear();

      await act(async () => {
        await result.current.handleDiscriminationSelect(wrongOption, activePattern);
      });

      expect(result.current.discriminationFeedback).toEqual({
        isCorrect: false,
        explanation: 'Incorrect: this expresses prohibition.',
      });
      expect(result.current.state).toBe('discrimination_select');

      const confusionCall = vi.mocked(global.fetch).mock.calls.find(
        ([url, init]) => String(url).endsWith('/api/grammar/confusion') && init?.method === 'POST'
      );
      expect(confusionCall).toBeDefined();
      expect(JSON.parse(confusionCall![1]!.body as string)).toEqual({
        patternId: activePattern.id,
        confusedWithPatternId: 2,
        userSentence: `Discrimination error: selected 〜てはいけません instead of ${activePattern.pattern}`,
      });

      const statsCalls = vi.mocked(global.fetch).mock.calls.filter(([url]) =>
        String(url).includes('/api/grammar/confusion-stats')
      );
      expect(statsCalls).toHaveLength(1);
    });
  });

  describe('handleSubmit confusion and failure handling', () => {
    it('sets discriminationAlert and passes confusedWithPatternId when confusion is detected', async () => {
      setupFetchMock({
        confusionCheck: { confusedWith: prohibitionPattern },
      });
      const { result } = await renderLoadedHook();

      await act(async () => {
        await result.current.startPattern(permissionPattern);
      });
      act(() => {
        result.current.setUserAnswer('行ってはいけません');
      });

      await act(async () => {
        await result.current.handleSubmit();
      });

      await waitFor(() => {
        expect(result.current.state).toBe('feedback');
      });
      expect(result.current.discriminationAlert).toEqual({
        confusedWith: prohibitionPattern,
        message: expect.stringContaining('〜てはいけません'),
      });
      expect(result.current.feedback?.confusion?.confusedWith).toEqual(prohibitionPattern);

      const progressCall = vi.mocked(global.fetch).mock.calls.find(([url]) =>
        String(url).includes('/api/grammar/progress')
      );
      expect(JSON.parse(progressCall![1]!.body as string)).toMatchObject({
        patternId: permissionPattern.id,
        exerciseId: mockExercise.id,
        userSentence: '行ってはいけません',
        result: 'wrong',
        confusedWithPatternId: prohibitionPattern.id,
      });
    });

    it('returns to input state when progress submission fails with a network error', async () => {
      const networkError = new Error('Network down');
      setupFetchMock({ progressError: networkError });
      const { result } = await renderLoadedHook();

      await act(async () => {
        await result.current.startPattern(permissionPattern);
      });
      act(() => {
        result.current.setUserAnswer('行ってもいいです');
      });

      await act(async () => {
        await result.current.handleSubmit();
      });

      expect(result.current.state).toBe('input');
      expect(result.current.feedback).toBeNull();
      expect(console.error).toHaveBeenCalledWith('Failed to submit:', networkError);
    });
  });

  describe('handleNext branches', () => {
    it('starts a new discrimination drill when reviewMode is discrimination', async () => {
      setupFetchMock();
      const { result } = await renderLoadedHook();

      await act(async () => {
        await result.current.startDiscriminationDrill();
      });
      vi.mocked(global.fetch).mockClear();

      await act(async () => {
        await result.current.handleNext();
      });

      const drillCalls = vi.mocked(global.fetch).mock.calls.filter(([url]) =>
        /\/api\/grammar\/patterns\/\d+\/discrimination/.test(String(url))
      );
      expect(drillCalls).toHaveLength(1);
      expect(result.current.state).toBe('discrimination_select');
    });

    it('reloads the current pattern exercise when the review queue is empty', async () => {
      mockUseParams.exerciseId = '101';
      setupFetchMock();
      const { result } = await renderLoadedHook();

      await waitFor(() => {
        expect(result.current.currentPattern?.id).toBe(1);
        expect(result.current.exercise?.id).toBe(101);
      });
      expect(result.current.reviewQueue).toHaveLength(0);
      vi.mocked(global.fetch).mockClear();

      await act(async () => {
        await result.current.handleNext();
      });

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/grammar/patterns/1/exercise'),
        expect.any(Object)
      );
      expect(result.current.state).toBe('input');
    });
  });
});
