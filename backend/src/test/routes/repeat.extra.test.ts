import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import express from 'express';

// Mock dependencies - must be before imports
vi.mock('../../services/elevenlabs/index.js', () => ({
  generateSpeech: vi.fn(),
  addFurigana: vi.fn(),
}));

vi.mock('../../services/whisper.js', () => ({
  transcribeAudioDirect: vi.fn(),
}));

vi.mock('../../config/index.js', () => ({
  appConfig: {
    password: 'test-password',
    audio: {
      storagePath: '/tmp/test-audio',
    },
  },
}));

vi.mock('fs/promises', () => ({
  readFile: vi.fn(),
}));

// Now import after mocks are set up
import repeatRoutes from '../../routes/repeat.js';
import { generateSpeech, addFurigana } from '../../services/elevenlabs/index.js';
import { transcribeAudioDirect } from '../../services/whisper.js';
import { readFile } from 'fs/promises';

const mockGenerateSpeech = generateSpeech as ReturnType<typeof vi.fn>;
const mockAddFurigana = addFurigana as ReturnType<typeof vi.fn>;
const mockTranscribeAudioDirect = transcribeAudioDirect as ReturnType<typeof vi.fn>;
const mockReadFile = readFile as ReturnType<typeof vi.fn>;

describe('Repeat Routes — extra coverage', () => {
  let app: express.Application;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    app = express();
    app.use(express.json());
    app.use('/', repeatRoutes);
    vi.clearAllMocks();
    mockAddFurigana.mockResolvedValue('<ruby>テスト<rt>てすと</rt></ruby>');
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    vi.clearAllMocks();
  });

  function postAudio(fields: Record<string, string>): request.Test {
    let req = request(app)
      .post('/')
      .set('x-password', 'test-password');
    for (const [key, value] of Object.entries(fields)) {
      req = req.field(key, value);
    }
    return req.attach('audio', Buffer.from('fake-audio'), 'test.mp3');
  }

  describe('TTS branch defaults and options', () => {
    it('should apply default language, gender, and voiceStyle when omitted', async () => {
      const mockAudioBuffer = Buffer.from('fake-mp3-data');
      mockGenerateSpeech.mockResolvedValue(mockAudioBuffer);

      const response = await request(app)
        .post('/')
        .set('x-password', 'test-password')
        .send({ target_text: 'こんにちは' })
        .expect(200);

      expect(response.headers['content-type']).toBe('audio/mpeg');
      expect(response.headers['x-target-text']).toBe(encodeURIComponent('こんにちは'));
      expect(response.headers['x-text-with-furigana']).toBe(
        encodeURIComponent('<ruby>テスト<rt>てすと</rt></ruby>')
      );
      expect(response.body).toEqual(mockAudioBuffer);
      expect(mockGenerateSpeech).toHaveBeenCalledTimes(1);
      expect(mockGenerateSpeech).toHaveBeenCalledWith({
        text: 'こんにちは',
        language: 'japanese',
        gender: 'female',
        voiceStyle: 'normal',
      });
      expect(mockAddFurigana).toHaveBeenCalledWith('こんにちは');
      expect(mockTranscribeAudioDirect).not.toHaveBeenCalled();
    });

    it('should pass explicit language, gender, and voiceStyle through to generateSpeech', async () => {
      mockGenerateSpeech.mockResolvedValue(Buffer.from('italian-tts'));

      await request(app)
        .post('/')
        .set('x-password', 'test-password')
        .send({
          target_text: 'Buongiorno',
          language: 'italian',
          gender: 'male',
          voiceStyle: 'whisper',
        })
        .expect(200);

      expect(mockGenerateSpeech).toHaveBeenCalledWith({
        text: 'Buongiorno',
        language: 'italian',
        gender: 'male',
        voiceStyle: 'whisper',
      });
    });
  });

  describe('fixJapaneseTranscription', () => {
    beforeEach(() => {
      mockReadFile.mockResolvedValue(Buffer.from('audio-bytes'));
    });

    it('should replace whole-word "hen" and "kon" with "inu" and "neko" when target has 犬 and 猫', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('hen to kon');

      const response = await postAudio({
        target_text: '犬と猫',
        language: 'japanese',
      }).expect(200);

      expect(response.body.transcription).toBe('inu to neko');
      expect(mockTranscribeAudioDirect).toHaveBeenCalledWith(
        expect.any(Buffer),
        'ja'
      );
    });

    it('should replace whole-word "gen" with "inu" when target contains 犬', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('gen to kon');

      const response = await postAudio({
        target_text: '犬と猫',
        language: 'japanese',
      }).expect(200);

      expect(response.body.transcription).toBe('inu to neko');
    });

    it('should not replace "hen", "gen", or "kon" when embedded inside larger words', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('hengen to konnichiwa');

      const response = await postAudio({
        target_text: '犬と猫',
        language: 'japanese',
      }).expect(200);

      expect(response.body.transcription).toBe('hengen to konnichiwa');
    });

    it('should leave romaji unchanged when target does not contain 犬 or 猫 kanji', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('hen to kon');

      const response = await postAudio({
        target_text: 'いぬとねこ',
        language: 'japanese',
      }).expect(200);

      expect(response.body.transcription).toBe('hen to kon');
    });

    it('should skip Japanese fixes and use Whisper language "it" for Italian', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('hen to kon');

      const response = await postAudio({
        target_text: '犬と猫',
        language: 'italian',
      }).expect(200);

      expect(response.body.transcription).toBe('hen to kon');
      expect(mockTranscribeAudioDirect).toHaveBeenCalledWith(
        expect.any(Buffer),
        'it'
      );
    });

    it('should default omitted language to Whisper "it" and skip Japanese fixes (current behavior)', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('hen to kon');

      const response = await postAudio({
        target_text: '犬と猫',
      }).expect(200);

      expect(response.body.transcription).toBe('hen to kon');
      expect(mockTranscribeAudioDirect).toHaveBeenCalledWith(
        expect.any(Buffer),
        'it'
      );
    });
  });

  describe('findDifferences structural checks', () => {
    beforeEach(() => {
      mockReadFile.mockResolvedValue(Buffer.from('audio-bytes'));
    });

    it('should detect missing い in ~ています progressive form', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('待ってます');

      const response = await postAudio({
        target_text: '待っています',
        language: 'japanese',
      }).expect(200);

      expect(response.body.errors).toEqual([
        'Missing い in ~ています (progressive form)',
      ]);
    });

    it('should detect both missing progressive い and missing polite ending ~ます', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('待っていま');

      const response = await postAudio({
        target_text: '待っています',
        language: 'japanese',
      }).expect(200);

      expect(response.body.errors).toEqual([
        'Missing い in ~ています (progressive form)',
        'Missing polite ending ~ます',
      ]);
    });

    it('should detect missing polite ending ~ます', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('本を読みま');

      const response = await postAudio({
        target_text: '本を読みます',
        language: 'japanese',
      }).expect(200);

      expect(response.body.errors).toEqual(['Missing polite ending ~ます']);
    });

    it('should detect missing topic particle は (wa)', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('私学生です');

      const response = await postAudio({
        target_text: '私は学生です',
        language: 'japanese',
      }).expect(200);

      expect(response.body.errors).toEqual(['Missing topic particle は (wa)']);
    });

    it('should detect missing object particle を (wo)', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('本読みます');

      const response = await postAudio({
        target_text: '本を読みます',
        language: 'japanese',
      }).expect(200);

      expect(response.body.errors).toEqual(['Missing object particle を (wo)']);
    });

    it('should detect missing particle に (ni)', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('学校行きます');

      const response = await postAudio({
        target_text: '学校に行きます',
        language: 'japanese',
      }).expect(200);

      expect(response.body.errors).toEqual(['Missing particle に (ni)']);
    });

    it('should detect missing subject particle が (ga)', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('猫好きです');

      const response = await postAudio({
        target_text: '猫が好きです',
        language: 'japanese',
      }).expect(200);

      expect(response.body.errors).toEqual(['Missing subject particle が (ga)']);
    });

    it('should report significant length difference alongside missing forms', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('待って');

      const response = await postAudio({
        target_text: '待っています',
        language: 'japanese',
      }).expect(200);

      expect(response.body.errors).toEqual([
        'Missing い in ~ています (progressive form)',
        'Missing polite ending ~ます',
        'Sentence length differs significantly',
      ]);
    });

    it('should report significant length difference alone when no particles/forms are missing', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('あいう');

      const response = await postAudio({
        target_text: 'あいうえおかきくけこ',
        language: 'japanese',
      }).expect(200);

      expect(response.body.errors).toEqual([
        'Sentence length differs significantly',
      ]);
    });

    it('should fall back to minor pronunciation differences when all structural checks pass', async () => {
      mockTranscribeAudioDirect.mockResolvedValue('さよなら');

      const response = await postAudio({
        target_text: 'さようなら',
        language: 'japanese',
      }).expect(200);

      expect(response.body.errors).toEqual(['Minor pronunciation differences']);
    });

    it('should pass raw transcription to findDifferences (ignores romaji fixes and misses でいます targets)', async () => {
      mockTranscribeAudioDirect.mockResolvedValueOnce('hen to kon');

      const romajiResponse = await postAudio({
        target_text: '犬と猫',
        language: 'japanese',
      }).expect(200);

      expect(romajiResponse.body.transcription).toBe('inu to neko');
      expect(romajiResponse.body.score).toBeLessThan(100);
      // Raw 'hentokon' (8 chars) vs '犬と猫' (3 chars) triggers length check,
      // proving findDifferences sees raw Whisper output rather than fixed text.
      expect(romajiResponse.body.errors).toEqual([
        'Sentence length differs significantly',
      ]);

      mockTranscribeAudioDirect.mockResolvedValueOnce('本を読んでます');

      const deimasuResponse = await postAudio({
        target_text: '本を読んでいます',
        language: 'japanese',
      }).expect(200);

      expect(deimasuResponse.body.errors).toEqual([
        'Minor pronunciation differences',
      ]);
    });
  });

  describe('scoring and feedback tiers', () => {
    beforeEach(() => {
      mockReadFile.mockResolvedValue(Buffer.from('audio-bytes'));
    });

    it.each([
      ['あいうえおかきく', 88, 'Excellent! Almost perfect 👏'],
      ['あいうえおかき', 77, 'Very good! 👍'],
      ['あいうえお', 55, 'Good try! Keep practicing 💪'],
      ['あいう', 33, 'Getting there! Try again 🎯'],
      ['あ', 11, 'Keep practicing! Listen and repeat 🎤'],
    ])(
      'should score heard "%s" against 10-char target with boosted score and matching feedback',
      async (heard, expectedScore, expectedFeedback) => {
        mockTranscribeAudioDirect.mockResolvedValue(heard);

        const response = await postAudio({
          target_text: 'あいうえおかきくけこ',
          language: 'japanese',
        }).expect(200);

        expect(response.body.score).toBe(expectedScore);
        expect(response.body.feedback).toBe(expectedFeedback);
      }
    );

    it('should cap boosted score at 100 without awarding Perfect feedback when transcription is imperfect', async () => {
      mockTranscribeAudioDirect.mockResolvedValueOnce('あいうえおかきくけこ');

      const cappedResponse = await postAudio({
        target_text: 'あいうえおかきくけこさ',
        language: 'japanese',
      }).expect(200);

      expect(cappedResponse.body.score).toBe(100);
      expect(cappedResponse.body.feedback).toBe('Excellent! Almost perfect 👏');
      expect(cappedResponse.body.errors).toEqual([
        'Minor pronunciation differences',
      ]);

      mockTranscribeAudioDirect.mockResolvedValueOnce('今日はいい天気です');

      const nearPerfectResponse = await postAudio({
        target_text: '今日はいい天気ですね',
        language: 'japanese',
      }).expect(200);

      expect(nearPerfectResponse.body.score).toBe(99);
      expect(nearPerfectResponse.body.feedback).toBe(
        'Excellent! Almost perfect 👏'
      );
    });

    it('should treat null transcription as no audio detected', async () => {
      mockTranscribeAudioDirect.mockResolvedValue(null);

      const response = await postAudio({
        target_text: 'こんにちは',
        language: 'japanese',
      }).expect(200);

      expect(response.body).toMatchObject({
        target_text: 'こんにちは',
        transcription: '',
        score: 0,
        feedback: 'Could not hear you. Try again! 🎤',
        errors: ['No audio detected'],
      });
    });
  });

  describe('error handling (500 paths)', () => {
    it('should return 500 when addFurigana rejects in TTS branch', async () => {
      mockGenerateSpeech.mockResolvedValue(Buffer.from('audio'));
      mockAddFurigana.mockRejectedValue(new Error('Furigana service down'));

      const response = await request(app)
        .post('/')
        .set('x-password', 'test-password')
        .send({ target_text: 'こんにちは' })
        .expect(500);

      expect(response.body).toEqual({
        error: 'Failed to process pronunciation check',
      });
    });

    it('should return 500 when reading the uploaded audio file fails', async () => {
      mockReadFile.mockRejectedValue(new Error('ENOENT: missing audio'));

      const response = await postAudio({
        target_text: 'こんにちは',
        language: 'japanese',
      }).expect(500);

      expect(response.body).toEqual({
        error: 'Failed to process pronunciation check',
      });
      expect(mockTranscribeAudioDirect).not.toHaveBeenCalled();
    });

    it('should return 500 when Whisper transcription rejects', async () => {
      mockReadFile.mockResolvedValue(Buffer.from('audio-bytes'));
      mockTranscribeAudioDirect.mockRejectedValue(new Error('Whisper API error'));

      const response = await postAudio({
        target_text: 'こんにちは',
        language: 'japanese',
      }).expect(500);

      expect(response.body).toEqual({
        error: 'Failed to process pronunciation check',
      });
    });

    it('should return 500 when addFurigana rejects in audio pronunciation branch', async () => {
      mockReadFile.mockResolvedValue(Buffer.from('audio-bytes'));
      mockTranscribeAudioDirect.mockResolvedValue('こんにちは');
      mockAddFurigana.mockRejectedValue(new Error('Furigana lookup failed'));

      const response = await postAudio({
        target_text: 'こんにちは',
        language: 'japanese',
      }).expect(500);

      expect(response.body).toEqual({
        error: 'Failed to process pronunciation check',
      });
    });
  });
});
