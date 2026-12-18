import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFile, writeFile } from 'fs/promises';
import { existsSync } from 'fs';
import kuromoji from 'kuromoji';

// Keep real fs methods intact for Kuromoji's NodeDictionaryLoader, only stub existsSync.
vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>();
  return {
    ...actual,
    existsSync: vi.fn(),
  };
});

// Never touch ./data/furigana-cache.json on disk.
vi.mock('fs/promises', () => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
}));

type SignalHandler = (...args: any[]) => any;

describe('elevenlabs service — furigana (Kuromoji + Jisho + cache)', () => {
  const signalHandlers: Record<string, SignalHandler> = {};
  const realProcessOn = process.on.bind(process);
  let fetchMock: ReturnType<typeof vi.fn>;

  const loadService = async () => {
    vi.resetModules();
    return import('../../services/elevenlabs.js');
  };

  const jishoResponse = (data: unknown, status = 200, ok = true) => ({
    ok,
    status,
    json: vi.fn().mockResolvedValue(data),
  });

  const mockKuromojiTokens = (tokenize: (text: string) => any[]) => {
    return vi.spyOn(kuromoji, 'builder').mockImplementation(
      () =>
        ({
          build: (cb: (err: any, tokenizer: any) => void) => {
            cb(null, { tokenize });
          },
        }) as any
    );
  };

  const mockKuromojiBuilderError = (error: Error) => {
    return vi.spyOn(kuromoji, 'builder').mockImplementation(
      () =>
        ({
          build: (cb: (err: any, tokenizer: any) => void) => {
            cb(error, null);
          },
        }) as any
    );
  };

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();

    // Fake only interval timers by default so module-level setInterval never leaks
    // across vi.resetModules() imports, while keeping real setTimeout / fs / zlib async behavior.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });

    vi.mocked(existsSync).mockReturnValue(false);
    vi.mocked(readFile).mockResolvedValue('{}');
    vi.mocked(writeFile).mockResolvedValue(undefined);

    // Capture SIGINT/SIGTERM handlers instead of leaking process listeners on every re-import.
    vi.spyOn(process, 'on').mockImplementation(((event: string | symbol, listener: SignalHandler) => {
      if (event === 'SIGINT' || event === 'SIGTERM') {
        signalHandlers[event] = listener;
        return process;
      }
      return realProcessOn(event, listener);
    }) as any);

    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('addFurigana() — Kuromoji primary path (real dictionary)', () => {
    it('annotates kanji with hiragana ruby without calling Jisho when all kanji are covered', async () => {
      const { addFurigana } = await loadService();

      const result = await addFurigana('日本語');

      expect(result).toBe('<ruby>日本語<rt>にほんご</rt></ruby>');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('annotates inflected and mixed sentences via Kuromoji alone', async () => {
      const { addFurigana } = await loadService();

      const result = await addFurigana('今日はいい天気です');

      expect(result).toBe(
        '<ruby>今日<rt>きょう</rt></ruby>はいい<ruby>天気<rt>てんき</rt></ruby>です'
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns hiragana-only and empty strings unchanged without fetching Jisho', async () => {
      const { addFurigana } = await loadService();

      expect(await addFurigana('こんにちは')).toBe('こんにちは');
      expect(await addFurigana('')).toBe('');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('annotates multiple kanji words and repeated occurrences without duplicate or nested ruby', async () => {
      const { addFurigana } = await loadService();

      const result = await addFurigana('日本語と英語、日本語');

      expect(result).toBe(
        '<ruby>日本語<rt>にほんご</rt></ruby>と<ruby>英語<rt>えいご</rt></ruby>、<ruby>日本語<rt>にほんご</rt></ruby>'
      );
      expect(result).not.toContain('<ruby><ruby>');
      expect(result.match(/<ruby>/g)).toHaveLength(3);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('addFurigana() — blank placeholder (＿＿) regressions', () => {
    it('preprocesses 寒＿＿ so Kuromoji reads 寒い as さむい and strips temp okurigana', async () => {
      const { addFurigana } = await loadService();

      const result = await addFurigana('寒＿＿');

      expect(result).toBe('<ruby>寒<rt>さむ</rt></ruby>＿＿');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('restores ＿＿ when temp okurigana is tokenized separately as non-kanji (大＿＿い)', async () => {
      const { addFurigana } = await loadService();

      const result = await addFurigana('大＿＿い');

      expect(result).toBe('<ruby>大<rt>だい</rt></ruby>＿＿い');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('handles a single blank at the start, middle, or end of a sentence', async () => {
      const { addFurigana } = await loadService();

      expect(await addFurigana('寒＿＿です')).toBe('<ruby>寒<rt>さむ</rt></ruby>＿＿です');
      expect(await addFurigana('今日は寒＿＿')).toBe(
        '<ruby>今日<rt>きょう</rt></ruby>は<ruby>寒<rt>さむ</rt></ruby>＿＿'
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('documents current multiple-blank offset bug (tempPos double-subtracts offset)', async () => {
      // KNOWN SOURCE BUG (elevenlabs.ts ~50): `pos` is found on the already-mutated
      // `modifiedText`, so `tempPos: originalPos + offset` subtracts the offset twice for
      // every 2nd+ blank. Later blanks never match their token, and post-processing
      // (`result.indexOf('い', bi.tempPos - 5)` with negative start) clobbers 'い' inside
      // kanji surfaces or <rt> readings.
      // Do not fix in Job 2; flagged in .daily-maintenance-plan.json for a future source fix.
      const { addFurigana } = await loadService();

      expect(await addFurigana('寒＿＿と寒＿＿')).toBe(
        '<ruby>寒<rt>さむ</rt></ruby>＿＿と<ruby>寒＿＿<rt>さむい</rt></ruby>'
      );
      expect(await addFurigana('寒＿＿と大＿＿い')).toBe(
        '<ruby>寒<rt>さむ</rt></ruby>＿＿と<ruby>大<rt>だ＿＿</rt></ruby>いい'
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('restores unprocessed temp okurigana via post-processing when tokenizer omits tokens', async () => {
      mockKuromojiTokens(() => []);
      fetchMock.mockResolvedValue(
        jishoResponse({ data: [{ slug: '寒', japanese: [{ word: '寒', reading: 'さむ' }] }] })
      );
      const { addFurigana } = await loadService();

      const result = await addFurigana('寒＿＿');

      expect(result).toBe('<ruby>寒<rt>さむ</rt></ruby>＿＿');
    });
  });

  describe('addFurigana() — Kuromoji gaps and Jisho fallback', () => {
    it('fills remaining unannotated kanji from disk cache and Jisho when Kuromoji partially annotates', async () => {
      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(readFile).mockResolvedValue(JSON.stringify({ 漢: 'かん' }));
      mockKuromojiTokens(() => [
        { surface_form: '日本語', reading: 'ニホンゴ', word_position: 1 },
      ]);
      fetchMock.mockResolvedValue(
        jishoResponse({ data: [{ slug: '字', japanese: [{ word: '字', reading: 'じ' }] }] })
      );
      const { addFurigana } = await loadService();

      const result = await addFurigana('日本語の漢字');

      expect(result).toBe(
        '<ruby>日本語<rt>にほんご</rt></ruby>の<ruby>漢<rt>かん</rt></ruby><ruby>字<rt>じ</rt></ruby>'
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://jisho.org/api/v1/search/words?keyword=%E5%AD%97'
      );
    });

    it('falls back to Jisho when Kuromoji tokens lack readings', async () => {
      mockKuromojiTokens(() => [{ surface_form: '漢字', word_position: 1 }]);
      fetchMock.mockResolvedValue(
        jishoResponse({ data: [{ slug: '漢字', japanese: [{ word: '漢字', reading: 'かんじ' }] }] })
      );
      const { addFurigana } = await loadService();

      expect(await addFurigana('漢字')).toBe('<ruby>漢字<rt>かんじ</rt></ruby>');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('falls back to Jisho when Kuromoji dictionary build fails', async () => {
      mockKuromojiBuilderError(new Error('dictionary load failed'));
      fetchMock.mockResolvedValue(
        jishoResponse({ data: [{ slug: '漢字', japanese: [{ word: '漢字', reading: 'かんじ' }] }] })
      );
      const { addFurigana } = await loadService();

      expect(await addFurigana('漢字')).toBe('<ruby>漢字<rt>かんじ</rt></ruby>');
    });

    it('falls back to Jisho when Kuromoji tokenize throws', async () => {
      mockKuromojiTokens(() => {
        throw new Error('tokenize crashed');
      });
      fetchMock.mockResolvedValue(
        jishoResponse({ data: [{ slug: '漢字', japanese: [{ word: '漢字', reading: 'かんじ' }] }] })
      );
      const { addFurigana } = await loadService();

      expect(await addFurigana('漢字')).toBe('<ruby>漢字<rt>かんじ</rt></ruby>');
    });

    it('extracts kun\'yomi from full word and stops okurigana at particles (暑いです)', async () => {
      mockKuromojiBuilderError(new Error('force Jisho fallback'));
      fetchMock.mockImplementation(async (url: string) => {
        const keyword = decodeURIComponent(url.split('keyword=')[1]);
        if (keyword === '暑い') {
          return jishoResponse({
            data: [{ slug: '暑い', japanese: [{ word: '暑い', reading: 'あつい' }] }],
          });
        }
        return jishoResponse({ data: [] });
      });
      const { addFurigana } = await loadService();

      const result = await addFurigana('暑いです');

      expect(result).toBe('<ruby>暑<rt>あつ</rt></ruby>いです');
      const queried = fetchMock.mock.calls.map((c) =>
        decodeURIComponent(String(c[0]).split('keyword=')[1])
      );
      expect(queried).toEqual(['暑い']);
    });

    it('tries progressively shorter okurigana until Jisho returns a match (速くない)', async () => {
      mockKuromojiBuilderError(new Error('force Jisho fallback'));
      fetchMock.mockImplementation(async (url: string) => {
        const keyword = decodeURIComponent(url.split('keyword=')[1]);
        if (keyword === '速く') {
          return jishoResponse({
            data: [{ slug: '速く', japanese: [{ word: '速く', reading: 'はやく' }] }],
          });
        }
        return jishoResponse({ data: [] });
      });
      const { addFurigana } = await loadService();

      const result = await addFurigana('速くない');

      expect(result).toBe('<ruby>速<rt>はや</rt></ruby>くない');
      const queried = fetchMock.mock.calls.map((c) =>
        decodeURIComponent(String(c[0]).split('keyword=')[1])
      );
      expect(queried).toEqual(['速くない', '速くな', '速く']);
    });

    it('processes longest kanji runs first and does not match inside already-created ruby tags', async () => {
      mockKuromojiBuilderError(new Error('force Jisho fallback'));
      fetchMock.mockImplementation(async (url: string) => {
        const keyword = decodeURIComponent(url.split('keyword=')[1]);
        if (keyword === '東京都') {
          return jishoResponse({
            data: [{ slug: '東京都', japanese: [{ word: '東京都', reading: 'とうきょうと' }] }],
          });
        }
        return jishoResponse({
          data: [{ slug: '東京', japanese: [{ word: '東京', reading: 'とうきょう' }] }],
        });
      });
      const { addFurigana } = await loadService();

      const result = await addFurigana('東京と東京都');

      expect(result).toBe(
        '<ruby>東京<rt>とうきょう</rt></ruby>と<ruby>東京都<rt>とうきょうと</rt></ruby>'
      );
      const queried = fetchMock.mock.calls.map((c) =>
        decodeURIComponent(String(c[0]).split('keyword=')[1])
      );
      // getReadingForFullWord includes a leading particle ('と') while okurigana is empty,
      // probes '東京と' first (no match), then shortens to '東京'.
      expect(queried).toEqual(['東京都', '東京と', '東京']);
    });

    it('skips kanji already inside <ruby> tags in Jisho fallback', async () => {
      mockKuromojiBuilderError(new Error('force Jisho fallback'));
      fetchMock.mockResolvedValue(
        jishoResponse({
          data: [{ slug: '日本', japanese: [{ word: '日本', reading: 'にほん' }] }],
        })
      );
      const { addFurigana } = await loadService();

      const result = await addFurigana('<ruby>日本<rt>にっぽん</rt></ruby>と日本');

      expect(result).toBe(
        '<ruby>日本<rt>にっぽん</rt></ruby>と<ruby>日本<rt>にほん</rt></ruby>'
      );
    });

    it('returns original text unchanged when Jisho has no matching reading', async () => {
      mockKuromojiBuilderError(new Error('force Jisho fallback'));
      fetchMock.mockResolvedValue(jishoResponse({ data: [] }));
      const { addFurigana } = await loadService();

      expect(await addFurigana('未知の漢字')).toBe('未知の漢字');
    });
  });

  describe('getReadingFromJisho() — matching passes via toHiraganaForTTS()', () => {
    it('finds exact japanese.word match across multiple variants and caches it', async () => {
      fetchMock.mockResolvedValue(
        jishoResponse({
          data: [
            {
              slug: '日本語',
              japanese: [
                { word: '日本', reading: 'にっぽん' },
                { word: '日本語', reading: 'にほんご' },
              ],
            },
          ],
        })
      );
      const { toHiraganaForTTS } = await loadService();

      expect(await toHiraganaForTTS('日本語')).toBe('にほんご');
      expect(writeFile).toHaveBeenCalledWith(
        './data/furigana-cache.json',
        JSON.stringify({ 日本語: 'にほんご' }, null, 2),
        'utf-8'
      );
    });

    it('falls back to slug match when no exact word match exists', async () => {
      fetchMock.mockResolvedValue(
        jishoResponse({
          data: [
            {
              slug: '日本語',
              japanese: [{ word: 'ニホンゴ', reading: 'にほんご' }],
            },
          ],
        })
      );
      const { toHiraganaForTTS } = await loadService();

      expect(await toHiraganaForTTS('日本語')).toBe('にほんご');
    });

    it('matches reading-only entries by slug when first variant has no reading', async () => {
      fetchMock.mockResolvedValue(
        jishoResponse({
          data: [
            {
              slug: '今日',
              japanese: [{ word: '今日' }, { reading: 'きょう' }],
            },
          ],
        })
      );
      const { toHiraganaForTTS } = await loadService();

      expect(await toHiraganaForTTS('今日')).toBe('きょう');
    });

    it('documents current fourth-pass partial match behavior (computes kanjiReading but falls through to null)', async () => {
      // Known source limitation (elevenlabs.ts ~526-541): partial match extracts kanjiReading
      // but never returns or caches it. Assert current behavior until source is fixed.
      fetchMock.mockResolvedValue(
        jishoResponse({
          data: [{ slug: '浴びる', japanese: [{ word: '浴びる', reading: 'あびる' }] }],
        })
      );
      const { toHiraganaForTTS } = await loadService();

      expect(await toHiraganaForTTS('浴び')).toBe('浴び');
      expect(writeFile).not.toHaveBeenCalled();
    });

    it('returns null gracefully when Jisho payload has no data array or json() throws', async () => {
      fetchMock.mockResolvedValueOnce(jishoResponse({}));
      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: vi.fn().mockRejectedValue(new Error('invalid json')),
      });
      const { toHiraganaForTTS } = await loadService();

      expect(await toHiraganaForTTS('漢字')).toBe('漢字');
      expect(await toHiraganaForTTS('日本語')).toBe('日本語');
    });

    it('uses in-memory cache after loading disk cache once and skips Jisho fetch', async () => {
      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(readFile).mockResolvedValue(JSON.stringify({ 日本語: 'にほんご' }));
      const { toHiraganaForTTS, addFurigana } = await loadService();

      expect(await toHiraganaForTTS('日本語')).toBe('にほんご');
      expect(await toHiraganaForTTS('日本語')).toBe('にほんご');
      expect(await addFurigana('日本語')).toBe('<ruby>日本語<rt>にほんご</rt></ruby>');

      expect(existsSync).toHaveBeenCalledWith('./data/furigana-cache.json');
      expect(readFile).toHaveBeenCalledTimes(1);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('fetchFromJisho() — retries, backoff and HTTP errors', () => {
    it('retries HTTP 429 with 500/1000/1500ms backoff and succeeds on a later attempt', async () => {
      vi.useFakeTimers();
      fetchMock
        .mockResolvedValueOnce(jishoResponse(null, 429, false))
        .mockResolvedValueOnce(jishoResponse(null, 429, false))
        .mockResolvedValueOnce(jishoResponse(null, 429, false))
        .mockResolvedValueOnce(
          jishoResponse({
            data: [{ slug: '日本語', japanese: [{ word: '日本語', reading: 'にほんご' }] }],
          })
        );
      const { toHiraganaForTTS } = await loadService();

      const pending = toHiraganaForTTS('日本語');
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(499);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(999);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(3);

      await vi.advanceTimersByTimeAsync(1499);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(4);

      expect(await pending).toBe('にほんご');
    });

    it('gives up after 3 retries on persistent HTTP 429', async () => {
      vi.useFakeTimers();
      fetchMock.mockResolvedValue(jishoResponse(null, 429, false));
      const { toHiraganaForTTS } = await loadService();

      const pending = toHiraganaForTTS('日本語');
      await vi.advanceTimersByTimeAsync(500 + 1000 + 1500);

      expect(await pending).toBe('日本語');
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it('retries network errors up to 3 times and then returns null', async () => {
      vi.useFakeTimers();
      mockKuromojiBuilderError(new Error('force Jisho fallback'));
      fetchMock.mockRejectedValue(new Error('ECONNRESET'));
      const { addFurigana } = await loadService();

      const pending = addFurigana('漢字');
      await vi.advanceTimersByTimeAsync(500 + 1000 + 1500);

      expect(await pending).toBe('漢字');
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it('does not retry non-429 HTTP failures (e.g. 500)', async () => {
      fetchMock.mockResolvedValue(jishoResponse(null, 500, false));
      const { toHiraganaForTTS } = await loadService();

      expect(await toHiraganaForTTS('日本語')).toBe('日本語');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('addFuriganaSync()', () => {
    it('uses only cached readings, matches longest-first, and skips existing <ruby> tags', async () => {
      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(readFile).mockResolvedValue(
        JSON.stringify({ 日本: 'にっぽん', 日本語: 'にほんご' })
      );
      const { addFuriganaSync, toHiraganaForTTS } = await loadService();

      // Before any async call loads the cache, sync version leaves kanji untouched.
      expect(addFuriganaSync('日本語')).toBe('日本語');

      await toHiraganaForTTS('日本語');

      expect(addFuriganaSync('日本語と日本')).toBe(
        '<ruby>日本語<rt>にほんご</rt></ruby>と<ruby>日本<rt>にっぽん</rt></ruby>'
      );
      expect(addFuriganaSync('<ruby>日本語<rt>にほんご</rt></ruby>と日本語')).toBe(
        '<ruby>日本語<rt>にほんご</rt></ruby>と<ruby>日本語<rt>にほんご</rt></ruby>'
      );
      expect(addFuriganaSync('未登録')).toBe('未登録');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('toHiraganaForTTS()', () => {
    it('replaces kanji longest-first from cache and converts standalone は/へ particles', async () => {
      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(readFile).mockResolvedValue(
        JSON.stringify({ 日本: 'にっぽん', 日本語: 'にほんご' })
      );
      const { toHiraganaForTTS } = await loadService();

      expect(await toHiraganaForTTS('日本語 は 日本 へ')).toBe('にほんご わ にっぽん え');
      expect(await toHiraganaForTTS('へ 日本語')).toBe('え にほんご');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('fetches uncached kanji from Jisho and leaves unknown kanji unchanged', async () => {
      fetchMock.mockImplementation(async (url: string) => {
        const keyword = decodeURIComponent(url.split('keyword=')[1]);
        if (keyword === '漢字') {
          return jishoResponse({
            data: [{ slug: '漢字', japanese: [{ word: '漢字', reading: 'かんじ' }] }],
          });
        }
        return jishoResponse({ data: [] });
      });
      const { toHiraganaForTTS } = await loadService();

      expect(await toHiraganaForTTS('漢字と未知')).toBe('かんじと未知');
    });

    it('only rewrites space-delimited standalone particles, leaving unspaced text unchanged', async () => {
      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(readFile).mockResolvedValue(JSON.stringify({ 日本語: 'にほんご' }));
      const { toHiraganaForTTS } = await loadService();

      expect(await toHiraganaForTTS('日本語ははなせる')).toBe('にほんごははなせる');
    });
  });

  describe('cache persistence, interval and process exit hooks', () => {
    it('tolerates a missing cache file on disk', async () => {
      vi.mocked(existsSync).mockReturnValue(false);
      const { toHiraganaForTTS, saveFuriganaCache } = await loadService();

      expect(await toHiraganaForTTS('あ')).toBe('あ');
      expect(readFile).not.toHaveBeenCalled();

      await saveFuriganaCache();
      expect(writeFile).toHaveBeenCalledWith('./data/furigana-cache.json', '{}', 'utf-8');
    });

    it('logs and continues when disk cache contains invalid JSON or cannot be read', async () => {
      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(readFile).mockResolvedValueOnce('invalid json{');
      const consoleError = vi.spyOn(console, 'error');
      const { toHiraganaForTTS } = await loadService();

      expect(await toHiraganaForTTS('あ')).toBe('あ');
      expect(consoleError).toHaveBeenCalledWith('Error loading cache:', expect.any(Error));

      vi.resetModules();
      vi.mocked(readFile).mockRejectedValueOnce(new Error('EACCES'));
      const fresh = await import('../../services/elevenlabs.js');
      expect(await fresh.toHiraganaForTTS('あ')).toBe('あ');
      expect(consoleError).toHaveBeenCalledWith('Error loading cache:', expect.any(Error));
    });

    it('writes formatted JSON via saveFuriganaCache and logs write failures without throwing', async () => {
      fetchMock.mockResolvedValue(
        jishoResponse({
          data: [{ slug: '漢字', japanese: [{ word: '漢字', reading: 'かんじ' }] }],
        })
      );
      const { saveFuriganaCache, toHiraganaForTTS } = await loadService();
      await toHiraganaForTTS('漢字');
      vi.mocked(writeFile).mockClear();

      await saveFuriganaCache();
      expect(writeFile).toHaveBeenCalledWith(
        './data/furigana-cache.json',
        JSON.stringify({ 漢字: 'かんじ' }, null, 2),
        'utf-8'
      );

      vi.mocked(writeFile).mockRejectedValue(new Error('ENOSPC'));
      await expect(saveFuriganaCache()).resolves.toBeUndefined();
      expect(console.error).toHaveBeenCalledWith('Error saving cache:', expect.any(Error));
    });

    it('periodically saves cache every 5 minutes', async () => {
      vi.mocked(writeFile).mockClear();
      await loadService();

      expect(writeFile).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
      expect(writeFile).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
      expect(writeFile).toHaveBeenCalledTimes(2);
    });

    it('saves cache and exits cleanly on SIGINT and SIGTERM', async () => {
      const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as any);
      await loadService();

      expect(signalHandlers.SIGINT).toBeTypeOf('function');
      expect(signalHandlers.SIGTERM).toBeTypeOf('function');

      await signalHandlers.SIGINT();
      expect(writeFile).toHaveBeenCalledTimes(1);
      expect(exitSpy).toHaveBeenCalledWith(0);

      await signalHandlers.SIGTERM();
      expect(writeFile).toHaveBeenCalledTimes(2);
      expect(exitSpy).toHaveBeenCalledTimes(2);
    });
  });
});
