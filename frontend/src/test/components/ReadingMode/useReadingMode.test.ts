import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useReadingMode } from '../../../components/ReadingMode/useReadingMode';
import type { Passage, Question, ReadingResult } from '../../../components/ReadingMode/types';

// Mock API config to use a stable test URL
vi.mock('../../../config/api', () => ({
  API_URL: 'https://test-api.example.com',
}));

const API = 'https://test-api.example.com';
const FURIGANA_KEY = 'reading_show_furigana';

// setup.ts replaces localStorage with plain vi.fn()s — expose them typed
const mockLocalStorage = localStorage as unknown as {
  getItem: ReturnType<typeof vi.fn>;
  setItem: ReturnType<typeof vi.fn>;
};

const mockPassages: Passage[] = [
  {
    id: 1,
    title: 'At the Convenience Store',
    content: 'コンビニで買い物をします。',
    level: 'N5',
    topic: 'Daily Life',
    character_count: 120,
    created_at: '2026-11-01T00:00:00Z',
  },
  {
    id: 2,
    title: 'A Trip to Kyoto',
    content: '京都に旅行に行きました。',
    level: 'N4',
    topic: 'Travel',
    character_count: 200,
    created_at: '2026-11-02T00:00:00Z',
  },
];

const mockQuestions: Question[] = [
  {
    id: 101,
    question: 'What did the speaker buy?',
    options: ['本', '水', 'パン', 'お茶'],
    correct_answer: 1,
    explanation: 'The passage mentions buying water.',
    question_type: 'detail',
  },
  {
    id: 102,
    question: 'Where does the passage take place?',
    options: ['学校', '家', 'コンビニ', '駅'],
    correct_answer: 2,
    explanation: 'The passage starts at the convenience store.',
    question_type: 'main_idea',
  },
];

const mockQuestionsPassage2: Question[] = [
  {
    id: 201,
    question: 'Where did the speaker go?',
    options: ['東京', '大阪', '京都', '奈良'],
    correct_answer: 2,
    explanation: 'The passage is about a trip to Kyoto.',
    question_type: 'detail',
  },
];

const mockResult: ReadingResult = {
  score: 100,
  correctCount: 2,
  totalQuestions: 2,
  results: [
    {
      questionId: 101,
      selectedOption: 1,
      isCorrect: true,
      correctAnswer: 1,
      explanation: 'The passage mentions buying water.',
      questionType: 'detail',
    },
    {
      questionId: 102,
      selectedOption: 2,
      isCorrect: true,
      correctAnswer: 2,
      explanation: 'The passage starts at the convenience store.',
      questionType: 'main_idea',
    },
  ],
  readingTimeSeconds: 45,
  charsPerMinute: 160,
};

/**
 * Wires global.fetch to canned responses based on the request URL.
 * Mirrors the convention from the listening-flow integration test.
 */
const setupFetchMock = () => {
  global.fetch = vi.fn(async (url: string, _options?: RequestInit) => {
    if (url === `${API}/api/reading/passages`) {
      return { ok: true, json: async () => ({ passages: mockPassages }) };
    }
    if (url === `${API}/api/reading/passages?level=N5`) {
      return { ok: true, json: async () => ({ passages: mockPassages.filter(p => p.level === 'N5') }) };
    }
    if (url === `${API}/api/reading/passages/1`) {
      return { ok: true, json: async () => ({ passage: mockPassages[0], questions: mockQuestions }) };
    }
    if (url === `${API}/api/reading/passages/2`) {
      return { ok: true, json: async () => ({ passage: mockPassages[1], questions: mockQuestionsPassage2 }) };
    }
    if (url === `${API}/api/reading/submit`) {
      return { ok: true, json: async () => mockResult };
    }

    // eslint-disable-next-line no-console
    console.error('Unexpected fetch URL in test:', url);
    return { ok: false, status: 404, json: async () => ({}) };
  }) as unknown as typeof global.fetch;
};

/** Starts reading passage 1 and waits until the hook is in the reading view. */
const startPassageOne = async (result: { current: ReturnType<typeof useReadingMode> }) => {
  await act(async () => {
    await result.current.startReading(mockPassages[0]);
  });
  await waitFor(() => {
    expect(result.current.viewState).toBe('reading');
  });
};

describe('useReadingMode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Real localStorage returns null for missing keys; emulate that, and
    // provide a password so API calls carry the X-Password header.
    mockLocalStorage.getItem.mockImplementation((key: string) =>
      key === 'speech_practice_password' ? 'test-password' : null
    );
    window.confirm = vi.fn().mockReturnValue(true);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('initial state', () => {
    it('should start in the list view with empty state', () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());

      expect(result.current.viewState).toBe('list');
      expect(result.current.passages).toEqual([]);
      expect(result.current.currentPassage).toBeNull();
      expect(result.current.questions).toEqual([]);
      expect(result.current.selectedLevel).toBe('');
      expect(result.current.showFurigana).toBe(true);
      expect(result.current.answers).toEqual({});
      expect(result.current.result).toBeNull();
    });

    it('should load the saved furigana preference from localStorage', () => {
      setupFetchMock();
      mockLocalStorage.getItem.mockImplementation((key: string) => {
        if (key === 'speech_practice_password') return 'test-password';
        if (key === FURIGANA_KEY) return 'false';
        return null;
      });

      const { result } = renderHook(() => useReadingMode());

      expect(result.current.showFurigana).toBe(false);
    });

    it('should persist the furigana preference when toggled', () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());

      act(() => result.current.setShowFurigana(false));

      expect(result.current.showFurigana).toBe(false);
      expect(mockLocalStorage.setItem).toHaveBeenCalledWith(FURIGANA_KEY, 'false');
    });
  });

  describe('passage loading', () => {
    it('should fetch passages on mount with the password header', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());

      await waitFor(() => {
        expect(result.current.passages).toHaveLength(2);
      });

      expect(global.fetch).toHaveBeenCalledWith(`${API}/api/reading/passages`, {
        headers: { 'X-Password': 'test-password' },
      });
      expect(result.current.passages.map(p => p.title)).toEqual([
        'At the Convenience Store',
        'A Trip to Kyoto',
      ]);
      expect(result.current.loading).toBe(false);
    });

    it('should refetch passages with the level filter when selectedLevel changes', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());
      await waitFor(() => expect(result.current.passages).toHaveLength(2));

      act(() => result.current.setSelectedLevel('N5'));

      await waitFor(() => {
        expect(global.fetch).toHaveBeenCalledWith(`${API}/api/reading/passages?level=N5`, {
          headers: { 'X-Password': 'test-password' },
        });
      });
      await waitFor(() => {
        expect(result.current.passages).toHaveLength(1);
      });
      expect(result.current.passages[0].level).toBe('N5');
    });

    it('should keep passages empty and stop loading when the fetch fails', async () => {
      global.fetch = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })) as unknown as typeof global.fetch;

      const { result } = renderHook(() => useReadingMode());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });
      expect(result.current.passages).toEqual([]);
    });
  });

  describe('startReading', () => {
    it('should load the passage detail and transition to the reading view', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());
      await waitFor(() => expect(result.current.passages).toHaveLength(2));

      await startPassageOne(result);

      expect(global.fetch).toHaveBeenCalledWith(`${API}/api/reading/passages/1`, {
        headers: { 'X-Password': 'test-password' },
      });
      expect(result.current.currentPassage).toEqual(mockPassages[0]);
      expect(result.current.questions).toEqual(mockQuestions);
      expect(result.current.answers).toEqual({});
      expect(result.current.result).toBeNull();
      expect(result.current.loading).toBe(false);
    });
  });

  describe('handleAnswerSelect', () => {
    it('should record the selected option for a question', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());
      await startPassageOne(result);

      act(() => result.current.handleAnswerSelect(101, 1));
      act(() => result.current.handleAnswerSelect(102, 0));

      expect(result.current.answers).toEqual({ 101: 1, 102: 0 });
    });

    it('should overwrite a previous selection for the same question', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());
      await startPassageOne(result);

      act(() => result.current.handleAnswerSelect(101, 1));
      act(() => result.current.handleAnswerSelect(101, 3));

      expect(result.current.answers).toEqual({ 101: 3 });
    });

    it('should ignore selections after the answers were submitted', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());
      await startPassageOne(result);

      act(() => result.current.handleAnswerSelect(101, 1));
      act(() => result.current.handleAnswerSelect(102, 2));
      await act(async () => {
        await result.current.submitAnswers();
      });
      expect(result.current.viewState).toBe('results');

      act(() => result.current.handleAnswerSelect(101, 0));

      expect(result.current.answers).toEqual({ 101: 1, 102: 2 });
    });
  });

  describe('submitAnswers', () => {
    it('should submit answers and transition to the results view', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());
      await startPassageOne(result);

      act(() => result.current.handleAnswerSelect(101, 1));
      act(() => result.current.handleAnswerSelect(102, 2));

      await act(async () => {
        await result.current.submitAnswers();
      });

      const submitCall = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.find(
        ([url]) => url === `${API}/api/reading/submit`
      );
      expect(submitCall).toBeDefined();
      const [, options] = submitCall as [string, RequestInit];
      expect(options.method).toBe('POST');
      expect(options.headers).toEqual({
        'Content-Type': 'application/json',
        'X-Password': 'test-password',
      });
      const body = JSON.parse(options.body as string);
      expect(body.passageId).toBe(1);
      expect(body.answers).toEqual([
        { questionId: 101, selectedOption: 1 },
        { questionId: 102, selectedOption: 2 },
      ]);
      expect(typeof body.startTime).toBe('string');
      expect(typeof body.endTime).toBe('string');

      expect(result.current.result).toEqual(mockResult);
      expect(result.current.viewState).toBe('results');
    });

    it('should ask for confirmation when questions are unanswered and abort on cancel', async () => {
      setupFetchMock();
      (window.confirm as ReturnType<typeof vi.fn>).mockReturnValue(false);

      const { result } = renderHook(() => useReadingMode());
      await startPassageOne(result);

      // Answer only one of the two questions
      act(() => result.current.handleAnswerSelect(101, 1));

      await act(async () => {
        await result.current.submitAnswers();
      });

      expect(window.confirm).toHaveBeenCalledWith(
        'You have 1 unanswered question(s). Submit anyway?'
      );
      const submitCalls = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(
        ([url]) => url === `${API}/api/reading/submit`
      );
      expect(submitCalls).toHaveLength(0);
      expect(result.current.result).toBeNull();
      expect(result.current.viewState).toBe('reading');
    });

    it('should submit anyway when the user confirms despite unanswered questions', async () => {
      setupFetchMock();
      (window.confirm as ReturnType<typeof vi.fn>).mockReturnValue(true);

      const { result } = renderHook(() => useReadingMode());
      await startPassageOne(result);

      // Answer nothing at all
      await act(async () => {
        await result.current.submitAnswers();
      });

      expect(window.confirm).toHaveBeenCalledWith(
        'You have 2 unanswered question(s). Submit anyway?'
      );
      expect(global.fetch).toHaveBeenCalledWith(
        `${API}/api/reading/submit`,
        expect.objectContaining({ method: 'POST' })
      );
      expect(result.current.result).toEqual(mockResult);
      expect(result.current.viewState).toBe('results');
    });

    it('should do nothing when no passage is active', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());
      await waitFor(() => expect(result.current.passages).toHaveLength(2));

      await act(async () => {
        await result.current.submitAnswers();
      });

      const submitCalls = (global.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(
        ([url]) => url === `${API}/api/reading/submit`
      );
      expect(submitCalls).toHaveLength(0);
      expect(result.current.result).toBeNull();
      expect(result.current.viewState).toBe('list');
    });
  });

  describe('view navigation', () => {
    it('should move from reading to the questions view', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());
      await startPassageOne(result);

      act(() => result.current.goToQuestions());

      expect(result.current.viewState).toBe('questions');
    });

    it('should go back from reading to the list view', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());
      await startPassageOne(result);

      act(() => result.current.goBack());

      expect(result.current.viewState).toBe('list');
    });

    it('should go back from questions to the reading view', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());
      await startPassageOne(result);
      act(() => result.current.goToQuestions());

      act(() => result.current.goBack());

      expect(result.current.viewState).toBe('reading');
    });

    it('should go back from results to the list view', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());
      await startPassageOne(result);
      act(() => result.current.handleAnswerSelect(101, 1));
      act(() => result.current.handleAnswerSelect(102, 2));
      await act(async () => {
        await result.current.submitAnswers();
      });
      expect(result.current.viewState).toBe('results');

      act(() => result.current.goBack());

      expect(result.current.viewState).toBe('list');
    });
  });

  describe('goToNextPassage', () => {
    it('should advance to the next passage in the list', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());
      await waitFor(() => expect(result.current.passages).toHaveLength(2));
      await startPassageOne(result);

      await act(async () => {
        result.current.goToNextPassage();
      });

      await waitFor(() => {
        expect(result.current.currentPassage).toEqual(mockPassages[1]);
      });
      expect(global.fetch).toHaveBeenCalledWith(`${API}/api/reading/passages/2`, {
        headers: { 'X-Password': 'test-password' },
      });
      expect(result.current.questions).toEqual(mockQuestionsPassage2);
      expect(result.current.viewState).toBe('reading');
    });

    it('should return to the list view when the current passage is the last one', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());
      await waitFor(() => expect(result.current.passages).toHaveLength(2));

      // Start the last passage directly
      await act(async () => {
        await result.current.startReading(mockPassages[1]);
      });
      await waitFor(() => expect(result.current.viewState).toBe('reading'));

      act(() => result.current.goToNextPassage());

      expect(result.current.viewState).toBe('list');
      expect(result.current.currentPassage).toBeNull();
    });

    it('should do nothing when no passage is active', async () => {
      setupFetchMock();

      const { result } = renderHook(() => useReadingMode());
      await waitFor(() => expect(result.current.passages).toHaveLength(2));

      act(() => result.current.goToNextPassage());

      expect(result.current.viewState).toBe('list');
      expect(result.current.currentPassage).toBeNull();
    });
  });
});
