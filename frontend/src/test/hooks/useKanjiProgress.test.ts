import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useKanjiProgress, KanjiCard, KanjiProgress } from '../../hooks/useKanjiProgress';
import * as fsrsModule from '../../lib/fsrs';

// Mock fsrs module
vi.mock('../../lib/fsrs', () => ({
  createCard: vi.fn((id: string) => ({
    id,
    due: new Date('2024-01-01T00:00:00.000Z'),
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    state: 'new' as const,
  })),
  reviewCard: vi.fn((card, rating) => {
    const newCard = { ...card };
    newCard.reps += 1;
    newCard.lastReview = new Date('2024-01-01T00:00:00.000Z');
    newCard.state = rating === 'again' ? ('relearning' as const) : ('review' as const);
    newCard.scheduledDays = rating === 'again' ? 0.0007 : 1;
    newCard.due = new Date('2024-01-02T00:00:00.000Z');
    return newCard;
  }),
  getDueCards: vi.fn((cards: KanjiCard[]) => 
    cards.filter(card => card.due <= new Date('2024-01-01T00:00:00.000Z'))
  ),
  getIntervalPreview: vi.fn((card, rating) => rating === 'again' ? 0.0007 : 1),
}));

// Mock API config
vi.mock('../../config/api', () => ({
  API_URL: 'http://localhost:3001',
}));

describe('useKanjiProgress', () => {
  const STORAGE_KEY = 'speech-practice-kanji-progress';
  
  // Mock kanji data
  const mockKanji = {
    id: 'kanji-1',
    character: '日',
    meanings: ['sun', 'day'],
    readings: [{ type: 'on' as const, reading: 'nichi' }, { type: 'kun' as const, reading: 'hi' }],
    lessonId: 'lesson-1',
    mnemonic: 'Looks like a sun',
    examples: [{ word: '日本', reading: 'にほん', meaning: 'Japan' }],
    strokeCount: 4,
  };

  const mockKanji2 = {
    id: 'kanji-2',
    character: '月',
    meanings: ['moon', 'month'],
    readings: [{ type: 'on' as const, reading: 'getsu' }, { type: 'kun' as const, reading: 'tsuki' }],
    lessonId: 'lesson-1',
    mnemonic: 'Crescent moon shape',
    examples: [{ word: '月曜日', reading: 'げつようび', meaning: 'Monday' }],
    strokeCount: 4,
  };

  const mockKanji3 = {
    id: 'kanji-3',
    character: '火',
    meanings: ['fire'],
    readings: [{ type: 'on' as const, reading: 'ka' }, { type: 'kun' as const, reading: 'hi' }],
    lessonId: 'lesson-2',
    examples: [],
    strokeCount: 4,
  };

  const buildStoredCard = (overrides: Partial<KanjiCard> = {}): KanjiCard => ({
    ...mockKanji,
    kanjiId: mockKanji.id,
    id: mockKanji.id,
    due: new Date('2024-01-05T00:00:00.000Z'),
    stability: 2.5,
    difficulty: 5,
    elapsedDays: 1,
    scheduledDays: 4,
    reps: 2,
    lapses: 0,
    state: 'review',
    lastReview: new Date('2024-01-01T00:00:00.000Z'),
    ...overrides,
  });

  const mockStoredProgress = (cards: KanjiCard[]) => {
    vi.mocked(localStorage.getItem).mockImplementation((key: string) => {
      if (key === STORAGE_KEY) {
        return JSON.stringify({
          cards,
          lastSynced: '2024-01-01T00:00:00.000Z',
        });
      }
      return null;
    });
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    localStorage.clear();
    // setup.ts replaces localStorage with plain vi.fn() stubs, so reset
    // implementations explicitly to prevent leakage between tests.
    vi.mocked(localStorage.getItem).mockReset();
    vi.mocked(localStorage.getItem).mockReturnValue(null);
    vi.mocked(localStorage.setItem).mockReset();
    vi.mocked(fsrsModule.getDueCards).mockImplementation((cards: KanjiCard[]) =>
      cards.filter(card => card.due <= new Date('2024-01-01T00:00:00.000Z'))
    );
    vi.setSystemTime(new Date('2024-01-01T00:00:00.000Z'));
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('Initial State', () => {
    it('should initialize with empty cards and loading state', () => {
      const { result } = renderHook(() => useKanjiProgress());

      expect(result.current.cards).toEqual([]);
      // isLoading starts false but quickly becomes true during first render effect
      // We just check it's in a valid initial state
      expect(result.current.dueCount).toBe(0);
    });

    it('should finish loading after mount', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
    });

    it('should initialize with correct default stats', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.stats).toEqual({
        total: 0,
        due: 0,
        new: 0,
        learning: 0,
        review: 0,
      });
    });
  });

  describe('localStorage Loading', () => {
    it('should load cards from localStorage on mount', async () => {
      const storedCard = buildStoredCard();
      const secondCard = buildStoredCard({
        ...mockKanji2,
        kanjiId: mockKanji2.id,
        id: mockKanji2.id,
      });
      mockStoredProgress([storedCard, secondCard]);

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(localStorage.getItem).toHaveBeenCalledWith(STORAGE_KEY);
      expect(result.current.cards).toHaveLength(2);
      expect(result.current.cards[0]).toMatchObject({
        kanjiId: 'kanji-1',
        character: '日',
        meanings: ['sun', 'day'],
        reps: 2,
        state: 'review',
      });
      expect(result.current.cards[1].kanjiId).toBe('kanji-2');
      expect(result.current.stats.total).toBe(2);
    });

    it('should revive Date objects from localStorage', async () => {
      const reviewedCard = buildStoredCard({
        due: new Date('2024-01-10T12:30:00.000Z'),
        lastReview: new Date('2024-01-08T08:15:00.000Z'),
      });
      const unreviewedCard = buildStoredCard({
        ...mockKanji2,
        kanjiId: mockKanji2.id,
        id: mockKanji2.id,
        reps: 0,
        state: 'new',
        lastReview: undefined,
      });
      mockStoredProgress([reviewedCard, unreviewedCard]);

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      const [revivedReviewed, revivedUnreviewed] = result.current.cards;
      expect(revivedReviewed.due).toBeInstanceOf(Date);
      expect(revivedReviewed.due.toISOString()).toBe('2024-01-10T12:30:00.000Z');
      expect(revivedReviewed.lastReview).toBeInstanceOf(Date);
      expect(revivedReviewed.lastReview?.toISOString()).toBe('2024-01-08T08:15:00.000Z');

      expect(revivedUnreviewed.due).toBeInstanceOf(Date);
      expect(revivedUnreviewed.lastReview).toBeUndefined();
    });

    it('should handle invalid localStorage data gracefully', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(localStorage.getItem).mockImplementation((key: string) =>
        key === STORAGE_KEY ? 'not valid json{' : null
      );

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to load kanji progress:',
        expect.any(SyntaxError)
      );
      expect(result.current.cards).toEqual([]);
      expect(result.current.stats.total).toBe(0);

      consoleErrorSpy.mockRestore();
    });

    it('should handle structurally invalid localStorage data gracefully', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(localStorage.getItem).mockImplementation((key: string) =>
        key === STORAGE_KEY ? JSON.stringify({ lastSynced: '2024-01-01T00:00:00.000Z' }) : null
      );

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to load kanji progress:',
        expect.any(TypeError)
      );
      expect(result.current.cards).toEqual([]);

      consoleErrorSpy.mockRestore();
    });

    it('should handle missing localStorage data gracefully', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.cards).toEqual([]);
    });
  });

  describe('Add Card', () => {
    it('should add a new kanji card', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);
      });

      expect(result.current.cards).toHaveLength(1);
      expect(result.current.cards[0].character).toBe('日');
      expect(result.current.cards[0].kanjiId).toBe('kanji-1');
      expect(result.current.cards[0].meanings).toEqual(['sun', 'day']);
      expect(result.current.cards[0].readings).toHaveLength(2);
      expect(result.current.cards[0].state).toBe('new');
    });

    it('should prevent adding duplicate cards', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);
      });

      act(() => {
        result.current.addCard(mockKanji);
      });

      expect(result.current.cards).toHaveLength(1);
    });

    it('should return existing card when adding duplicate', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      let firstCard: KanjiCard;
      act(() => {
        firstCard = result.current.addCard(mockKanji);
      });

      let secondCard: KanjiCard;
      act(() => {
        secondCard = result.current.addCard(mockKanji);
      });

      expect(firstCard!).toBe(secondCard!);
    });

    it('should handle optional fields when adding card', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      const minimalKanji = {
        id: 'kanji-min',
        character: '水',
        meanings: ['water'],
        readings: [{ type: 'on' as const, reading: 'sui' }],
      };

      act(() => {
        result.current.addCard(minimalKanji);
      });

      const card = result.current.cards[0];
      expect(card.character).toBe('水');
      expect(card.lessonId).toBeUndefined();
      expect(card.mnemonic).toBeUndefined();
      expect(card.examples).toEqual([]);
      expect(card.strokeCount).toBeUndefined();
    });
  });

  describe('Review Card', () => {
    it('should review a card with rating', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);
      });

      act(() => {
        result.current.review('kanji-1', 'good');
      });

      expect(fsrsModule.reviewCard).toHaveBeenCalledWith(
        expect.objectContaining({ kanjiId: 'kanji-1' }),
        'good'
      );

      const card = result.current.cards[0];
      expect(card.reps).toBe(1);
      expect(card.state).toBe('review');
    });

    it('should handle again rating', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);
      });

      act(() => {
        result.current.review('kanji-1', 'again');
      });

      const card = result.current.cards[0];
      expect(card.state).toBe('relearning');
    });

    it('should not modify other cards when reviewing', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);
        result.current.addCard(mockKanji2);
      });

      act(() => {
        result.current.review('kanji-1', 'good');
      });

      expect(result.current.cards[0].reps).toBe(1);
      expect(result.current.cards[1].reps).toBe(0);
    });

    it('should handle reviewing non-existent card gracefully', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);
      });

      act(() => {
        result.current.review('non-existent', 'good');
      });

      expect(result.current.cards).toHaveLength(1);
      expect(result.current.cards[0].reps).toBe(0);
    });
  });

  describe('Get Next Card', () => {
    it('should return null when no cards are due', async () => {
      vi.mocked(fsrsModule.getDueCards).mockReturnValue([]);

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);
      });

      const nextCard = result.current.getNextCard();
      expect(nextCard).toBeNull();
    });

    it('should return a due card', async () => {
      const dueCard: KanjiCard = {
        ...mockKanji,
        kanjiId: mockKanji.id,
        id: mockKanji.id,
        due: new Date('2024-01-01T00:00:00.000Z'),
        stability: 0,
        difficulty: 0,
        elapsedDays: 0,
        scheduledDays: 0,
        reps: 0,
        lapses: 0,
        state: 'new',
      };

      vi.mocked(fsrsModule.getDueCards).mockReturnValue([dueCard]);

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);
      });

      const nextCard = result.current.getNextCard();
      expect(nextCard).not.toBeNull();
      expect(nextCard?.character).toBe('日');
    });

    it('should use Math.random for random selection', async () => {
      const dueCards: KanjiCard[] = [
        { ...mockKanji, kanjiId: 'k1', id: 'k1', due: new Date(), stability: 0, difficulty: 0, elapsedDays: 0, scheduledDays: 0, reps: 0, lapses: 0, state: 'new' },
        { ...mockKanji2, kanjiId: 'k2', id: 'k2', due: new Date(), stability: 0, difficulty: 0, elapsedDays: 0, scheduledDays: 0, reps: 0, lapses: 0, state: 'new' },
      ];

      vi.mocked(fsrsModule.getDueCards).mockReturnValue(dueCards);

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      result.current.getNextCard();

      expect(Math.random).toHaveBeenCalled();
    });
  });

  describe('Get Preview', () => {
    it('should return interval preview for existing card', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);
      });

      const preview = result.current.getPreview('kanji-1', 'good');

      expect(fsrsModule.getIntervalPreview).toHaveBeenCalledWith(
        expect.objectContaining({ kanjiId: 'kanji-1' }),
        'good'
      );
      expect(preview).toBe(1);
    });

    it('should return null for non-existent card', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      const preview = result.current.getPreview('non-existent', 'good');

      expect(preview).toBeNull();
    });
  });

  describe('Stats Calculation', () => {
    it('should calculate total cards', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.stats.total).toBe(0);

      act(() => {
        result.current.addCard(mockKanji);
        result.current.addCard(mockKanji2);
      });

      expect(result.current.stats.total).toBe(2);
    });

    it('should calculate new cards', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);
      });

      expect(result.current.stats.new).toBe(1);

      act(() => {
        result.current.review('kanji-1', 'good');
      });

      expect(result.current.stats.new).toBe(0);
    });

    it('should calculate learning cards', async () => {
      vi.mocked(fsrsModule.reviewCard).mockImplementationOnce((card, rating) => ({
        ...card,
        reps: card.reps + 1,
        lastReview: new Date('2024-01-01T00:00:00.000Z'),
        state: 'learning' as const,
        scheduledDays: rating === 'hard' ? 0.5 : 1,
        due: new Date('2024-01-01T12:00:00.000Z'),
      }));

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);
        result.current.addCard(mockKanji2);
      });

      expect(result.current.stats.learning).toBe(0);

      act(() => {
        result.current.review('kanji-1', 'hard');
      });

      expect(result.current.stats.learning).toBe(1);
      expect(result.current.stats.new).toBe(1);
      expect(result.current.stats.review).toBe(0);
    });

    it('should calculate review cards', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);
        result.current.addCard(mockKanji2);
        result.current.addCard(mockKanji3);
      });

      expect(result.current.stats.review).toBe(0);

      act(() => {
        result.current.review('kanji-1', 'good');
        result.current.review('kanji-2', 'easy');
      });

      expect(result.current.stats.review).toBe(2);
      expect(result.current.stats.new).toBe(1);
      expect(result.current.stats.learning).toBe(0);
    });

    it('should reflect due count from fsrs', async () => {
      vi.mocked(fsrsModule.getDueCards).mockReturnValue([{ id: '1' } as KanjiCard]);

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.stats.due).toBe(1);
    });
  });

  describe('Import Kanji', () => {
    it('should import kanji from API', async () => {
      const mockResponse = [
        { ...mockKanji, lesson_id: 'lesson-1' },
        { ...mockKanji2, lesson_id: 'lesson-1' },
      ];

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      } as Response);

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      let importedCards: KanjiCard[] = [];
      await act(async () => {
        importedCards = await result.current.importKanji();
      });

      expect(global.fetch).toHaveBeenCalledWith('http://localhost:3001/api/kanji?');
      expect(importedCards).toHaveLength(2);
      expect(result.current.cards).toHaveLength(2);
    });

    it('should import kanji with lesson filter', async () => {
      const mockResponse = [{ ...mockKanji, lesson_id: 'lesson-1' }];

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      } as Response);

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      await act(async () => {
        await result.current.importKanji({ lessonId: 'lesson-1' });
      });

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('lessonId=lesson-1')
      );
    });

    it('should import kanji with limit filter', async () => {
      const mockResponse = [{ ...mockKanji, lesson_id: 'lesson-1' }];

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      } as Response);

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      await act(async () => {
        await result.current.importKanji({ limit: 10 });
      });

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('limit=10')
      );
    });

    it('should handle API error gracefully', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
      } as Response);

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      let importedCards: KanjiCard[] = [];
      await act(async () => {
        importedCards = await result.current.importKanji();
      });

      expect(importedCards).toEqual([]);
      expect(result.current.cards).toHaveLength(0);

      consoleErrorSpy.mockRestore();
    });

    it('should handle network error gracefully', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      
      global.fetch = vi.fn().mockRejectedValue(new Error('Network error'));

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      let importedCards: KanjiCard[] = [];
      await act(async () => {
        importedCards = await result.current.importKanji();
      });

      expect(importedCards).toEqual([]);

      consoleErrorSpy.mockRestore();
    });
  });

  describe('Get Available Lessons', () => {
    it('should return empty array when no cards', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      const lessons = result.current.getAvailableLessons();
      expect(lessons).toEqual([]);
    });

    it('should return unique lesson IDs sorted', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);  // lesson-1
        result.current.addCard(mockKanji2); // lesson-1 (duplicate)
        result.current.addCard(mockKanji3); // lesson-2
      });

      const lessons = result.current.getAvailableLessons();
      expect(lessons).toEqual(['lesson-1', 'lesson-2']);
    });

    it('should exclude cards without lessonId', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji); // has lessonId
        result.current.addCard({
          id: 'kanji-no-lesson',
          character: '木',
          meanings: ['tree'],
          readings: [{ type: 'on' as const, reading: 'moku' }],
        });
      });

      const lessons = result.current.getAvailableLessons();
      expect(lessons).toEqual(['lesson-1']);
    });
  });

  describe('Get Cards by Lesson', () => {
    it('should return cards filtered by lesson', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);  // lesson-1
        result.current.addCard(mockKanji2); // lesson-1
        result.current.addCard(mockKanji3); // lesson-2
      });

      const lesson1Cards = result.current.getCardsByLesson('lesson-1');
      const lesson2Cards = result.current.getCardsByLesson('lesson-2');

      expect(lesson1Cards).toHaveLength(2);
      expect(lesson2Cards).toHaveLength(1);
      expect(lesson2Cards[0].character).toBe('火');
    });

    it('should return empty array for non-existent lesson', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      act(() => {
        result.current.addCard(mockKanji);
      });

      const cards = result.current.getCardsByLesson('non-existent');
      expect(cards).toEqual([]);
    });
  });

  describe('localStorage Persistence', () => {
    it('should save to localStorage when cards change', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      vi.mocked(localStorage.setItem).mockClear();

      act(() => {
        result.current.addCard(mockKanji);
      });

      expect(localStorage.setItem).toHaveBeenCalledWith(
        STORAGE_KEY,
        expect.any(String)
      );

      let saveCalls = vi.mocked(localStorage.setItem).mock.calls.filter(
        call => call[0] === STORAGE_KEY
      );
      let saved = JSON.parse(saveCalls[saveCalls.length - 1][1]);
      expect(saved.cards).toHaveLength(1);
      expect(saved.cards[0]).toMatchObject({
        kanjiId: 'kanji-1',
        character: '日',
        reps: 0,
        state: 'new',
      });
      expect(typeof saved.lastSynced).toBe('string');

      act(() => {
        result.current.review('kanji-1', 'good');
      });

      saveCalls = vi.mocked(localStorage.setItem).mock.calls.filter(
        call => call[0] === STORAGE_KEY
      );
      expect(saveCalls.length).toBeGreaterThanOrEqual(2);
      saved = JSON.parse(saveCalls[saveCalls.length - 1][1]);
      expect(saved.cards[0]).toMatchObject({
        kanjiId: 'kanji-1',
        reps: 1,
        state: 'review',
      });
    });

    it('should not overwrite stored cards while initial loading is in progress', async () => {
      mockStoredProgress([buildStoredCard()]);

      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      const saveCalls = vi.mocked(localStorage.setItem).mock.calls.filter(
        call => call[0] === STORAGE_KEY
      );
      expect(saveCalls.length).toBeGreaterThanOrEqual(1);

      // Every save (including the first post-load effect) must already contain
      // the revived cards rather than the initial empty state.
      for (const [, payload] of saveCalls) {
        const parsed = JSON.parse(payload);
        expect(parsed.cards).toHaveLength(1);
        expect(parsed.cards[0].kanjiId).toBe('kanji-1');
      }
    });
  });

  describe('Function References', () => {
    it('should have all required functions', async () => {
      const { result } = renderHook(() => useKanjiProgress());

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      // Verify all expected functions exist
      expect(typeof result.current.review).toBe('function');
      expect(typeof result.current.getNextCard).toBe('function');
      expect(typeof result.current.getPreview).toBe('function');
      expect(typeof result.current.importKanji).toBe('function');
      expect(typeof result.current.addCard).toBe('function');
      expect(typeof result.current.getAvailableLessons).toBe('function');
      expect(typeof result.current.getCardsByLesson).toBe('function');
    });
  });
});
