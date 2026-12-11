import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import {
  useShadowingMode,
  type ShadowingExercise,
} from '../../components/SpeakingMode/hooks/useShadowingMode';
import { useSpeechAssessment, type AssessmentResult } from '../../hooks/useSpeechAssessment';

const mocks = vi.hoisted(() => ({
  assessPronunciation: vi.fn(),
  resetAssessment: vi.fn(),
}));

vi.mock('../../config/api.js', () => ({
  API_URL: 'http://localhost:3001',
}));

vi.mock('../../hooks/useSpeechAssessment', () => ({
  useSpeechAssessment: vi.fn(() => ({
    result: null,
    isAssessing: false,
    error: null,
    assessPronunciation: mocks.assessPronunciation,
    reset: mocks.resetAssessment,
  })),
}));

const mockExercises: ShadowingExercise[] = [
  {
    id: 1,
    title: 'Daily Greetings',
    audio_url: '/audio/shadowing/greetings.mp3',
    japanese_text: 'おはようございます',
    level: 'beginner',
    duration_seconds: 5,
  },
  {
    id: 2,
    title: 'At the Cafe',
    audio_url: '/audio/shadowing/cafe.mp3',
    japanese_text: 'コーヒーを一つください',
    level: 'intermediate',
    duration_seconds: 8,
  },
];

const mockAssessmentResult: AssessmentResult = {
  transcript: 'おはようございます',
  accuracyScore: 92,
  feedback: {
    overall: 'Great pronunciation!',
    errors: [],
    suggestions: [],
  },
  expected: 'おはようございます',
  expectedRomaji: 'ohayou gozaimasu',
};

const mockFetchSuccess = (data: ShadowingExercise[] = mockExercises) => {
  vi.mocked(fetch).mockResolvedValueOnce({
    ok: true,
    json: vi.fn().mockResolvedValue(data),
  } as unknown as Response);
};

const renderLoadedHook = async () => {
  const rendered = renderHook(() => useShadowingMode());
  await waitFor(() => {
    expect(rendered.result.current.loading).toBe(false);
  });
  return rendered;
};

describe('useShadowingMode', () => {
  const mockSpeak = vi.fn();
  const mockUtterance = vi.fn(function (
    this: { text: string; lang: string },
    text: string
  ) {
    this.text = text;
    this.lang = '';
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetch).mockReset();
    mocks.assessPronunciation.mockResolvedValue(mockAssessmentResult);

    vi.stubGlobal('speechSynthesis', { speak: mockSpeak });
    vi.stubGlobal('SpeechSynthesisUtterance', mockUtterance);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('Initial State', () => {
    it('should initialize with correct default state while loading', () => {
      vi.mocked(fetch).mockReturnValueOnce(new Promise<Response>(() => {}));

      const { result } = renderHook(() => useShadowingMode());

      expect(result.current.exercises).toEqual([]);
      expect(result.current.selectedExercise).toBeNull();
      expect(result.current.loading).toBe(true);
      expect(result.current.audioBlob).toBeNull();
      expect(result.current.showAssessment).toBe(false);
      expect(result.current.assessmentResult).toBeNull();
      expect(result.current.isAssessing).toBe(false);
    });

    it('should expose assessment result and assessing state from useSpeechAssessment', async () => {
      mockFetchSuccess();
      vi.mocked(useSpeechAssessment).mockReturnValueOnce({
        result: mockAssessmentResult,
        isAssessing: true,
        error: null,
        assessPronunciation: mocks.assessPronunciation,
        reset: mocks.resetAssessment,
      });

      const { result } = renderHook(() => useShadowingMode());

      expect(result.current.assessmentResult).toEqual(mockAssessmentResult);
      expect(result.current.isAssessing).toBe(true);

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });
    });
  });

  describe('Fetching Exercises', () => {
    it('should fetch shadowing exercises on mount', async () => {
      mockFetchSuccess();

      const { result } = renderHook(() => useShadowingMode());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenCalledWith('http://localhost:3001/api/speaking/shadowing');
      expect(result.current.exercises).toEqual(mockExercises);
    });

    it('should handle fetch rejection gracefully', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const networkError = new Error('Network error');
      vi.mocked(fetch).mockRejectedValueOnce(networkError);

      const { result } = renderHook(() => useShadowingMode());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.exercises).toEqual([]);
      expect(consoleSpy).toHaveBeenCalledWith(
        'Failed to fetch shadowing exercises:',
        networkError
      );
      consoleSpy.mockRestore();
    });

    it('should handle response JSON parsing failure gracefully', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const parseError = new SyntaxError('Unexpected token');
      vi.mocked(fetch).mockResolvedValueOnce({
        ok: true,
        json: vi.fn().mockRejectedValue(parseError),
      } as unknown as Response);

      const { result } = renderHook(() => useShadowingMode());

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.exercises).toEqual([]);
      expect(consoleSpy).toHaveBeenCalledWith(
        'Failed to fetch shadowing exercises:',
        parseError
      );
      consoleSpy.mockRestore();
    });
  });

  describe('Exercise Selection', () => {
    it('should set and clear the selected exercise', async () => {
      mockFetchSuccess();
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.setSelectedExercise(mockExercises[0]);
      });
      expect(result.current.selectedExercise).toEqual(mockExercises[0]);

      act(() => {
        result.current.setSelectedExercise(null);
      });
      expect(result.current.selectedExercise).toBeNull();
    });
  });

  describe('Recording & Pronunciation Assessment', () => {
    it('should store audio blob, assess pronunciation, and show assessment when exercise is selected', async () => {
      mockFetchSuccess();
      const { result } = await renderLoadedHook();
      const exercise = mockExercises[0];

      act(() => {
        result.current.setSelectedExercise(exercise);
      });

      let resolveAssessment!: (value: AssessmentResult | null) => void;
      mocks.assessPronunciation.mockReturnValueOnce(
        new Promise<AssessmentResult | null>((resolve) => {
          resolveAssessment = resolve;
        })
      );

      const blob = new Blob(['first-recording'], { type: 'audio/webm' });
      act(() => {
        void result.current.handleRecordingComplete(blob);
      });

      expect(result.current.audioBlob).toBe(blob);
      expect(result.current.showAssessment).toBe(false);
      expect(mocks.assessPronunciation).toHaveBeenCalledTimes(1);
      expect(mocks.assessPronunciation).toHaveBeenCalledWith(blob, exercise.japanese_text);

      await act(async () => {
        resolveAssessment(mockAssessmentResult);
      });

      expect(result.current.showAssessment).toBe(true);
      expect(result.current.audioBlob).toBe(blob);
      expect(result.current.selectedExercise).toEqual(exercise);
    });

    it('should show assessment view even when assessPronunciation resolves to null', async () => {
      mockFetchSuccess();
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.setSelectedExercise(mockExercises[0]);
      });
      mocks.assessPronunciation.mockResolvedValueOnce(null);

      const blob = new Blob(['failed-assessment'], { type: 'audio/webm' });
      await act(async () => {
        await result.current.handleRecordingComplete(blob);
      });

      expect(mocks.assessPronunciation).toHaveBeenCalledWith(blob, mockExercises[0].japanese_text);
      expect(result.current.audioBlob).toBe(blob);
      expect(result.current.showAssessment).toBe(true);
    });

    it('should store audio blob without assessing when no exercise is selected', async () => {
      mockFetchSuccess();
      const { result } = await renderLoadedHook();

      const blob = new Blob(['orphan-recording'], { type: 'audio/webm' });
      await act(async () => {
        await result.current.handleRecordingComplete(blob);
      });

      expect(result.current.audioBlob).toBe(blob);
      expect(mocks.assessPronunciation).not.toHaveBeenCalled();
      expect(result.current.showAssessment).toBe(false);
    });

    it('should hide previous assessment while a new recording is being assessed', async () => {
      mockFetchSuccess();
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.setSelectedExercise(mockExercises[0]);
      });

      const firstBlob = new Blob(['first'], { type: 'audio/webm' });
      await act(async () => {
        await result.current.handleRecordingComplete(firstBlob);
      });
      expect(result.current.showAssessment).toBe(true);

      let resolveSecond!: (value: AssessmentResult | null) => void;
      mocks.assessPronunciation.mockReturnValueOnce(
        new Promise<AssessmentResult | null>((resolve) => {
          resolveSecond = resolve;
        })
      );

      const secondBlob = new Blob(['second'], { type: 'audio/webm' });
      act(() => {
        void result.current.handleRecordingComplete(secondBlob);
      });

      expect(result.current.audioBlob).toBe(secondBlob);
      expect(result.current.showAssessment).toBe(false);
      expect(mocks.assessPronunciation).toHaveBeenLastCalledWith(
        secondBlob,
        mockExercises[0].japanese_text
      );

      await act(async () => {
        resolveSecond(mockAssessmentResult);
      });

      expect(result.current.showAssessment).toBe(true);
    });
  });

  describe('Retry, Continue, and Navigation', () => {
    it('handleRetry should clear recording and assessment while keeping selected exercise', async () => {
      mockFetchSuccess();
      const { result } = await renderLoadedHook();
      const exercise = mockExercises[0];

      act(() => {
        result.current.setSelectedExercise(exercise);
      });
      await act(async () => {
        await result.current.handleRecordingComplete(new Blob(['audio']));
      });
      expect(result.current.showAssessment).toBe(true);

      act(() => {
        result.current.handleRetry();
      });

      expect(result.current.audioBlob).toBeNull();
      expect(result.current.showAssessment).toBe(false);
      expect(result.current.selectedExercise).toEqual(exercise);
      expect(mocks.resetAssessment).toHaveBeenCalledTimes(1);
    });

    it('handleContinue should clear exercise, recording, and assessment', async () => {
      mockFetchSuccess();
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.setSelectedExercise(mockExercises[0]);
      });
      await act(async () => {
        await result.current.handleRecordingComplete(new Blob(['audio']));
      });

      act(() => {
        result.current.handleContinue();
      });

      expect(result.current.selectedExercise).toBeNull();
      expect(result.current.audioBlob).toBeNull();
      expect(result.current.showAssessment).toBe(false);
      expect(result.current.exercises).toEqual(mockExercises);
      expect(mocks.resetAssessment).toHaveBeenCalledTimes(1);
    });

    it('goBack should clear exercise, recording, and assessment', async () => {
      mockFetchSuccess();
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.setSelectedExercise(mockExercises[1]);
      });
      await act(async () => {
        await result.current.handleRecordingComplete(new Blob(['audio']));
      });

      act(() => {
        result.current.goBack();
      });

      expect(result.current.selectedExercise).toBeNull();
      expect(result.current.audioBlob).toBeNull();
      expect(result.current.showAssessment).toBe(false);
      expect(result.current.exercises).toEqual(mockExercises);
      expect(mocks.resetAssessment).toHaveBeenCalledTimes(1);
    });
  });

  describe('Native Audio Playback', () => {
    it('should speak selected exercise japanese text with ja-JP lang', async () => {
      mockFetchSuccess();
      const { result } = await renderLoadedHook();
      const exercise = mockExercises[1];

      act(() => {
        result.current.setSelectedExercise(exercise);
      });
      act(() => {
        result.current.playNativeAudio();
      });

      expect(mockUtterance).toHaveBeenCalledTimes(1);
      expect(mockUtterance).toHaveBeenCalledWith(exercise.japanese_text);
      expect(mockSpeak).toHaveBeenCalledTimes(1);

      const utterance = mockSpeak.mock.calls[0][0] as SpeechSynthesisUtterance;
      expect(utterance.text).toBe(exercise.japanese_text);
      expect(utterance.lang).toBe('ja-JP');
    });

    it('should do nothing when no exercise is selected', async () => {
      mockFetchSuccess();
      const { result } = await renderLoadedHook();

      act(() => {
        result.current.playNativeAudio();
      });

      expect(mockUtterance).not.toHaveBeenCalled();
      expect(mockSpeak).not.toHaveBeenCalled();
    });
  });
});
