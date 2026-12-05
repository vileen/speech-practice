import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { API_URL, getPassword } from '../config/api.js';
import type { Session } from '../types/index.js';

export interface LessonMessage {
  id?: number;
  role: string;
  text: string;
  audioUrl?: string;
  showTranslation?: boolean;
  translation?: string;
  withFurigana?: string;
  romaji?: string;
  isLoading?: boolean;
  isTyping?: boolean;
  isTranslating?: boolean;
}

/**
 * Encapsulates the lesson practice session: settings load, lesson boot chain
 * (lesson fetch -> session create -> start -> AI greeting -> TTS), typed and
 * voice chat exchanges, translation toggling, and audio playback state.
 * The LessonPractice page is a thin UI container over this hook.
 */
export function useLessonPracticeSession() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [language, setLanguage] = useState<'japanese'>('japanese');
  const [gender, setGender] = useState<'male' | 'female'>('female');
  const [voiceStyle, setVoiceStyle] = useState<'normal' | 'anime'>('normal');
  const [simpleMode, setSimpleMode] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<LessonMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [showFurigana, setShowFurigana] = useState(() => {
    const saved = localStorage.getItem('speechPracticeShowFurigana');
    return saved ? saved === 'true' : true;
  });
  const [recordingMode, setRecordingMode] = useState<'push-to-talk' | 'voice-activated'>('push-to-talk');
  const [isListening, setIsListening] = useState(false);
  const [playingAudio, setPlayingAudio] = useState<{id: number, audio: HTMLAudioElement} | null>(null);
  const [volume, setVolume] = useState(() => {
    const saved = localStorage.getItem('speechPracticeVolume');
    return saved ? parseFloat(saved) : 0.8;
  });
  const [activeLesson, setActiveLesson] = useState<{id: string; title: string} | null>(null);
  const [isLoadingSession, setIsLoadingSession] = useState(true);

  // Save furigana preference to localStorage
  useEffect(() => {
    localStorage.setItem('speechPracticeShowFurigana', showFurigana.toString());
  }, [showFurigana]);

  // Load settings and initialize
  useEffect(() => {
    const savedPassword = localStorage.getItem('speech_practice_password') || '';
    setPassword(savedPassword);

    const settings = localStorage.getItem('lessonPracticeSettings');
    if (settings) {
      try {
        const parsed = JSON.parse(settings);
        setGender(parsed.gender || 'female');
        setVoiceStyle(parsed.voiceStyle || 'normal');
        setSimpleMode(parsed.simpleMode || false);
        setActiveLesson({ id: parsed.lessonId || id || '', title: parsed.lessonTitle || '' });
      } catch {
        setActiveLesson({ id: id || '', title: '' });
      }
    } else {
      setActiveLesson({ id: id || '', title: '' });
    }

    if (id) {
      fetch(`${API_URL}/api/lessons/${id}`, {
        headers: { 'X-Password': savedPassword }
      }).then(r => r.json()).then(lessonData => {
        setActiveLesson(prev => prev ? { ...prev, title: lessonData.title || '' } : { id: id || '', title: lessonData.title || '' });
        initializeLessonChat(id, savedPassword);
      }).catch(() => {
        navigate('/lessons');
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, navigate]);

  // Stable callbacks for audio handling
  const handleAudioPlay = useCallback((audio: HTMLAudioElement, idx: number) => {
    setPlayingAudio({ id: idx, audio });
  }, []);

  const handleAudioPause = useCallback(() => {
    // Set to null to show as paused, but AudioPlayer keeps its internal audio ref
    setPlayingAudio(null);
  }, []);

  const handleAudioStop = useCallback(() => {
    setPlayingAudio(null);
  }, []);

  const handleStopOthers = useCallback((currentIdx: number) => {
    if (playingAudio && playingAudio.id !== currentIdx) {
      playingAudio.audio.pause();
      playingAudio.audio.currentTime = 0;
    }
  }, [playingAudio]);

  // Save volume
  useEffect(() => {
    localStorage.setItem('speechPracticeVolume', volume.toString());
    if (playingAudio?.audio) {
      playingAudio.audio.volume = volume;
    }
  }, [volume, playingAudio]);

  // Fetch TTS and return audio URL
  const fetchTTS = async (text: string, sessionData?: { language: string, voice_gender: string }): Promise<string | null> => {
    const activeSession = sessionData || session;
    if (!activeSession) return null;

    const effectivePassword = password || localStorage.getItem('speech_practice_password') || '';
    if (!effectivePassword) return null;

    try {
      const response = await fetch(`${API_URL}/api/tts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Password': effectivePassword,
        },
        body: JSON.stringify({
          text,
          language: activeSession.language,
          gender: activeSession.voice_gender,
          voiceStyle,
        }),
      });

      if (response.ok) {
        const blob = await response.blob();
        return URL.createObjectURL(blob);
      }
    } catch (error) {
      console.error('Error fetching TTS:', error);
    }
    return null;
  };

  const initializeLessonChat = async (lessonId: string, effectivePassword: string) => {
    try {
      const sessionResponse = await fetch(`${API_URL}/api/sessions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Password': effectivePassword,
        },
        body: JSON.stringify({ language, voice_gender: gender }),
      });

      if (sessionResponse.ok) {
        const sessionData = await sessionResponse.json();
        setSession(sessionData);
        setLanguage(sessionData.language);

        const response = await fetch(`${API_URL}/api/lessons/${lessonId}/start`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Password': effectivePassword,
          },
          body: JSON.stringify({ relaxed: true, session_id: sessionData.id, simpleMode }),
        });

        if (response.ok) {
          await response.json();

          const messageId = Date.now();
          setMessages([{
            id: messageId,
            role: 'assistant',
            text: '',
            isLoading: true,
            isTyping: true,
          }]);

          const aiResponse = await fetch(`${API_URL}/api/chat`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Password': password || effectivePassword,
            },
            body: JSON.stringify({
              session_id: sessionData.id,
              message: '[START_CONVERSATION]',
            }),
          });

          if (aiResponse.ok) {
            const aiData = await aiResponse.json();

            setMessages([{
              id: messageId,
              role: 'assistant',
              text: aiData.text,
              withFurigana: aiData.text_with_furigana || aiData.text,
              romaji: aiData.romaji,
              translation: aiData.translation,
              isTyping: false,
              isLoading: true,
            }]);

            const audioUrl = await fetchTTS(aiData.text, sessionData);

            setMessages([{
              id: messageId,
              role: 'assistant',
              text: aiData.text,
              withFurigana: aiData.text_with_furigana || aiData.text,
              romaji: aiData.romaji,
              translation: aiData.translation,
              audioUrl: audioUrl || undefined,
              isLoading: false,
            }]);
          } else {
            setMessages([]);
          }
        }
      }
    } catch (error) {
      console.error('Error initializing lesson chat:', error);
    } finally {
      setIsLoadingSession(false);
    }
  };

  const generateAIResponse = async (userText: string) => {
    if (!session) return;

    const tempMessageId = Date.now();
    setMessages(prev => [...prev, {
      id: tempMessageId,
      role: 'assistant',
      text: '',
      isLoading: true,
      isTyping: true,
    }]);

    try {
      const response = await fetch(`${API_URL}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Password': getPassword(),
        },
        body: JSON.stringify({
          session_id: session.id,
          message: userText,
        }),
      });

      if (response.ok) {
        const aiData = await response.json();

        setMessages(prev => prev.map(msg =>
          msg.id === tempMessageId
            ? {
                ...msg,
                text: aiData.text,
                withFurigana: aiData.text_with_furigana || aiData.text,
                romaji: aiData.romaji,
                translation: aiData.translation,
                isTyping: false,
              }
            : msg
        ));

        const audioUrl = await fetchTTS(aiData.text);

        setMessages(prev => prev.map(msg =>
          msg.id === tempMessageId
            ? { ...msg, audioUrl: audioUrl || undefined, isLoading: false }
            : msg
        ));
      } else {
        setMessages(prev => prev.filter(msg => msg.id !== tempMessageId));
      }
    } catch (error) {
      console.error('Error generating AI response:', error);
    }
  };

  const handleSendMessage = () => {
    if (!inputText.trim()) return;
    generateAIResponse(inputText);
    setInputText('');
  };

  const handleTranslateToggle = async (msg: LessonMessage, idx: number) => {
    if (msg.showTranslation && msg.translation) {
      setMessages(prev => prev.map((m, i) =>
        i === idx ? { ...m, showTranslation: false } : m
      ));
      return;
    }

    if (msg.translation) {
      setMessages(prev => prev.map((m, i) =>
        i === idx ? { ...m, showTranslation: true } : m
      ));
      return;
    }

    try {
      setMessages(prev => prev.map((m, i) =>
        i === idx ? { ...m, isTranslating: true } : m
      ));

      const response = await fetch(`${API_URL}/api/translate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Password': getPassword(),
        },
        body: JSON.stringify({ text: msg.text }),
      });

      if (response.ok) {
        const data = await response.json();
        setMessages(prev => prev.map((m, i) =>
          i === idx ? {
            ...m,
            translation: data.translation,
            showTranslation: true,
            isTranslating: false
          } : m
        ));
      }
    } catch (error) {
      console.error('Error fetching translation:', error);
      setMessages(prev => prev.map((m, i) =>
        i === idx ? { ...m, isTranslating: false } : m
      ));
    }
  };

  const handleRecordingComplete = async (audioBlob: Blob) => {
    const formData = new FormData();
    formData.append('audio', audioBlob, 'recording.webm');
    formData.append('session_id', session?.id.toString() || '');
    formData.append('target_language', language);

    try {
      const response = await fetch(`${API_URL}/api/upload`, {
        method: 'POST',
        headers: {
          'X-Password': getPassword(),
        },
        body: formData,
      });

      if (response.ok) {
        const data = await response.json();
        const displayText = data.transcription || '[Your recording]';
        const audioUrl = URL.createObjectURL(audioBlob);
        setMessages(prev => [...prev, { role: 'user', text: displayText, audioUrl }]);

        if (data.transcription) {
          await generateAIResponse(data.transcription);
        }
      }
    } catch (error) {
      console.error('Error uploading recording:', error);
    }
  };

  const handleBack = () => {
    navigate(`/lessons/${id}/setup`);
  };

  const handleEndSession = () => {
    if (playingAudio?.audio) {
      playingAudio.audio.pause();
      playingAudio.audio.currentTime = 0;
    }
    setPlayingAudio(null);
    navigate('/lessons');
  };

  return {
    session,
    language,
    gender,
    messages,
    inputText,
    setInputText,
    showFurigana,
    setShowFurigana,
    recordingMode,
    setRecordingMode,
    isListening,
    setIsListening,
    playingAudio,
    volume,
    setVolume,
    activeLesson,
    isLoadingSession,
    handleAudioPlay,
    handleAudioPause,
    handleAudioStop,
    handleStopOthers,
    handleSendMessage,
    handleTranslateToggle,
    handleRecordingComplete,
    handleBack,
    handleEndSession,
  };
}
