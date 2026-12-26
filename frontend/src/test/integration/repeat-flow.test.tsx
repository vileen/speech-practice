import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { RepeatMode } from '../../components/RepeatMode/RepeatMode';
import { PRACTICE_PHRASES } from '../../components/RepeatMode/practicePhrases';

// Mock API config to use a stable test URL
vi.mock('../../config/api', () => ({
  API_URL: 'https://test-api.example.com',
}));

// Mock useFurigana to avoid extra network calls and simplify assertions
vi.mock('../../hooks/useFurigana', () => ({
  useFurigana: () => ({ furigana: null, isLoading: false, error: null }),
}));

// Mock Header to keep tests focused on RepeatMode behavior
vi.mock('../../components/Header/Header', () => ({
  Header: ({ title, icon }: any) => (
    <header data-testid="header">
      <span>{icon}</span>
      <h1>{title}</h1>
    </header>
  ),
}));

// Mock VoiceRecorder so tests can drive recordings without MediaRecorder.
// Clicking the stub button simulates a completed recording.
vi.mock('../../components/VoiceRecorder/VoiceRecorder', () => ({
  VoiceRecorder: ({ onRecordingComplete, mode }: any) => (
    <button
      data-testid="simulate-recording"
      data-mode={mode}
      onClick={() => onRecordingComplete(new Blob(['test-audio'], { type: 'audio/webm' }))}
    >
      Simulate Recording
    </button>
  ),
}));

const PHRASES = PRACTICE_PHRASES.japanese;

const mockResult = {
  target_text: PHRASES[0].text,
  transcription: 'おはようございます',
  score: 92,
  feedback: 'Great pronunciation!',
  text_with_furigana: '',
  errors: [],
};

describe('Repeat Flow Integration', () => {
  const mockFetch = vi.fn();

  // The RepeatMode flow hits POST /api/repeat-after-me twice with different bodies:
  //  - JSON body        → TTS audio generation (expects a blob back)
  //  - FormData body    → pronunciation check (expects a JSON result back)
  const mockFetchSuccess = () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.body instanceof FormData) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(mockResult),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        blob: () => Promise.resolve(new Blob(['audio-data'], { type: 'audio/mpeg' })),
      } as Response);
    });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    global.fetch = mockFetch;

    // jsdom does not implement these browser APIs
    (URL as any).createObjectURL = vi.fn(() => 'blob:mock-audio-url');
    (URL as any).revokeObjectURL = vi.fn();
    window.HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    window.HTMLMediaElement.prototype.pause = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should render header and first practice phrase', async () => {
    mockFetchSuccess();
    render(<RepeatMode />);

    expect(screen.getByTestId('header')).toHaveTextContent('Repeat After Me');
    await waitFor(() => {
      expect(screen.getByText(PHRASES[0].text)).toBeInTheDocument();
    });
  });

  it('should auto-fetch TTS audio for the first phrase on mount', async () => {
    mockFetchSuccess();
    render(<RepeatMode />);

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/repeat-after-me'),
        expect.objectContaining({ method: 'POST' }),
      );
    });

    const call = mockFetch.mock.calls.find(
      ([, init]: any[]) => typeof init?.body === 'string',
    );
    expect(call).toBeDefined();
    const body = JSON.parse(call![1].body as string);
    expect(body.target_text).toBe(PHRASES[0].text);
    expect(body.language).toBe('japanese');
  });

  it('should reuse cached audio instead of re-fetching when Listen is clicked again', async () => {
    mockFetchSuccess();
    render(<RepeatMode />);

    // Wait for auto-play fetch to complete
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: /listen|playing/i }));

    // Audio URL is cached — no second network call
    await waitFor(() => {
      const audioCalls = mockFetch.mock.calls.filter(
        ([, init]: any[]) => typeof init?.body === 'string',
      );
      expect(audioCalls).toHaveLength(1);
    });
  });

  it('should toggle translation visibility', async () => {
    mockFetchSuccess();
    render(<RepeatMode />);

    await screen.findByText(PHRASES[0].text);
    expect(screen.queryByText(/Good morning/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /show translation/i }));
    expect(screen.getByText(/Good morning/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /hide translation/i }));
    expect(screen.queryByText(/Good morning/)).not.toBeInTheDocument();
  });

  it('should toggle furigana button label', async () => {
    mockFetchSuccess();
    render(<RepeatMode />);

    const toggle = await screen.findByRole('button', { name: /hide furigana/i });
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: /show furigana/i })).toBeInTheDocument();
  });

  it('should update volume display when slider changes', async () => {
    mockFetchSuccess();
    render(<RepeatMode />);

    await screen.findByText(PHRASES[0].text);
    expect(screen.getByText('80%')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('slider'), { target: { value: '0.5' } });
    expect(screen.getByText('50%')).toBeInTheDocument();
  });

  it('should run full record → pronunciation-check flow and show result card', async () => {
    mockFetchSuccess();
    render(<RepeatMode />);

    await screen.findByText(PHRASES[0].text);
    fireEvent.click(screen.getByTestId('simulate-recording'));

    await waitFor(() => {
      expect(screen.getByText('92%')).toBeInTheDocument();
    });
    expect(screen.getByText('Great pronunciation!')).toBeInTheDocument();
    expect(screen.getByText(/expected:/i)).toBeInTheDocument();
    // Phrase appears in the display, the Expected row, and the Heard row
    expect(screen.getAllByText(PHRASES[0].text).length).toBeGreaterThanOrEqual(3);

    // The pronunciation check posts FormData with the recorded audio
    const checkCall = mockFetch.mock.calls.find(
      ([, init]: any[]) => init?.body instanceof FormData,
    );
    expect(checkCall).toBeDefined();
    const formData = checkCall![1].body as FormData;
    expect(formData.get('target_text')).toBe(PHRASES[0].text);
    expect(formData.get('language')).toBe('japanese');
    expect(formData.get('audio')).toBeInstanceOf(Blob);
  });

  it('should NOT show a result card when the pronunciation check fails', async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.body instanceof FormData) {
        return Promise.resolve({ ok: false, status: 500 } as Response);
      }
      return Promise.resolve({
        ok: true,
        blob: () => Promise.resolve(new Blob(['audio-data'])),
      } as Response);
    });

    render(<RepeatMode />);

    await screen.findByText(PHRASES[0].text);
    fireEvent.click(screen.getByTestId('simulate-recording'));

    // Give the failed check time to resolve; card must never appear
    await waitFor(() => {
      const checkCall = mockFetch.mock.calls.find(
        ([, init]: any[]) => init?.body instanceof FormData,
      );
      expect(checkCall).toBeDefined();
    });
    expect(screen.queryByText('92%')).not.toBeInTheDocument();
    // Phrase remains visible — the flow recovers gracefully
    expect(screen.getByText(PHRASES[0].text)).toBeInTheDocument();
  });

  it('should advance to the next phrase via Next button and re-fetch audio', async () => {
    mockFetchSuccess();
    render(<RepeatMode />);

    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: /next phrase/i }));

    await waitFor(() => {
      expect(screen.getByText(PHRASES[1].text)).toBeInTheDocument();
    });
    expect(screen.queryByText(PHRASES[0].text)).not.toBeInTheDocument();

    // New phrase triggers a new TTS fetch with the new text
    await waitFor(() => {
      const audioCalls = mockFetch.mock.calls.filter(
        ([, init]: any[]) => typeof init?.body === 'string',
      );
      expect(audioCalls).toHaveLength(2);
      expect(JSON.parse(audioCalls[1][1].body as string).target_text).toBe(PHRASES[1].text);
    });
  });

  it('should advance phrase via spacebar shortcut', async () => {
    mockFetchSuccess();
    render(<RepeatMode />);

    await screen.findByText(PHRASES[0].text);

    fireEvent.keyDown(window, { code: 'Space' });

    await waitFor(() => {
      expect(screen.getByText(PHRASES[1].text)).toBeInTheDocument();
    });
  });

  it('should wrap around to the first phrase after the last phrase', async () => {
    mockFetchSuccess();
    render(<RepeatMode />);

    await screen.findByText(PHRASES[0].text);

    // Walk through the entire phrase list
    for (let i = 1; i < PHRASES.length; i++) {
      fireEvent.click(screen.getByRole('button', { name: /next phrase/i }));
      await screen.findByText(PHRASES[i].text);
    }

    // One more Next wraps back to the start
    fireEvent.click(screen.getByRole('button', { name: /next phrase/i }));
    await waitFor(() => {
      expect(screen.getByText(PHRASES[0].text)).toBeInTheDocument();
    });
  });

  it('should recover gracefully when TTS audio fetch fails', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
    } as Response);

    render(<RepeatMode />);

    // Phrase still renders and controls stay usable
    await screen.findByText(PHRASES[0].text);
    expect(screen.getByRole('button', { name: /listen/i })).toBeEnabled();

    // Spacebar still works despite the failed fetch
    fireEvent.keyDown(window, { code: 'Space' });
    await screen.findByText(PHRASES[1].text);
  });
});
