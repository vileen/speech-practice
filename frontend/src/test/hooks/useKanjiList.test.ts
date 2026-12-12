import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { ChangeEvent } from 'react';
import {
  useKanjiList,
  ALL_LESSONS_VALUE,
} from '../../components/KanjiList/useKanjiList';
import type { KanjiItem, Lesson } from '../../components/KanjiList/types';

vi.mock('../../config/api.js', () => ({
  API_URL: 'http://localhost:3001',
}));

const mockLessons: Lesson[] = [
  { id: '1', date: '2026-03-16', title: 'Lesson 1' },
  { id: '3', date: '2026-03-18', title: 'Lesson 3' },
  { id: '2', date: '2026-03-17', title: 'Lesson 2' },
];

const mockKanji: KanjiItem[] = [
  {
    id: 'kanji-1',
    character: '日',
    meanings: ['sun', 'day'],
    readings: [
      { type: 'on', reading: 'nichi' },
      { type: 'kun', reading: 'hi' },
    ],
    lesson_id: '1',
    examples: [{ word: '日本', reading: 'にほん', meaning: 'Japan' }],
  },
  {
    id: 'kanji-2',
    character: '月',
    meanings: ['moon', 'month'],
    readings: [
      { type: 'on', reading: 'getsu' },
      { type: 'kun', reading: 'tsuki' },
    ],
    lesson_id: '1',
    examples: [],
  },
  {
    id: 'kanji-3',
    character: '火',
    meanings: ['fire'],
    readings: [
      { type: 'on', reading: 'ka' },
      { type: 'kun', reading: 'hi' },
    ],
    lesson_id: '2',
    examples: [],
  },
];

const jsonResponse = (data: unknown, ok = true, status = 200): Response =>
  ({
    ok,
    status,
    json: vi.fn().mockResolvedValue(data),
  }) as unknown as Response;

const defaultHandler = (url: string): Promise<Response> =>
  Promise.resolve(
    url.includes('/api/lessons')
      ? jsonResponse({ lessons: mockLessons })
      : jsonResponse(mockKanji)
  );

const stubFetch = (
  handler: (url: string) => Promise<Response> | Response = defaultHandler
) => {
  const fetchMock = vi.fn((input: RequestInfo | URL) => handler(String(input)));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const changeEvent = <T extends HTMLInputElement | HTMLSelectElement>(value: string) =>
  ({ target: { value } }) as ChangeEvent<T>;

const renderLoadedHook = async () => {
  const rendered = renderHook(() => useKanjiList());
  await waitFor(() => {
    expect(rendered.result.current.isLoading).toBe(false);
  });
  return rendered;
};

describe('useKanjiList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('Initial State & Fetching', () => {
    it('should initialize with correct default state and fetch lessons and newest kanji on mount', async () => {
      const fetchMock = stubFetch();

      const { result } = renderHook(() => useKanjiList());

      expect(ALL_LESSONS_VALUE).toBe('');
      expect(result.current.isLoading).toBe(true);
      expect(result.current.lessons).toEqual([]);
      expect(result.current.error).toBeNull();
      expect(result.current.search).toBe('');
      expect(result.current.selectedLessonId).toBe(ALL_LESSONS_VALUE);
      expect(result.current.sortOrder).toBe('newest');
      expect(result.current.filteredKanji).toEqual([]);

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock).toHaveBeenCalledWith('http://localhost:3001/api/lessons');
      expect(fetchMock).toHaveBeenCalledWith('http://localhost:3001/api/kanji?sort=desc');

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
    });

    it('should sort lessons descending by date regardless of API order and store kanji response', async () => {
      stubFetch();
      const { result } = await renderLoadedHook();

      expect(result.current.lessons.map((lesson) => lesson.id)).toEqual(['3', '2', '1']);
      expect(result.current.filteredKanji).toEqual(mockKanji);
      expect(result.current.error).toBeNull();
    });

    it('should default lessons to empty array when API response has no lessons field', async () => {
      stubFetch((url) =>
        Promise.resolve(
          url.includes('/api/lessons') ? jsonResponse({}) : jsonResponse(mockKanji)
        )
      );

      const { result } = await renderLoadedHook();

      expect(result.current.lessons).toEqual([]);
      expect(result.current.filteredKanji).toEqual(mockKanji);
      expect(result.current.error).toBeNull();
    });
  });

  describe('Error Handling', () => {
    it('should log error and leave lessons empty without setting error when lessons fetch returns non-ok status', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      stubFetch((url) =>
        Promise.resolve(
          url.includes('/api/lessons')
            ? jsonResponse({}, false, 500)
            : jsonResponse(mockKanji)
        )
      );

      const { result } = await renderLoadedHook();

      expect(result.current.lessons).toEqual([]);
      expect(result.current.error).toBeNull();
      expect(result.current.filteredKanji).toEqual(mockKanji);
      expect(consoleSpy).toHaveBeenCalledWith(
        'Error fetching lessons:',
        expect.objectContaining({ message: 'Failed to fetch lessons: 500' })
      );
    });

    it('should log error and leave lessons empty without setting error when lessons fetch rejects', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const networkError = new Error('Lessons network error');
      stubFetch((url) =>
        url.includes('/api/lessons')
          ? Promise.reject(networkError)
          : Promise.resolve(jsonResponse(mockKanji))
      );

      const { result } = await renderLoadedHook();

      expect(result.current.lessons).toEqual([]);
      expect(result.current.error).toBeNull();
      expect(result.current.filteredKanji).toEqual(mockKanji);
      expect(consoleSpy).toHaveBeenCalledWith('Error fetching lessons:', networkError);
    });

    it('should set status error and stop loading when kanji fetch returns non-ok status', async () => {
      stubFetch((url) =>
        Promise.resolve(
          url.includes('/api/lessons')
            ? jsonResponse({ lessons: mockLessons })
            : jsonResponse({}, false, 503)
        )
      );

      const { result } = await renderLoadedHook();

      expect(result.current.error).toBe('Failed to fetch kanji: 503');
      expect(result.current.filteredKanji).toEqual([]);
    });

    it('should set network error message when kanji fetch rejects with an Error', async () => {
      const networkError = new Error('Kanji network error');
      stubFetch((url) =>
        url.includes('/api/lessons')
          ? Promise.resolve(jsonResponse({ lessons: mockLessons }))
          : Promise.reject(networkError)
      );

      const { result } = await renderLoadedHook();

      expect(result.current.error).toBe('Kanji network error');
      expect(result.current.filteredKanji).toEqual([]);
    });

    it('should fall back to generic error message when kanji fetch rejects with a non-Error value', async () => {
      stubFetch((url) =>
        url.includes('/api/lessons')
          ? Promise.resolve(jsonResponse({ lessons: mockLessons }))
          : Promise.reject('unexpected failure')
      );

      const { result } = await renderLoadedHook();

      expect(result.current.error).toBe('Failed to fetch kanji');
      expect(result.current.filteredKanji).toEqual([]);
    });

    it('should clear previous error on subsequent successful refetch', async () => {
      let shouldFail = true;
      stubFetch((url) => {
        if (url.includes('/api/lessons')) {
          return Promise.resolve(jsonResponse({ lessons: mockLessons }));
        }
        return Promise.resolve(
          shouldFail ? jsonResponse({}, false, 500) : jsonResponse(mockKanji)
        );
      });

      const { result } = await renderLoadedHook();
      expect(result.current.error).toBe('Failed to fetch kanji: 500');

      shouldFail = false;
      act(() => {
        result.current.handleSortChange(changeEvent<HTMLSelectElement>('oldest'));
      });

      expect(result.current.isLoading).toBe(true);
      expect(result.current.error).toBeNull();

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.error).toBeNull();
      expect(result.current.filteredKanji).toEqual(mockKanji);
    });
  });

  describe('Lesson & Sort Filtering', () => {
    it('should refetch kanji with lessonId and sort=desc when handleLessonChange is called', async () => {
      const fetchMock = stubFetch((url) => {
        if (url.includes('/api/lessons')) {
          return Promise.resolve(jsonResponse({ lessons: mockLessons }));
        }
        const kanji = url.includes('lessonId=2')
          ? mockKanji.filter((item) => item.lesson_id === '2')
          : mockKanji;
        return Promise.resolve(jsonResponse(kanji));
      });

      const { result } = await renderLoadedHook();

      act(() => {
        result.current.handleLessonChange(changeEvent<HTMLSelectElement>('2'));
      });

      expect(result.current.selectedLessonId).toBe('2');
      expect(result.current.isLoading).toBe(true);

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(fetchMock).toHaveBeenLastCalledWith(
        'http://localhost:3001/api/kanji?lessonId=2&sort=desc'
      );
      expect(result.current.filteredKanji).toEqual([mockKanji[2]]);
    });

    it('should omit lessonId when ALL_LESSONS_VALUE is selected after filtering by a lesson', async () => {
      const fetchMock = stubFetch();
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.handleLessonChange(changeEvent<HTMLSelectElement>('1'));
      });
      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
      expect(fetchMock).toHaveBeenLastCalledWith(
        'http://localhost:3001/api/kanji?lessonId=1&sort=desc'
      );

      act(() => {
        result.current.handleLessonChange(changeEvent<HTMLSelectElement>(ALL_LESSONS_VALUE));
      });
      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.selectedLessonId).toBe(ALL_LESSONS_VALUE);
      expect(fetchMock).toHaveBeenLastCalledWith('http://localhost:3001/api/kanji?sort=desc');
    });

    it('should refetch kanji with sort=asc for oldest and sort=desc for newest', async () => {
      const fetchMock = stubFetch();
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.handleSortChange(changeEvent<HTMLSelectElement>('oldest'));
      });

      expect(result.current.sortOrder).toBe('oldest');
      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
      expect(fetchMock).toHaveBeenLastCalledWith('http://localhost:3001/api/kanji?sort=asc');

      act(() => {
        result.current.handleSortChange(changeEvent<HTMLSelectElement>('newest'));
      });

      expect(result.current.sortOrder).toBe('newest');
      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
      expect(fetchMock).toHaveBeenLastCalledWith('http://localhost:3001/api/kanji?sort=desc');
    });
  });

  describe('Stale Response Cancellation', () => {
    it('should ignore stale kanji response when lesson changes before earlier request resolves', async () => {
      let resolveFirstKanji!: (response: Response) => void;
      const firstKanjiPromise = new Promise<Response>((resolve) => {
        resolveFirstKanji = resolve;
      });

      stubFetch((url) => {
        if (url.includes('/api/lessons')) {
          return Promise.resolve(jsonResponse({ lessons: mockLessons }));
        }
        if (url.includes('lessonId=2')) {
          return Promise.resolve(jsonResponse([mockKanji[2]]));
        }
        return firstKanjiPromise;
      });

      const { result } = renderHook(() => useKanjiList());

      act(() => {
        result.current.handleLessonChange(changeEvent<HTMLSelectElement>('2'));
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
      expect(result.current.filteredKanji).toEqual([mockKanji[2]]);

      await act(async () => {
        resolveFirstKanji(jsonResponse(mockKanji));
        await firstKanjiPromise;
      });

      expect(result.current.filteredKanji).toEqual([mockKanji[2]]);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBeNull();
    });

    it('should ignore stale kanji rejection and keep loading state of newer request', async () => {
      let rejectFirstKanji!: (reason: unknown) => void;
      const firstKanjiPromise = new Promise<Response>((_resolve, reject) => {
        rejectFirstKanji = reject;
      });
      let resolveSecondKanji!: (response: Response) => void;
      const secondKanjiPromise = new Promise<Response>((resolve) => {
        resolveSecondKanji = resolve;
      });

      stubFetch((url) => {
        if (url.includes('/api/lessons')) {
          return Promise.resolve(jsonResponse({ lessons: mockLessons }));
        }
        if (url.includes('sort=asc')) {
          return secondKanjiPromise;
        }
        return firstKanjiPromise;
      });

      const { result } = renderHook(() => useKanjiList());

      act(() => {
        result.current.handleSortChange(changeEvent<HTMLSelectElement>('oldest'));
      });

      await act(async () => {
        rejectFirstKanji(new Error('Stale request failed'));
        await firstKanjiPromise.catch(() => {});
      });

      expect(result.current.error).toBeNull();
      expect(result.current.isLoading).toBe(true);

      await act(async () => {
        resolveSecondKanji(jsonResponse([mockKanji[1]]));
        await secondKanjiPromise;
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
      expect(result.current.filteredKanji).toEqual([mockKanji[1]]);
      expect(result.current.error).toBeNull();
    });

    it('should ignore pending lessons and kanji responses after unmount', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      let resolveLessons!: (response: Response) => void;
      const lessonsPromise = new Promise<Response>((resolve) => {
        resolveLessons = resolve;
      });
      let resolveKanji!: (response: Response) => void;
      const kanjiPromise = new Promise<Response>((resolve) => {
        resolveKanji = resolve;
      });

      stubFetch((url) => (url.includes('/api/lessons') ? lessonsPromise : kanjiPromise));

      const { unmount } = renderHook(() => useKanjiList());
      unmount();

      await act(async () => {
        resolveLessons(jsonResponse({ lessons: mockLessons }));
        resolveKanji(jsonResponse(mockKanji));
        await Promise.all([lessonsPromise, kanjiPromise]);
      });

      expect(consoleSpy).not.toHaveBeenCalled();
    });
  });

  describe('Client-side Search', () => {
    it('should filter filteredKanji case-insensitively by character, meaning substring, or reading substring', async () => {
      stubFetch();
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.handleSearchChange(changeEvent<HTMLInputElement>('日'));
      });
      expect(result.current.search).toBe('日');
      expect(result.current.filteredKanji).toEqual([mockKanji[0]]);

      act(() => {
        result.current.handleSearchChange(changeEvent<HTMLInputElement>('FIRE'));
      });
      expect(result.current.filteredKanji).toEqual([mockKanji[2]]);

      act(() => {
        result.current.handleSearchChange(changeEvent<HTMLInputElement>('GetSu'));
      });
      expect(result.current.filteredKanji).toEqual([mockKanji[1]]);

      act(() => {
        result.current.handleSearchChange(changeEvent<HTMLInputElement>('nichi'));
      });
      expect(result.current.filteredKanji).toEqual([mockKanji[0]]);
    });

    it('should trim whitespace around search query', async () => {
      stubFetch();
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.handleSearchChange(changeEvent<HTMLInputElement>('  moon  '));
      });

      expect(result.current.filteredKanji).toEqual([mockKanji[1]]);
    });

    it('should return all kanji for empty or whitespace-only query', async () => {
      stubFetch();
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.handleSearchChange(changeEvent<HTMLInputElement>('fire'));
      });
      expect(result.current.filteredKanji).toEqual([mockKanji[2]]);

      act(() => {
        result.current.handleSearchChange(changeEvent<HTMLInputElement>(''));
      });
      expect(result.current.filteredKanji).toEqual(mockKanji);

      act(() => {
        result.current.handleSearchChange(changeEvent<HTMLInputElement>('   '));
      });
      expect(result.current.filteredKanji).toEqual(mockKanji);
    });

    it('should return empty array when no kanji match the search query', async () => {
      stubFetch();
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.handleSearchChange(changeEvent<HTMLInputElement>('water'));
      });

      expect(result.current.filteredKanji).toEqual([]);
    });
  });
});
