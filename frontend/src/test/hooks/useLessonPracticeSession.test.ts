import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useLessonPracticeSession } from '../../hooks/useLessonPracticeSession';

// Mock react-router-dom
const mockNavigate = vi.fn();
const mockUseParams: { id?: string } = { id: undefined };

vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useParams: () => mockUseParams,
}));

const DEFAULT_SESSION = { id: 1, language: 'japanese', voice_gender: 'female' };
const DEFAULT_GREETING = {
  text: 'こんにちは',
  text_with_furigana: 'こんにちは',
  romaji: 'konnichiwa',
  translation: 'Hello',
};

interface BootMockOptions {
  lessonTitle?: string;
  session?: typeof DEFAULT_SESSION;
  greeting?: Partial<typeof DEFAULT_GREETING>;
  chatOk?: boolean;
  reply?: { text: string; translation?: string };
}

/**
 * Installs a URL-based fetch mock covering the whole boot chain:
 * lesson fetch -> session create -> lesson start -> AI greeting -> TTS,
 * plus /api/chat replies and /api/translate.
 */
const installBootFetchMock = (options: BootMockOptions = {}) => {
  const session = options.session ?? DEFAULT_SESSION;
  const greeting = { ...DEFAULT_GREETING, ...options.greeting };
  const reply = options.reply ?? { text: '元気です', translation: 'I am well' };

  global.fetch = vi.fn((input: unknown, init?: RequestInit) => {
    const url = String(input);

    if (url.includes('/api/lessons/') && url.endsWith('/start')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) } as Response);
    }
    if (url.includes('/api/lessons/')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ id: mockUseParams.id, title: options.lessonTitle ?? 'Boot Lesson' }),
      } as Response);
    }
    if (url.includes('/api/sessions')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve(session) } as Response);
    }
    if (url.includes('/api/chat')) {
      if (options.chatOk === false) {
        return Promise.resolve({ ok: false, status: 500 } as Response);
      }
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      const isGreeting = body.message === '[START_CONVERSATION]';
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(isGreeting ? greeting : reply),
      } as Response);
    }
    if (url.includes('/api/tts')) {
      return Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob(['audio'])) } as Response);
    }
    if (url.includes('/api/translate')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ translation: 'translated text' }) } as Response);
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve({}) } as Response);
  }) as unknown as typeof fetch;
};

const callsTo = (path: string) =>
  vi.mocked(global.fetch).mock.calls.filter(([input]) => String(input).includes(path));

/** Boots the hook with a lesson id and waits until the greeting is fully loaded. */
const renderBootedHook = async () => {
  mockUseParams.id = 'lesson-1';
  installBootFetchMock();
  const rendered = renderHook(() => useLessonPracticeSession());
  await waitFor(() => {
    expect(rendered.result.current.isLoadingSession).toBe(false);
    expect(rendered.result.current.messages).toHaveLength(1);
    expect(rendered.result.current.messages[0].isLoading).toBe(false);
  });
  return rendered;
};

describe('useLessonPracticeSession', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockUseParams.id = undefined;
    mockNavigate.mockClear();

    // Default: only password present in localStorage
    vi.mocked(localStorage.getItem).mockImplementation((key: string) => {
      if (key === 'speech_practice_password') return 'test-password';
      return null;
    });

    // jsdom does not implement createObjectURL
    global.URL.createObjectURL = vi.fn().mockReturnValue('blob://mock-audio-url');
  });

  describe('Initial State', () => {
    it('should initialize with default values when no id and no stored settings', () => {
      const { result } = renderHook(() => useLessonPracticeSession());

      expect(result.current.session).toBeNull();
      expect(result.current.language).toBe('japanese');
      expect(result.current.gender).toBe('female');
      expect(result.current.messages).toEqual([]);
      expect(result.current.inputText).toBe('');
      expect(result.current.showFurigana).toBe(true);
      expect(result.current.recordingMode).toBe('push-to-talk');
      expect(result.current.isListening).toBe(false);
      expect(result.current.playingAudio).toBeNull();
      expect(result.current.volume).toBe(0.8);
      // Mount effect normalizes activeLesson even without id/settings
      expect(result.current.activeLesson).toEqual({ id: '', title: '' });
      expect(result.current.isLoadingSession).toBe(true);
    });
  });

  describe('Settings Hydration from localStorage', () => {
    it('should hydrate settings, furigana and volume preferences from localStorage', async () => {
      const settings = {
        gender: 'male',
        voiceStyle: 'anime',
        simpleMode: true,
        lessonId: 'stored-lesson',
        lessonTitle: 'Stored Lesson',
      };

      vi.mocked(localStorage.getItem).mockImplementation((key: string) => {
        if (key === 'lessonPracticeSettings') return JSON.stringify(settings);
        if (key === 'speech_practice_password') return 'test-password';
        if (key === 'speechPracticeShowFurigana') return 'false';
        if (key === 'speechPracticeVolume') return '0.3';
        return null;
      });

      const { result } = renderHook(() => useLessonPracticeSession());

      await waitFor(() => {
        expect(result.current.gender).toBe('male');
        expect(result.current.activeLesson).toEqual({ id: 'stored-lesson', title: 'Stored Lesson' });
      });
      expect(result.current.showFurigana).toBe(false);
      expect(result.current.volume).toBe(0.3);
    });
  });

  describe('Boot Chain', () => {
    it('should run the full boot chain and load the AI greeting with audio', async () => {
      const { result } = await renderBootedHook();

      // Session created with settings-derived values and password header
      expect(callsTo('/api/sessions')[0][1]).toEqual(
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({ 'X-Password': 'test-password' }),
          body: JSON.stringify({ language: 'japanese', voice_gender: 'female' }),
        })
      );

      expect(result.current.session).toEqual(DEFAULT_SESSION);
      expect(result.current.activeLesson).toEqual({ id: 'lesson-1', title: 'Boot Lesson' });

      const greeting = result.current.messages[0];
      expect(greeting.role).toBe('assistant');
      expect(greeting.text).toBe('こんにちは');
      expect(greeting.withFurigana).toBe('こんにちは');
      expect(greeting.romaji).toBe('konnichiwa');
      expect(greeting.translation).toBe('Hello');
      expect(greeting.audioUrl).toBe('blob://mock-audio-url');
      expect(greeting.isLoading).toBe(false);
      // Final message shape omits isTyping entirely
      expect(greeting.isTyping).toBeUndefined();
    });

    it('should navigate to /lessons when the lesson fetch fails', async () => {
      mockUseParams.id = 'missing-lesson';
      global.fetch = vi.fn().mockRejectedValue(new Error('Network error')) as unknown as typeof fetch;

      renderHook(() => useLessonPracticeSession());

      await waitFor(() => {
        expect(mockNavigate).toHaveBeenCalledWith('/lessons');
      });
    });

    it('should set isLoadingSession false and log error when session creation fails', async () => {
      mockUseParams.id = 'lesson-1';
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      global.fetch = vi.fn((input: unknown) => {
        const url = String(input);
        if (url.includes('/api/lessons/')) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ id: 'lesson-1', title: 'L' }) } as Response);
        }
        return Promise.reject(new Error('Session creation failed'));
      }) as unknown as typeof fetch;

      const { result } = renderHook(() => useLessonPracticeSession());

      await waitFor(() => {
        expect(result.current.isLoadingSession).toBe(false);
      });
      expect(result.current.session).toBeNull();
      expect(result.current.messages).toEqual([]);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Error initializing lesson chat:',
        expect.any(Error)
      );

      consoleErrorSpy.mockRestore();
    });

    it('should reset messages when the greeting chat request fails', async () => {
      mockUseParams.id = 'lesson-1';
      installBootFetchMock({ chatOk: false });

      const { result } = renderHook(() => useLessonPracticeSession());

      await waitFor(() => {
        expect(result.current.isLoadingSession).toBe(false);
      });
      expect(result.current.messages).toEqual([]);
    });
  });

  describe('Typed Chat', () => {
    it('should do nothing when sending empty input', async () => {
      const { result } = await renderBootedHook();
      expect(callsTo('/api/chat')).toHaveLength(1); // greeting only

      act(() => {
        result.current.handleSendMessage();
      });

      expect(callsTo('/api/chat')).toHaveLength(1);
      expect(result.current.messages).toHaveLength(1);
    });

    it('should append the AI reply and clear input when sending a message', async () => {
      const { result } = await renderBootedHook();

      act(() => {
        result.current.setInputText('元気ですか？');
      });
      act(() => {
        result.current.handleSendMessage();
      });

      expect(result.current.inputText).toBe('');

      await waitFor(() => {
        expect(result.current.messages).toHaveLength(2);
        expect(result.current.messages[1].isLoading).toBe(false);
      });

      const reply = result.current.messages[1];
      expect(reply.role).toBe('assistant');
      expect(reply.text).toBe('元気です');
      expect(reply.translation).toBe('I am well');
      expect(reply.audioUrl).toBe('blob://mock-audio-url');
      expect(callsTo('/api/chat')).toHaveLength(2);
    });
  });

  describe('Translation Toggling', () => {
    it('should toggle showTranslation without fetching when translation already exists', async () => {
      const { result } = await renderBootedHook();

      // Greeting already has a translation -> first toggle shows it
      await act(async () => {
        await result.current.handleTranslateToggle(result.current.messages[0], 0);
      });
      expect(result.current.messages[0].showTranslation).toBe(true);

      // Second toggle hides it again
      await act(async () => {
        await result.current.handleTranslateToggle(result.current.messages[0], 0);
      });
      expect(result.current.messages[0].showTranslation).toBe(false);

      expect(callsTo('/api/translate')).toHaveLength(0);
    });

    it('should fetch translation when message has none and show it', async () => {
      mockUseParams.id = 'lesson-1';
      installBootFetchMock({ greeting: { translation: undefined } });

      const { result } = renderHook(() => useLessonPracticeSession());
      await waitFor(() => {
        expect(result.current.isLoadingSession).toBe(false);
        expect(result.current.messages).toHaveLength(1);
      });
      expect(result.current.messages[0].translation).toBeUndefined();

      await act(async () => {
        await result.current.handleTranslateToggle(result.current.messages[0], 0);
      });

      await waitFor(() => {
        expect(result.current.messages[0].translation).toBe('translated text');
        expect(result.current.messages[0].showTranslation).toBe(true);
        expect(result.current.messages[0].isTranslating).toBe(false);
      });

      expect(callsTo('/api/translate')).toHaveLength(1);
      expect(callsTo('/api/translate')[0][1]).toEqual(
        expect.objectContaining({ body: JSON.stringify({ text: 'こんにちは' }) })
      );
    });
  });

  describe('Preference Persistence', () => {
    it('should persist furigana preference to localStorage when toggled', () => {
      const { result } = renderHook(() => useLessonPracticeSession());

      act(() => {
        result.current.setShowFurigana(false);
      });

      expect(localStorage.setItem).toHaveBeenCalledWith('speechPracticeShowFurigana', 'false');
    });

    it('should persist volume to localStorage when changed', () => {
      const { result } = renderHook(() => useLessonPracticeSession());

      act(() => {
        result.current.setVolume(0.5);
      });

      expect(localStorage.setItem).toHaveBeenCalledWith('speechPracticeVolume', '0.5');
    });
  });

  describe('Audio Playback State', () => {
    it('should track playing audio and stop other players', () => {
      const { result } = renderHook(() => useLessonPracticeSession());
      const fakeAudio = { pause: vi.fn(), currentTime: 0, volume: 1 } as unknown as HTMLAudioElement;

      act(() => {
        result.current.handleAudioPlay(fakeAudio, 0);
      });
      expect(result.current.playingAudio).toEqual({ id: 0, audio: fakeAudio });

      // A different player starting stops the current one
      act(() => {
        result.current.handleStopOthers(1);
      });
      expect(fakeAudio.pause).toHaveBeenCalled();
      expect(fakeAudio.currentTime).toBe(0);

      act(() => {
        result.current.handleAudioStop();
      });
      expect(result.current.playingAudio).toBeNull();
    });

    it('should clear playing audio on pause', () => {
      const { result } = renderHook(() => useLessonPracticeSession());
      const fakeAudio = { pause: vi.fn(), currentTime: 0, volume: 1 } as unknown as HTMLAudioElement;

      act(() => {
        result.current.handleAudioPlay(fakeAudio, 2);
      });
      act(() => {
        result.current.handleAudioPause();
      });

      expect(result.current.playingAudio).toBeNull();
    });
  });

  describe('Navigation', () => {
    it('should navigate to lesson setup on back and to /lessons on end session', async () => {
      mockUseParams.id = 'lesson-1';
      installBootFetchMock();

      const { result } = renderHook(() => useLessonPracticeSession());

      act(() => {
        result.current.handleBack();
      });
      expect(mockNavigate).toHaveBeenCalledWith('/lessons/lesson-1/setup');

      act(() => {
        result.current.handleEndSession();
      });
      expect(mockNavigate).toHaveBeenCalledWith('/lessons');
    });
  });
});
