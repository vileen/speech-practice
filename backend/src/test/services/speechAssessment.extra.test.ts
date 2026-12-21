import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Hoisted mutable config so individual tests can simulate a missing OpenAI API key
const mockConfig = vi.hoisted(() => ({
  appConfig: {
    apiKeys: {
      openai: 'test-api-key' as string | undefined,
    },
  },
}));

vi.mock('../../config/index.js', () => mockConfig);

import { transcribeAudio, comparePronunciation } from '../../services/speechAssessment.js';

describe('speechAssessment service — extra coverage', () => {
  beforeEach(() => {
    mockConfig.appConfig.apiKeys.openai = 'test-api-key';
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('transcribeAudio', () => {
    it('should throw when OpenAI API key is empty without calling fetch', async () => {
      mockConfig.appConfig.apiKeys.openai = '';
      const mockFetch = vi.fn();
      vi.stubGlobal('fetch', mockFetch);

      await expect(transcribeAudio(Buffer.from('audio'))).rejects.toThrow(
        'OpenAI API key not configured'
      );
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should throw when OpenAI API key is undefined without calling fetch', async () => {
      mockConfig.appConfig.apiKeys.openai = undefined;
      const mockFetch = vi.fn();
      vi.stubGlobal('fetch', mockFetch);

      await expect(transcribeAudio(Buffer.from('audio'))).rejects.toThrow(
        'OpenAI API key not configured'
      );
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('should transcribe audio via Whisper API and trim the returned text', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ text: '  こんにちは  ' }),
      });
      vi.stubGlobal('fetch', mockFetch);

      const result = await transcribeAudio(Buffer.from('fake-audio'));

      expect(result).toBe('こんにちは');
      expect(mockFetch).toHaveBeenCalledTimes(1);

      const [url, options] = mockFetch.mock.calls[0] as [
        string,
        { method: string; headers: Record<string, string>; body: FormData },
      ];
      expect(url).toBe('https://api.openai.com/v1/audio/transcriptions');
      expect(options.method).toBe('POST');
      expect(options.headers).toEqual({ Authorization: 'Bearer test-api-key' });
      expect(options.body).toBeInstanceOf(FormData);

      const formData = options.body;
      expect(formData.get('model')).toBe('whisper-1');
      expect(formData.get('language')).toBe('ja');

      const file = formData.get('file') as File;
      expect(file).toBeInstanceOf(File);
      expect(file.name).toBe('audio.webm');
      expect(file.type).toBe('audio/webm');
      expect(await file.text()).toBe('fake-audio');
    });

    it('should preserve raw binary audio bytes in the multipart file upload', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ text: 'テスト' }),
      });
      vi.stubGlobal('fetch', mockFetch);

      const binaryAudio = Buffer.from([0x00, 0xff, 0x80, 0x41, 0x0a]);
      const result = await transcribeAudio(binaryAudio);

      expect(result).toBe('テスト');
      const [, options] = mockFetch.mock.calls[0] as [
        string,
        { body: FormData },
      ];
      const file = options.body.get('file') as File;
      const uploadedBytes = Buffer.from(await file.arrayBuffer());
      expect(uploadedBytes.equals(binaryAudio)).toBe(true);
    });

    it('should return an empty string when Whisper returns only whitespace', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ text: '   \n\t  ' }),
      });
      vi.stubGlobal('fetch', mockFetch);

      await expect(transcribeAudio(Buffer.from('silence'))).resolves.toBe('');
    });

    it('should throw a descriptive error when Whisper API returns a non-OK response', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        text: async () => 'Invalid API key',
      });
      vi.stubGlobal('fetch', mockFetch);

      await expect(transcribeAudio(Buffer.from('audio'))).rejects.toThrow(
        'Whisper API error: 401 - Invalid API key'
      );
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should include server error details when Whisper API returns 500', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => 'Internal server error',
      });
      vi.stubGlobal('fetch', mockFetch);

      await expect(transcribeAudio(Buffer.from('audio'))).rejects.toThrow(
        'Whisper API error: 500 - Internal server error'
      );
    });

    it('should propagate network errors when fetch rejects', async () => {
      const mockFetch = vi.fn().mockRejectedValue(new Error('network down'));
      vi.stubGlobal('fetch', mockFetch);

      await expect(transcribeAudio(Buffer.from('audio'))).rejects.toThrow('network down');
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('comparePronunciation — trailing insertions', () => {
    it('should report a trailing extra English word as an insertion at the end position', () => {
      const result = comparePronunciation('hello world extra', 'hello world');

      expect(result).toEqual({
        transcript: 'hello world extra',
        accuracyScore: 65,
        expected: 'hello world',
        expectedRomaji: undefined,
        feedback: {
          overall: 'Good attempt! There are some areas to improve.',
          errors: [
            { type: 'insertion', expected: '', actual: 'extra', position: 2 },
          ],
          suggestions: ['Try to match the exact phrase without adding extra words.'],
        },
      });
    });

    it('should report a trailing extra Japanese word as an insertion', () => {
      const result = comparePronunciation('こんにちは 元気です ね', 'こんにちは 元気です');

      expect(result.accuracyScore).toBe(83);
      expect(result.feedback.overall).toBe('Great job! Your pronunciation is very good.');
      expect(result.feedback.errors).toEqual([
        { type: 'insertion', expected: '', actual: 'ね', position: 2 },
      ]);
      expect(result.feedback.suggestions).toEqual([
        'Try to match the exact phrase without adding extra words.',
      ]);
    });

    it('should report each trailing extra word without advancing position (current behavior)', () => {
      const result = comparePronunciation('hello world a b', 'hello world');

      expect(result.accuracyScore).toBe(73);
      expect(result.feedback.errors).toEqual([
        { type: 'insertion', expected: '', actual: 'a', position: 2 },
        { type: 'insertion', expected: '', actual: 'b', position: 2 },
      ]);
      expect(result.feedback.suggestions).toEqual([
        'Try to match the exact phrase without adding extra words.',
      ]);
    });

    it('should distinguish trailing insertion from mid-phrase misalignment', () => {
      const result = comparePronunciation('hello extra world', 'hello world');

      expect(result.accuracyScore).toBe(65);
      expect(result.feedback.errors).toEqual([
        { type: 'insertion', expected: '', actual: 'extra', position: 1 },
      ]);
      expect(result.feedback.suggestions).toEqual([
        'Try to match the exact phrase without adding extra words.',
      ]);
    });

    it('should handle non-empty actual against empty expected (current split behavior)', () => {
      const result = comparePronunciation('hello', '');

      expect(result.accuracyScore).toBe(0);
      expect(result.feedback.overall).toBe('Try again! Listen to the native audio and practice slowly.');
      expect(result.feedback.errors).toEqual([
        { type: 'insertion', expected: '', actual: 'hello', position: 0 },
        { type: 'omission', expected: '', actual: '', position: 0 },
      ]);
      expect(result.feedback.suggestions).toEqual([
        'Pay attention to words you may have skipped.',
        'Try to match the exact phrase without adding extra words.',
        'Try breaking the phrase into smaller parts and practice each one.',
      ]);
    });
  });
});
