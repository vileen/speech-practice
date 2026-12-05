import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useNavigate } from 'react-router-dom';
import { LessonPractice } from '../../pages/LessonPractice';

/**
 * Integration test for the lesson practice flow — the app's core learning loop.
 *
 * Unlike the unit tests in test/pages/LessonPractice.test.tsx (which cover
 * isolated rendering pieces), these tests drive the full cross-feature flow:
 * load lesson -> session init -> AI greeting with TTS -> typed chat exchange ->
 * voice recording upload -> transcription -> AI reply -> translation/furigana
 * toggles -> audio playback -> session end.
 *
 * A stateful mock backend (global.fetch) stands in for the real API so the
 * whole request chain is exercised in order.
 */

// Mock react-router-dom hooks (params fixed to lesson-1, navigate spy per test)
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useParams: vi.fn().mockReturnValue({ id: 'lesson-1' }),
    useNavigate: vi.fn(),
  };
});

vi.mock('../../App', () => ({
  AuthenticatedRoute: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../../config/api', () => ({
  API_URL: 'https://test-api.example.com',
  getPassword: () => 'test-password',
}));

vi.mock('../../components/Header', () => ({
  Header: ({ title }: any) => <header data-testid="header"><h1>{title}</h1></header>,
}));

vi.mock('../../components/AudioPlayer', () => ({
  AudioPlayer: ({ audioUrl, onPlay, onStop }: any) => (
    <div data-testid="audio-player" data-audio-url={audioUrl}>
      <button onClick={() => onPlay?.(new Audio())}>Play</button>
      <button onClick={() => onStop?.()}>Stop</button>
    </div>
  ),
}));

vi.mock('../../components/VoiceRecorder', () => ({
  VoiceRecorder: ({ onRecordingComplete, mode, disabled }: any) => (
    <div data-testid="voice-recorder" data-mode={mode} data-disabled={disabled ? 'true' : 'false'}>
      <button
        data-testid="simulate-recording"
        onClick={() => onRecordingComplete?.(new Blob(['audio'], { type: 'audio/webm' }))}
      >
        Simulate Recording
      </button>
    </div>
  ),
}));

vi.mock('../../components/HighlightedText', () => ({
  HighlightedText: ({ text }: any) => <span data-testid="highlighted-text">{text}</span>,
}));

vi.mock('../../translations', () => ({
  translateLessonTitle: (title: string) => title,
}));

const API = 'https://test-api.example.com';

const jsonResponse = (data: unknown) =>
  ({ ok: true, json: async () => data }) as Response;

/**
 * Wires global.fetch to a canned backend. Returns the mock so tests can
 * assert on request order and payloads.
 */
const setupMockBackend = () => {
  const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
    // Order matters: /start must be matched before the plain lesson URL.
    if (url === `${API}/api/lessons/lesson-1/start`) {
      return jsonResponse({ success: true });
    }
    if (url === `${API}/api/lessons/lesson-1`) {
      return jsonResponse({ id: 'lesson-1', title: 'Test Lesson' });
    }
    if (url === `${API}/api/sessions`) {
      return jsonResponse({ id: 123, language: 'japanese', voice_gender: 'female' });
    }
    if (url === `${API}/api/chat`) {
      const body = JSON.parse(options?.body as string);
      if (body.message === '[START_CONVERSATION]') {
        return jsonResponse({
          text: 'こんにちは！',
          text_with_furigana: '<span data-testid="furigana-greeting">こんにちは！</span>',
          romaji: 'konnichiwa!',
          translation: 'Hello!',
        });
      }
      if (body.message === 'watashi wa gakusei desu') {
        // Intentionally no `translation` — exercises the /api/translate fetch path.
        return jsonResponse({
          text: 'いいですね！',
          text_with_furigana: '<span data-testid="furigana-reply">いいですね！</span>',
          romaji: 'ii desu ne!',
        });
      }
      if (body.message === 'おはようございます') {
        return jsonResponse({
          text: 'おはよう！',
          romaji: 'ohayou!',
          translation: 'Good morning!',
        });
      }
      return jsonResponse({ text: '...', romaji: '', translation: '' });
    }
    if (url === `${API}/api/tts`) {
      return {
        ok: true,
        blob: async () => new Blob(['audio'], { type: 'audio/mp3' }),
      } as Response;
    }
    if (url === `${API}/api/upload`) {
      return jsonResponse({ transcription: 'おはようございます' });
    }
    if (url === `${API}/api/translate`) {
      return jsonResponse({ translation: 'Nice!' });
    }
    return { ok: false, status: 404, json: async () => ({}) } as Response;
  });

  global.fetch = fetchMock as unknown as typeof global.fetch;
  return fetchMock;
};

/** Returns the URLs of all fetch calls in order. */
const calledUrls = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.map((c) => c[0] as string);

/** Finds the request body of the first call to a given URL. */
const bodyOfCall = (fetchMock: ReturnType<typeof vi.fn>, url: string) => {
  const call = fetchMock.mock.calls.find((c) => c[0] === url);
  return call?.[1]?.body ? JSON.parse(call[1].body as string) : undefined;
};

describe('Lesson Flow Integration', () => {
  let navigateMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();

    navigateMock = vi.fn();
    vi.mocked(useNavigate).mockReturnValue(navigateMock);

    Object.defineProperty(window, 'localStorage', {
      value: {
        getItem: vi.fn((key: string) => {
          if (key === 'speech_practice_password') return 'test-password';
          return null;
        }),
        setItem: vi.fn(),
        removeItem: vi.fn(),
        clear: vi.fn(),
      },
      writable: true,
    });

    global.URL.createObjectURL = vi.fn().mockReturnValue('blob://mock-audio-url');
    global.URL.revokeObjectURL = vi.fn();
  });

  const renderPage = () =>
    render(
      <MemoryRouter>
        <LessonPractice />
      </MemoryRouter>
    );

  /** Boots the page and waits until the greeting is fully rendered. */
  const bootLesson = async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByTestId('furigana-greeting')).toBeInTheDocument();
    }, { timeout: 3000 });
  };

  // ---------------------------------------------------------------------------
  // 1. Full boot sequence: lesson load -> session -> start -> greeting -> TTS
  // ---------------------------------------------------------------------------
  it('should boot the lesson: load, create session, start, greet, and attach audio', async () => {
    const fetchMock = setupMockBackend();
    renderPage();

    // Loading state shows before the async chain completes
    expect(screen.getByText('Loading lesson...')).toBeInTheDocument();

    // Greeting rendered with furigana, romaji, and lesson title
    await waitFor(() => {
      expect(screen.getByTestId('furigana-greeting')).toBeInTheDocument();
    }, { timeout: 3000 });

    expect(screen.getByText('konnichiwa!')).toBeInTheDocument();
    expect(screen.getByText('📚 Test Lesson')).toBeInTheDocument();
    expect(screen.getByText('Teacher')).toBeInTheDocument();
    expect(screen.getByText('🌍 Japanese')).toBeInTheDocument();

    // The boot chain hit the API in the correct order
    const urls = calledUrls(fetchMock);
    const bootOrder = [
      `${API}/api/lessons/lesson-1`,
      `${API}/api/sessions`,
      `${API}/api/lessons/lesson-1/start`,
      `${API}/api/chat`,
      `${API}/api/tts`,
    ];
    expect(urls.slice(0, 5)).toEqual(bootOrder);

    // Each step carried the right payload
    expect(bodyOfCall(fetchMock, `${API}/api/sessions`)).toEqual({
      language: 'japanese',
      voice_gender: 'female',
    });
    expect(bodyOfCall(fetchMock, `${API}/api/lessons/lesson-1/start`)).toEqual({
      relaxed: true,
      session_id: 123,
      simpleMode: false,
    });
    expect(bodyOfCall(fetchMock, `${API}/api/chat`)).toEqual({
      session_id: 123,
      message: '[START_CONVERSATION]',
    });

    // TTS audio attached to the greeting message
    const players = screen.getAllByTestId('audio-player');
    expect(players).toHaveLength(1);
    expect(players[0]).toHaveAttribute('data-audio-url', 'blob://mock-audio-url');
  });

  // ---------------------------------------------------------------------------
  // 2. Typed chat exchange: send -> reply rendered -> help text disappears
  // ---------------------------------------------------------------------------
  it('should complete a typed chat exchange and render the AI reply with audio', async () => {
    const fetchMock = setupMockBackend();
    await bootLesson();

    // Help text shows while only the greeting exists
    expect(screen.getByText(/How to practice:/)).toBeInTheDocument();

    const input = screen.getByPlaceholderText('Type in Japanese or English...');
    fireEvent.change(input, { target: { value: 'watashi wa gakusei desu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    // Input cleared immediately after sending
    expect(input).toHaveValue('');

    // AI reply rendered with furigana and romaji
    await waitFor(() => {
      expect(screen.getByTestId('furigana-reply')).toBeInTheDocument();
    }, { timeout: 3000 });
    expect(screen.getByText('ii desu ne!')).toBeInTheDocument();

    // The user message was sent to the chat API with the session id
    const chatBodies = fetchMock.mock.calls
      .filter((c) => c[0] === `${API}/api/chat`)
      .map((c) => JSON.parse((c[1] as RequestInit).body as string));
    expect(chatBodies).toHaveLength(2);
    expect(chatBodies[1]).toEqual({
      session_id: 123,
      message: 'watashi wa gakusei desu',
    });

    // Reply got its own TTS audio; help text disappears once conversation grows
    expect(screen.getAllByTestId('audio-player')).toHaveLength(2);
    expect(screen.queryByText(/How to practice:/)).not.toBeInTheDocument();
  });

  // ---------------------------------------------------------------------------
  // 3. Voice recording: upload -> transcription message -> AI reply
  // ---------------------------------------------------------------------------
  it('should complete the voice flow: record, upload, transcribe, and reply', async () => {
    const fetchMock = setupMockBackend();
    await bootLesson();

    // Recorder starts in push-to-talk mode; switching mode reaches the recorder
    expect(screen.getByTestId('voice-recorder')).toHaveAttribute('data-mode', 'push-to-talk');
    fireEvent.click(screen.getByRole('button', { name: /voice activated/i }));
    expect(screen.getByTestId('voice-recorder')).toHaveAttribute('data-mode', 'voice-activated');

    // Simulate a finished recording
    fireEvent.click(screen.getByTestId('simulate-recording'));

    // User message with the transcription appears
    await waitFor(() => {
      expect(screen.getByText('おはようございます')).toBeInTheDocument();
    }, { timeout: 3000 });
    expect(screen.getByText('You')).toBeInTheDocument();

    // Upload carried the session id and target language as FormData
    const uploadCall = fetchMock.mock.calls.find((c) => c[0] === `${API}/api/upload`);
    expect(uploadCall).toBeDefined();
    const formData = (uploadCall![1] as RequestInit).body as FormData;
    expect(formData.get('session_id')).toBe('123');
    expect(formData.get('target_language')).toBe('japanese');
    expect(formData.get('audio')).toBeInstanceOf(Blob);

    // The transcription triggers a follow-up AI reply
    await waitFor(() => {
      expect(screen.getByText('おはよう！')).toBeInTheDocument();
    }, { timeout: 3000 });

    const chatBodies = fetchMock.mock.calls
      .filter((c) => c[0] === `${API}/api/chat`)
      .map((c) => JSON.parse((c[1] as RequestInit).body as string));
    expect(chatBodies[1]).toEqual({
      session_id: 123,
      message: 'おはようございます',
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Translation: toggle existing translation, fetch a missing one
  // ---------------------------------------------------------------------------
  it('should toggle an existing translation and fetch a missing one on demand', async () => {
    const fetchMock = setupMockBackend();
    await bootLesson();

    // Greeting arrived with a translation — toggling must NOT hit the API
    fireEvent.click(screen.getByRole('button', { name: /🇬🇧 Translate/ }));
    expect(screen.getByText('🇬🇧 Hello!')).toBeInTheDocument();
    expect(calledUrls(fetchMock)).not.toContain(`${API}/api/translate`);

    // Toggling again hides it
    fireEvent.click(screen.getByRole('button', { name: /🇯🇵 Original/ }));
    expect(screen.queryByText('🇬🇧 Hello!')).not.toBeInTheDocument();

    // Typed reply arrives WITHOUT a translation -> clicking Translate fetches it
    const input = screen.getByPlaceholderText('Type in Japanese or English...');
    fireEvent.change(input, { target: { value: 'watashi wa gakusei desu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => {
      expect(screen.getByTestId('furigana-reply')).toBeInTheDocument();
    }, { timeout: 3000 });

    // Two assistant messages now; the reply's button is the second one
    const translateButtons = screen.getAllByRole('button', { name: /🇬🇧 Translate/ });
    fireEvent.click(translateButtons[translateButtons.length - 1]);

    await waitFor(() => {
      expect(screen.getByText('🇬🇧 Nice!')).toBeInTheDocument();
    }, { timeout: 3000 });

    expect(bodyOfCall(fetchMock, `${API}/api/translate`)).toEqual({
      text: 'いいですね！',
    });
  });

  // ---------------------------------------------------------------------------
  // 5. Furigana toggle: switches rendering and persists the preference
  // ---------------------------------------------------------------------------
  it('should toggle furigana rendering and persist the preference', async () => {
    setupMockBackend();
    await bootLesson();

    // Furigana on by default (localStorage empty)
    expect(screen.getByTestId('furigana-greeting')).toBeInTheDocument();

    // Toggle off -> plain text rendering, preference saved
    fireEvent.click(screen.getByRole('button', { name: /furigana/i }));
    expect(screen.queryByTestId('furigana-greeting')).not.toBeInTheDocument();
    expect(screen.getByText('こんにちは！')).toBeInTheDocument();
    expect(window.localStorage.setItem).toHaveBeenCalledWith(
      'speechPracticeShowFurigana',
      'false'
    );

    // Toggle back on -> furigana rendering restored
    fireEvent.click(screen.getByRole('button', { name: /furigana/i }));
    expect(screen.getByTestId('furigana-greeting')).toBeInTheDocument();
    expect(window.localStorage.setItem).toHaveBeenCalledWith(
      'speechPracticeShowFurigana',
      'true'
    );
  });

  // ---------------------------------------------------------------------------
  // 6. Audio playback: play -> highlighted text, stop -> back to furigana
  // ---------------------------------------------------------------------------
  it('should swap to highlighted text while audio plays and revert on stop', async () => {
    setupMockBackend();
    await bootLesson();

    // Not playing: furigana rendering, no highlighted text
    expect(screen.queryByTestId('highlighted-text')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(screen.getByTestId('highlighted-text')).toHaveTextContent('こんにちは！');
    expect(screen.queryByTestId('furigana-greeting')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(screen.queryByTestId('highlighted-text')).not.toBeInTheDocument();
    expect(screen.getByTestId('furigana-greeting')).toBeInTheDocument();
  });

  // ---------------------------------------------------------------------------
  // 7. Session navigation: End -> /lessons, Back -> lesson setup
  // ---------------------------------------------------------------------------
  it('should navigate away via End and Back buttons', async () => {
    setupMockBackend();
    await bootLesson();

    fireEvent.click(screen.getByRole('button', { name: 'End' }));
    expect(navigateMock).toHaveBeenCalledWith('/lessons');

    fireEvent.click(screen.getByRole('button', { name: '← Back' }));
    expect(navigateMock).toHaveBeenCalledWith('/lessons/lesson-1/setup');
  });
});
