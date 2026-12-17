import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useVerbMode } from '../../hooks/useVerbMode';
import type { Verb } from '../../components/VerbMode/types';
import { FORM_DESCRIPTIONS } from '../../components/VerbMode/types';

const mockNavigate = vi.fn();

vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

describe('useVerbMode edge cases', () => {
  const taberu: Verb = {
    id: 1,
    dictionary_form: '食べる',
    reading: 'たべる',
    meaning: 'to eat',
    group: 'II',
    jlpt_level: 'N5',
    conjugations: {
      te_form: '食べて',
      polite: '食べます',
      negative: '食べない',
    },
  };

  const nomu: Verb = {
    id: 2,
    dictionary_form: '飲む',
    reading: 'のむ',
    meaning: 'to drink',
    group: 'I',
    jlpt_level: 'N5',
    conjugations: {
      te_form: '飲んで',
      polite: '飲みます',
      negative: '飲まない',
    },
  };

  let savedSettings: string | null;
  let savedFurigana: string | null;
  let savedPassword: string | null;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    savedSettings = null;
    savedFurigana = null;
    savedPassword = null;

    vi.mocked(localStorage.getItem).mockImplementation((key: string) => {
      if (key === 'verb_practice_settings') return savedSettings;
      if (key === 'verb_show_furigana') return savedFurigana;
      if (key === 'speech_practice_password') return savedPassword;
      return null;
    });
    vi.mocked(localStorage.setItem).mockImplementation(() => {});

    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    (document.activeElement as HTMLElement | null)?.blur?.();
    document.body.innerHTML = '';
  });

  const jsonResponse = (body: unknown, ok = true) =>
    Promise.resolve({
      ok,
      status: ok ? 200 : 500,
      json: () => Promise.resolve(body),
    } as Response);

  const setupFetchMock = (
    options: {
      verbs?: Verb[];
      randomError?: Error;
      randomOk?: boolean;
      checkError?: Error;
      checkOk?: boolean;
      checkBody?: unknown;
    } = {}
  ) => {
    const {
      verbs = [taberu],
      randomError,
      randomOk = true,
      checkError,
      checkOk = true,
      checkBody = { progress: { streak: 1 } },
    } = options;
    let verbIndex = 0;

    return vi.mocked(global.fetch).mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/verbs/random')) {
        if (randomError) return Promise.reject(randomError);
        const verb = verbs[Math.min(verbIndex++, verbs.length - 1)];
        return jsonResponse({ verb }, randomOk);
      }
      if (url.includes('/api/verbs/check') && init?.method === 'POST') {
        if (checkError) return Promise.reject(checkError);
        return jsonResponse(checkBody, checkOk);
      }
      return jsonResponse({}, false);
    });
  };

  const renderLoadedHook = async () => {
    const rendered = renderHook(() => useVerbMode());
    await act(async () => {
      await rendered.result.current.loadNextExercise();
    });
    await waitFor(() => {
      expect(rendered.result.current.state).toBe('input');
    });
    return rendered;
  };

  const getCheckRequestBody = () => {
    const fetchMock = vi.mocked(global.fetch);
    const checkCall = fetchMock.mock.calls.find(
      ([url, init]) => String(url).includes('/api/verbs/check') && init?.method === 'POST'
    );
    expect(checkCall).toBeDefined();
    return {
      init: checkCall![1] as RequestInit,
      body: JSON.parse(String(checkCall![1]?.body)),
    };
  };

  describe('Settings loading resilience', () => {
    it('logs an error and keeps default settings when verb_practice_settings has corrupt JSON', () => {
      savedSettings = '{invalid-json';

      const { result } = renderHook(() => useVerbMode());

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to parse saved settings:',
        expect.any(SyntaxError)
      );
      expect(result.current.selectedPracticeType).toBe('construction');
      expect(result.current.answerMode).toBe('multiple-choice');
      expect(result.current.selectedGroups).toEqual(['I', 'II', 'III']);
      expect(result.current.showFurigana).toBe(true);
    });
  });

  describe('loadNextExercise failures', () => {
    it('leaves state in loading and logs an error when /api/verbs/random rejects', async () => {
      const networkError = new Error('Network offline');
      setupFetchMock({ randomError: networkError });

      const { result } = renderHook(() => useVerbMode());
      await act(async () => {
        await result.current.loadNextExercise();
      });

      expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to load random verb:', networkError);
      // Documents current behavior: stuck in 'loading' until a future fix handles null verbs
      expect(result.current.state).toBe('loading');
      expect(result.current.currentExercise).toBeNull();
      expect(result.current.userAnswer).toBe('');
      expect(result.current.feedback).toBeNull();
    });

    it('leaves state in loading without generating an exercise when /api/verbs/random returns !ok', async () => {
      setupFetchMock({ randomOk: false });

      const { result } = renderHook(() => useVerbMode());
      await act(async () => {
        await result.current.loadNextExercise();
      });

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(result.current.state).toBe('loading');
      expect(result.current.currentExercise).toBeNull();
      expect(result.current.feedback).toBeNull();
    });
  });

  describe('handleSubmit guards', () => {
    it('does not submit when currentExercise is null even if userAnswer is non-empty', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useVerbMode());
      expect(result.current.state).toBe('selection');
      expect(result.current.currentExercise).toBeNull();

      act(() => {
        result.current.setUserAnswer('食べて');
      });
      await act(async () => {
        await result.current.handleSubmit();
      });

      expect(global.fetch).not.toHaveBeenCalled();
      expect(result.current.state).toBe('selection');
      expect(result.current.score).toEqual({ correct: 0, total: 0 });
      expect(result.current.streak).toBe(0);
      expect(result.current.feedback).toBeNull();
    });

    it('does not submit empty or whitespace-only answers when an exercise is loaded', async () => {
      setupFetchMock();
      const { result } = await renderLoadedHook();

      vi.mocked(global.fetch).mockClear();

      await act(async () => {
        await result.current.handleSubmit();
      });

      act(() => {
        result.current.setUserAnswer('   ');
      });
      await act(async () => {
        await result.current.handleSubmit();
      });

      expect(global.fetch).not.toHaveBeenCalled();
      expect(result.current.state).toBe('input');
      expect(result.current.score).toEqual({ correct: 0, total: 0 });
      expect(result.current.feedback).toBeNull();
    });
  });

  describe('Streak, score, and feedback', () => {
    it('resets streak to 0 on an incorrect answer while still incrementing score.total', async () => {
      setupFetchMock({ verbs: [taberu, nomu], checkBody: { progress: { streak: 1 } } });
      const { result } = await renderLoadedHook();

      const firstAnswer = result.current.currentExercise!.correctAnswer;
      act(() => {
        result.current.setUserAnswer(firstAnswer);
      });
      await act(async () => {
        await result.current.handleSubmit();
      });

      expect(result.current.state).toBe('feedback');
      expect(result.current.streak).toBe(1);
      expect(result.current.score).toEqual({ correct: 1, total: 1 });
      expect(result.current.feedback?.correct).toBe(true);
      expect(result.current.feedback?.streak).toBe(1);

      await act(async () => {
        await result.current.loadNextExercise();
      });
      expect(result.current.currentExercise?.verb.id).toBe(nomu.id);
      expect(result.current.userAnswer).toBe('');
      expect(result.current.feedback).toBeNull();

      const wrongAnswer = 'まったく違う答え';
      act(() => {
        result.current.setUserAnswer(wrongAnswer);
      });
      await act(async () => {
        await result.current.handleSubmit();
      });

      expect(result.current.state).toBe('feedback');
      expect(result.current.streak).toBe(0);
      expect(result.current.score).toEqual({ correct: 1, total: 2 });
      expect(result.current.feedback?.correct).toBe(false);
      expect(result.current.feedback?.userAnswer).toBe(wrongAnswer);
      expect(result.current.feedback?.correctAnswer).toBe(result.current.currentExercise!.correctAnswer);
      expect(result.current.feedback?.explanation).toBe(
        FORM_DESCRIPTIONS[result.current.currentExercise!.targetForm]
      );
    });
  });

  describe('POST /api/verbs/check payload', () => {
    it('sends X-Password header and falls back to dictionary_form when exercise has no sourceForm', async () => {
      savedPassword = 'my-secret-password';
      const fetchMock = setupFetchMock();
      const { result } = await renderLoadedHook();

      const randomCall = fetchMock.mock.calls.find(([url]) =>
        String(url).includes('/api/verbs/random')
      );
      expect(String(randomCall?.[0])).toContain('groups=I,II,III');
      expect(randomCall?.[1]).toEqual({
        headers: { 'X-Password': 'my-secret-password' },
      });

      const exercise = result.current.currentExercise!;
      act(() => {
        result.current.setUserAnswer(exercise.correctAnswer);
      });
      await act(async () => {
        await result.current.handleSubmit();
      });

      const { init, body } = getCheckRequestBody();
      expect(init.headers).toEqual({
        'Content-Type': 'application/json',
        'X-Password': 'my-secret-password',
      });
      expect(body).toEqual({
        verbId: taberu.id,
        fromForm: 'dictionary_form',
        toForm: exercise.targetForm,
        userAnswer: exercise.correctAnswer,
        isCorrect: true,
      });
    });

    it('sends the exercise sourceForm in the POST payload for transformation practice', async () => {
      savedSettings = JSON.stringify({
        practiceType: 'transformation',
        answerMode: 'input',
        groups: ['II'],
      });
      vi.spyOn(Math, 'random').mockReturnValue(0.99);
      setupFetchMock();
      const { result } = await renderLoadedHook();

      const exercise = result.current.currentExercise!;
      expect(exercise.questionType).toBe('transformation');
      expect(exercise.sourceForm).toBe('polite');
      expect(exercise.targetForm).toBe('negative');

      act(() => {
        result.current.setUserAnswer('食べない');
      });
      await act(async () => {
        await result.current.handleSubmit();
      });

      const { body } = getCheckRequestBody();
      expect(body).toEqual({
        verbId: taberu.id,
        fromForm: 'polite',
        toForm: 'negative',
        userAnswer: '食べない',
        isCorrect: true,
      });
    });
  });

  describe('POST /api/verbs/check failures', () => {
    it('records local score, streak, and feedback via catch path when /api/verbs/check throws', async () => {
      const submitError = new Error('Connection lost');
      setupFetchMock({ checkError: submitError });
      const { result } = await renderLoadedHook();

      const exercise = result.current.currentExercise!;
      act(() => {
        result.current.setUserAnswer(exercise.correctAnswer);
      });
      await act(async () => {
        await result.current.handleSubmit();
      });

      expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to submit answer:', submitError);
      expect(result.current.state).toBe('feedback');
      expect(result.current.score).toEqual({ correct: 1, total: 1 });
      expect(result.current.streak).toBe(1);
      expect(result.current.feedback).toEqual({
        correct: true,
        userAnswer: exercise.correctAnswer,
        correctAnswer: exercise.correctAnswer,
        explanation: FORM_DESCRIPTIONS[exercise.targetForm],
      });
      expect(result.current.feedback?.streak).toBeUndefined();
    });

    it('leaves state in processing without recording score when /api/verbs/check returns !ok', async () => {
      setupFetchMock({ checkOk: false });
      const { result } = await renderLoadedHook();

      const exercise = result.current.currentExercise!;
      act(() => {
        result.current.setUserAnswer(exercise.correctAnswer);
      });
      await act(async () => {
        await result.current.handleSubmit();
      });

      // Documents current behavior: !ok response neither enters catch nor records local progress
      expect(result.current.state).toBe('processing');
      expect(result.current.score).toEqual({ correct: 0, total: 0 });
      expect(result.current.streak).toBe(0);
      expect(result.current.feedback).toBeNull();
    });
  });

  describe('Space keyboard shortcut', () => {
    it('ignores non-Space keys even when an answer is ready', async () => {
      setupFetchMock();
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.setUserAnswer(result.current.currentExercise!.correctAnswer);
      });

      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      const preventDefaultSpy = vi.spyOn(event, 'preventDefault');
      act(() => {
        window.dispatchEvent(event);
      });

      expect(preventDefaultSpy).not.toHaveBeenCalled();
      expect(result.current.state).toBe('input');
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('ignores Space when an INPUT or TEXTAREA is focused', async () => {
      setupFetchMock();
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.setUserAnswer(result.current.currentExercise!.correctAnswer);
      });

      const input = document.createElement('input');
      const textarea = document.createElement('textarea');
      document.body.append(input, textarea);

      input.focus();
      const inputEvent = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
      const inputPreventSpy = vi.spyOn(inputEvent, 'preventDefault');
      act(() => {
        window.dispatchEvent(inputEvent);
      });
      expect(inputPreventSpy).not.toHaveBeenCalled();
      expect(result.current.state).toBe('input');

      textarea.focus();
      const textareaEvent = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
      const textareaPreventSpy = vi.spyOn(textareaEvent, 'preventDefault');
      act(() => {
        window.dispatchEvent(textareaEvent);
      });
      expect(textareaPreventSpy).not.toHaveBeenCalled();
      expect(result.current.state).toBe('input');
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('calls preventDefault on Space but does not submit empty or whitespace-only answers', async () => {
      setupFetchMock();
      const { result } = await renderLoadedHook();

      const emptyEvent = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
      const emptyPreventSpy = vi.spyOn(emptyEvent, 'preventDefault');
      act(() => {
        window.dispatchEvent(emptyEvent);
      });
      expect(emptyPreventSpy).toHaveBeenCalled();
      expect(result.current.state).toBe('input');

      act(() => {
        result.current.setUserAnswer('   ');
      });
      const whitespaceEvent = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
      const whitespacePreventSpy = vi.spyOn(whitespaceEvent, 'preventDefault');
      act(() => {
        window.dispatchEvent(whitespaceEvent);
      });
      expect(whitespacePreventSpy).toHaveBeenCalled();
      expect(result.current.state).toBe('input');
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('submits on Space in input state and advances to the next exercise on Space in feedback state', async () => {
      setupFetchMock({ verbs: [taberu, nomu], checkBody: { progress: { streak: 1 } } });
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.setUserAnswer(result.current.currentExercise!.correctAnswer);
      });

      const submitEvent = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
      const submitPreventSpy = vi.spyOn(submitEvent, 'preventDefault');
      await act(async () => {
        window.dispatchEvent(submitEvent);
      });

      await waitFor(() => {
        expect(result.current.state).toBe('feedback');
      });
      expect(submitPreventSpy).toHaveBeenCalled();
      expect(result.current.streak).toBe(1);
      expect(result.current.score).toEqual({ correct: 1, total: 1 });

      const advanceEvent = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
      const advancePreventSpy = vi.spyOn(advanceEvent, 'preventDefault');
      await act(async () => {
        window.dispatchEvent(advanceEvent);
      });

      await waitFor(() => {
        expect(result.current.currentExercise?.verb.id).toBe(nomu.id);
      });
      expect(advancePreventSpy).toHaveBeenCalled();
      expect(result.current.state).toBe('input');
      expect(result.current.userAnswer).toBe('');
      expect(result.current.feedback).toBeNull();
      expect(global.fetch).toHaveBeenCalledTimes(3);
    });

    it('calls preventDefault but neither submits nor advances when Space is pressed in selection state', () => {
      setupFetchMock();
      const { result } = renderHook(() => useVerbMode());

      const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
      const preventDefaultSpy = vi.spyOn(event, 'preventDefault');
      act(() => {
        window.dispatchEvent(event);
      });

      expect(preventDefaultSpy).toHaveBeenCalled();
      expect(result.current.state).toBe('selection');
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });
});
