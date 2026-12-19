import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { join } from 'path';
import { existsSync, readFileSync } from 'fs';

// Mock dependencies - must be before imports
vi.mock('../../db/pool.js', () => ({
  pool: {
    query: vi.fn(),
  },
}));

vi.mock('../../services/lessons.js', () => ({
  getLesson: vi.fn(),
  getLessonIndex: vi.fn(),
  getRecentLessons: vi.fn(),
  getLessonSystemPrompt: vi.fn(),
}));

vi.mock('../../config/index.js', () => ({
  appConfig: {
    password: 'test-password',
  },
}));

// Never touch the real iCloud Obsidian vault during tests.
vi.mock('fs', () => ({
  existsSync: vi.fn(),
  readFileSync: vi.fn(),
}));

vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>();
  return {
    ...actual,
    homedir: vi.fn(() => '/mock-home'),
  };
});

// Now import after mocks are set up
import lessonRoutes from '../../routes/lessons.js';
import { pool } from '../../db/pool.js';
import { getLesson, getLessonSystemPrompt } from '../../services/lessons.js';

const mockQuery = pool.query as ReturnType<typeof vi.fn>;
const mockGetLesson = getLesson as ReturnType<typeof vi.fn>;
const mockGetLessonSystemPrompt = getLessonSystemPrompt as ReturnType<typeof vi.fn>;
const mockExistsSync = vi.mocked(existsSync);
const mockReadFileSync = vi.mocked(readFileSync);

describe('Lessons Routes — extra coverage', () => {
  let app: express.Application;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    app = express();
    app.use(express.json());
    app.use('/', lessonRoutes);
    vi.clearAllMocks();
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    vi.clearAllMocks();
  });

  describe('GET /:id/vocabulary-with-sources', () => {
    it('should map word.jp || word.word to otherLessons and skip source lookup when text is missing', async () => {
      const vocabulary = [
        { jp: '猫', word: 'cat', meaning: 'cat' },
        { word: '犬', meaning: 'dog' },
        { meaning: 'no jp or word' },
      ];
      const catSources = [{ id: '2026-01-10', title: 'Animals 1', date: '2026-01-10' }];
      const dogSources = [{ id: '2026-02-01', title: 'Pets', date: '2026-02-01' }];

      mockQuery
        .mockResolvedValueOnce({ rows: [{ vocabulary }] })
        .mockResolvedValueOnce({ rows: catSources })
        .mockResolvedValueOnce({ rows: dogSources });

      const response = await request(app)
        .get('/2026-03-16/vocabulary-with-sources')
        .set('x-password', 'test-password')
        .expect(200);

      expect(response.body).toEqual({
        lessonId: '2026-03-16',
        vocabulary: [
          { jp: '猫', word: 'cat', meaning: 'cat', otherLessons: catSources },
          { word: '犬', meaning: 'dog', otherLessons: dogSources },
          { meaning: 'no jp or word', otherLessons: [] },
        ],
      });

      // 1 initial query + 2 source queries (word without jp/word skips lookup)
      expect(mockQuery).toHaveBeenCalledTimes(3);
      expect(mockQuery.mock.calls[0][1]).toEqual(['2026-03-16']);
      expect(mockQuery.mock.calls[1][1]).toEqual(['2026-03-16', '猫']);
      expect(mockQuery.mock.calls[2][1]).toEqual(['2026-03-16', '犬']);
      expect(mockQuery.mock.calls[1][0]).toContain('LIMIT 5');
    });

    it('should default null vocabulary to an empty array without querying sources', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [{ vocabulary: null }] });

      const response = await request(app)
        .get('/2026-03-16/vocabulary-with-sources')
        .set('x-password', 'test-password')
        .expect(200);

      expect(response.body).toEqual({
        lessonId: '2026-03-16',
        vocabulary: [],
      });
      expect(mockQuery).toHaveBeenCalledTimes(1);
    });

    it('should return 404 when the lesson does not exist', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });

      const response = await request(app)
        .get('/2026-99-99/vocabulary-with-sources')
        .set('x-password', 'test-password')
        .expect(404);

      expect(response.body).toEqual({ error: 'Lesson not found' });
      expect(mockQuery).toHaveBeenCalledTimes(1);
    });

    it('should return 500 when the initial lesson query fails', async () => {
      mockQuery.mockRejectedValueOnce(new Error('DB connection lost'));

      const response = await request(app)
        .get('/2026-03-16/vocabulary-with-sources')
        .set('x-password', 'test-password')
        .expect(500);

      expect(response.body).toEqual({ error: 'Failed to fetch vocabulary' });
    });

    it('should return 500 when fetching otherLessons sources fails', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ vocabulary: [{ jp: '猫' }] }] })
        .mockRejectedValueOnce(new Error('Source query failed'));

      const response = await request(app)
        .get('/2026-03-16/vocabulary-with-sources')
        .set('x-password', 'test-password')
        .expect(500);

      expect(response.body).toEqual({ error: 'Failed to fetch vocabulary' });
    });

    it('should return 401 when unauthorized', async () => {
      const response = await request(app)
        .get('/2026-03-16/vocabulary-with-sources')
        .expect(401);

      expect(response.body).toEqual({ error: 'Unauthorized' });
      expect(mockQuery).not.toHaveBeenCalled();
    });
  });

  describe('GET /:id/unique-vocabulary', () => {
    it('should filter out earlier words by jp || word and drop entries without text', async () => {
      const uniqueJp = { jp: '新しい', word: 'new' };
      const uniqueWordOnly = { word: 'word-only', meaning: 'stored under word' };

      mockQuery.mockResolvedValueOnce({
        rows: [
          {
            target_vocab: [
              uniqueJp,
              { jp: '古い', word: 'old' },
              uniqueWordOnly,
              { meaning: 'missing jp and word' },
            ],
            earlier_words: ['古い', '別の言葉'],
          },
        ],
      });

      const response = await request(app)
        .get('/2026-03-16/unique-vocabulary')
        .set('x-password', 'test-password')
        .expect(200);

      expect(response.body).toEqual({
        lessonId: '2026-03-16',
        totalVocab: 4,
        uniqueVocab: 2,
        vocabulary: [uniqueJp, uniqueWordOnly],
      });
      expect(mockQuery).toHaveBeenCalledTimes(1);
      expect(mockQuery.mock.calls[0][1]).toEqual(['2026-03-16']);
      expect(mockQuery.mock.calls[0][0]).toContain('WITH target_lesson');
    });

    it('should treat null earlier_words as an empty set', async () => {
      const vocab = [{ jp: '猫' }];
      mockQuery.mockResolvedValueOnce({
        rows: [{ target_vocab: vocab, earlier_words: null }],
      });

      const response = await request(app)
        .get('/2026-03-16/unique-vocabulary')
        .set('x-password', 'test-password')
        .expect(200);

      expect(response.body).toEqual({
        lessonId: '2026-03-16',
        totalVocab: 1,
        uniqueVocab: 1,
        vocabulary: vocab,
      });
    });

    it('should treat null target_vocab and null earlier_words as empty arrays', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ target_vocab: null, earlier_words: null }],
      });

      const response = await request(app)
        .get('/2026-03-16/unique-vocabulary')
        .set('x-password', 'test-password')
        .expect(200);

      expect(response.body).toEqual({
        lessonId: '2026-03-16',
        totalVocab: 0,
        uniqueVocab: 0,
        vocabulary: [],
      });
    });

    // QUIRK LOCK-IN (do not "fix" in Job 2): the CTE outer SELECT always returns
    // exactly 1 row even for a nonexistent lesson ({ target_vocab: null, earlier_words: null }),
    // so missing lessons currently return 200 with zero counts instead of 404.
    // Also, earlier_words only extracts v->>'jp', so earlier entries stored only
    // under `word` are not excluded by SQL.
    it('should return 200 with zero counts for a nonexistent lesson (CTE single-row quirk)', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ target_vocab: null, earlier_words: null }],
      });

      const response = await request(app)
        .get('/nonexistent-lesson/unique-vocabulary')
        .set('x-password', 'test-password')
        .expect(200);

      expect(response.body).toEqual({
        lessonId: 'nonexistent-lesson',
        totalVocab: 0,
        uniqueVocab: 0,
        vocabulary: [],
      });
    });

    it('should return 404 when the query returns zero rows', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [] });

      const response = await request(app)
        .get('/2026-99-99/unique-vocabulary')
        .set('x-password', 'test-password')
        .expect(404);

      expect(response.body).toEqual({ error: 'Lesson not found' });
    });

    it('should return 500 when the database query fails', async () => {
      mockQuery.mockRejectedValueOnce(new Error('CTE failed'));

      const response = await request(app)
        .get('/2026-03-16/unique-vocabulary')
        .set('x-password', 'test-password')
        .expect(500);

      expect(response.body).toEqual({ error: 'Failed to fetch unique vocabulary' });
    });
  });

  describe('GET /:id/transcription', () => {
    const expectedPath = join(
      '/mock-home',
      'Library/Mobile Documents/iCloud~md~obsidian/Documents/Main/Skills/Japanese/Transcriptions',
      'Lesson-2026-03-16-Transcription.md'
    );

    it('should read and return transcription content from the Obsidian vault path', async () => {
      const content = '# Lesson 2026-03-16 Transcription\n[00:01] こんにちは';
      mockExistsSync.mockReturnValue(true);
      mockReadFileSync.mockReturnValue(content);

      const response = await request(app)
        .get('/2026-03-16/transcription')
        .set('x-password', 'test-password')
        .expect(200);

      expect(response.body).toEqual({ content });
      expect(mockExistsSync).toHaveBeenCalledTimes(1);
      expect(mockExistsSync).toHaveBeenCalledWith(expectedPath);
      expect(mockReadFileSync).toHaveBeenCalledTimes(1);
      expect(mockReadFileSync).toHaveBeenCalledWith(expectedPath, 'utf-8');
    });

    it('should return 404 without reading the file when transcription does not exist', async () => {
      mockExistsSync.mockReturnValue(false);

      const response = await request(app)
        .get('/2026-03-16/transcription')
        .set('x-password', 'test-password')
        .expect(404);

      expect(response.body).toEqual({ error: 'Transcription not found' });
      expect(mockExistsSync).toHaveBeenCalledWith(expectedPath);
      expect(mockReadFileSync).not.toHaveBeenCalled();
    });

    it('should return 500 when readFileSync throws', async () => {
      mockExistsSync.mockReturnValue(true);
      mockReadFileSync.mockImplementation(() => {
        throw new Error('EACCES: permission denied');
      });

      const response = await request(app)
        .get('/2026-03-16/transcription')
        .set('x-password', 'test-password')
        .expect(500);

      expect(response.body).toEqual({ error: 'Failed to fetch transcription' });
    });

    it('should return 500 when existsSync throws', async () => {
      mockExistsSync.mockImplementation(() => {
        throw new Error('Filesystem failure');
      });

      const response = await request(app)
        .get('/2026-03-16/transcription')
        .set('x-password', 'test-password')
        .expect(500);

      expect(response.body).toEqual({ error: 'Failed to fetch transcription' });
      expect(mockReadFileSync).not.toHaveBeenCalled();
    });
  });

  describe('POST /:id/start', () => {
    const mockLesson = {
      id: '2026-03-16',
      title: 'Test Lesson',
      date: '2026-03-16',
      topics: ['topic1'],
      vocabulary: [{ jp: '猫' }, { jp: '犬' }],
      grammar: [{ pattern: '〜です' }],
    };

    it('should skip session UPDATE query when session_id is omitted', async () => {
      mockGetLesson.mockResolvedValueOnce(mockLesson);
      mockGetLessonSystemPrompt.mockReturnValueOnce('Custom system prompt');

      const response = await request(app)
        .post('/2026-03-16/start')
        .set('x-password', 'test-password')
        .send({ relaxed: false, simpleMode: true })
        .expect(200);

      expect(response.body).toEqual({
        lesson: {
          id: '2026-03-16',
          title: 'Test Lesson',
          date: '2026-03-16',
          topics: ['topic1'],
        },
        system_prompt: 'Custom system prompt',
        vocabulary_count: 2,
        grammar_count: 1,
      });
      expect(mockGetLesson).toHaveBeenCalledWith('2026-03-16');
      expect(mockGetLessonSystemPrompt).toHaveBeenCalledWith(mockLesson, false, true);
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('should return 500 when getLesson rejects', async () => {
      mockGetLesson.mockRejectedValueOnce(new Error('Database unavailable'));

      const response = await request(app)
        .post('/2026-03-16/start')
        .set('x-password', 'test-password')
        .send({ session_id: 'session-1' })
        .expect(500);

      expect(response.body).toEqual({ error: 'Failed to start lesson' });
      expect(mockQuery).not.toHaveBeenCalled();
    });

    it('should return 500 when the session UPDATE query rejects', async () => {
      mockGetLesson.mockResolvedValueOnce(mockLesson);
      mockGetLessonSystemPrompt.mockReturnValueOnce('System prompt');
      mockQuery.mockRejectedValueOnce(new Error('Session update failed'));

      const response = await request(app)
        .post('/2026-03-16/start')
        .set('x-password', 'test-password')
        .send({ session_id: 'session-1' })
        .expect(500);

      expect(response.body).toEqual({ error: 'Failed to start lesson' });
      expect(mockQuery).toHaveBeenCalledTimes(1);
      expect(mockQuery.mock.calls[0][1]).toEqual(['System prompt', '2026-03-16', 'session-1']);
    });
  });
});
