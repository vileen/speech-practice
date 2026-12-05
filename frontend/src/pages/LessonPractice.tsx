import { AuthenticatedRoute } from '../App.js';
import { translateLessonTitle } from '../translations.js';

import { AudioPlayer } from '../components/AudioPlayer/index.js';
import { VoiceRecorder } from '../components/VoiceRecorder/index.js';
import { HighlightedText } from '../components/HighlightedText/index.js';
import { Header } from '../components/Header/index.js';
import { useLessonPracticeSession } from '../hooks/useLessonPracticeSession.js';

export function LessonPractice() {
  const {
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
  } = useLessonPracticeSession();

  const isWaitingForAI = messages.some(m => m.role === 'assistant' && m.isLoading);

  if (isLoadingSession) {
    return (
      <div className="login-container">
        <h1>🎤 Speech Practice</h1>
        <p>Loading lesson...</p>
      </div>
    );
  }

  return (
    <AuthenticatedRoute>
      <div className="app">
        <Header title="Speech Practice" showBackButton={false} />

        {session && (
          <main>
            <div className="session-info">
              <div className="session-left">
                <span>🌍 {'Japanese'}</span>
                <span>🎭 {gender === 'male' ? 'Male' : 'Female'}</span>
                {activeLesson && (
                  <span className="active-lesson">📚 {translateLessonTitle(activeLesson.title)}</span>
                )}
              </div>
              <div className="session-right">
                {language === 'japanese' && (
                  <button
                    className="furigana-toggle"
                    onClick={() => setShowFurigana(!showFurigana)}
                    title={showFurigana ? 'Hide furigana' : 'Show furigana'}
                    style={{display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.9em'}}
                  >
                    <span>{showFurigana ? 'あ' : '漢'}</span>
                    <span>Furigana</span>
                  </button>
                )}
                <div className="global-volume" title={`Volume: ${Math.round(volume * 100)}%`}>
                  <span>{volume === 0 ? '🔇' : volume < 0.5 ? '🔉' : '🔊'}</span>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.1"
                    value={volume}
                    onChange={(e) => setVolume(parseFloat(e.target.value))}
                  />
                </div>
                <button className="back-btn" onClick={handleBack}>
                  ← Back
                </button>
                <button className="end-btn" onClick={handleEndSession}>End</button>
              </div>
            </div>

            <div className="messages">
              {messages.map((msg, idx) => (
                <div key={idx} className={`message ${msg.role}`}>
                  <div className="message-header">
                    <span className="role-badge">{msg.role === 'user' ? 'You' : 'Teacher'}</span>
                    {msg.role === 'assistant' && !msg.isTyping && (
                      <button
                        className="translate-toggle"
                        onClick={() => handleTranslateToggle(msg, idx)}
                        disabled={msg.isTranslating}
                      >
                        {msg.isTranslating ? (
                          '⏳...'
                        ) : msg.showTranslation ? (
                          '🇯🇵 Original'
                        ) : (
                          '🇬🇧 Translate'
                        )}
                      </button>
                    )}
                  </div>
                  <div className="text">
                    {msg.isTyping ? (
                      <div className="typing-indicator">
                        <span></span>
                        <span></span>
                        <span></span>
                      </div>
                    ) : (
                      <>
                        <div className="jp-text">
                          {playingAudio?.id === idx ? (
                            <HighlightedText
                              text={msg.text}
                              audioElement={playingAudio.audio}
                              isPlaying={true}
                            />
                          ) : showFurigana && msg.withFurigana ? (
                            <span dangerouslySetInnerHTML={{ __html: msg.withFurigana }} />
                          ) : (
                            msg.text
                          )}
                        </div>
                        {msg.romaji && (
                          <div className="romaji-text" style={{fontStyle: 'italic', color: '#666', fontSize: '0.9em', marginTop: '4px'}}>
                            {msg.romaji}
                          </div>
                        )}
                        {msg.showTranslation && msg.translation && (
                          <div className="translation-text">
                            🇬🇧 {msg.translation}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                  {msg.isLoading && (
                    <div className="audio-loading">
                      <span className="loading-dots">Generating audio</span>
                    </div>
                  )}
                  {msg.audioUrl && (
                    <AudioPlayer
                      audioUrl={msg.audioUrl}
                      volume={volume}
                      isActive={playingAudio?.id === idx}
                      onPlay={(audio) => handleAudioPlay(audio, idx)}
                      onPause={handleAudioPause}
                      onStop={handleAudioStop}
                      onStopOthers={() => handleStopOthers(idx)}
                    />
                  )}
                </div>
              ))}
            </div>

            {messages.length <= 1 && (
              <div className="help-text">
                💡 <strong>How to practice:</strong> {recordingMode === 'voice-activated' ? 'Just start speaking in Japanese!' : 'Hold 🎙️ to speak'} or type your message below. The teacher will respond and correct your mistakes.
              </div>
            )}

            <div className="input-area">
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Type in Japanese or English..."
                onKeyPress={(e) => e.key === 'Enter' && handleSendMessage()}
              />
              <button onClick={handleSendMessage}>Send</button>
            </div>

            <div className="voice-recorder-section">
              <div className="mode-toggle">
                <button
                  className={recordingMode === 'voice-activated' ? 'active' : ''}
                  onClick={() => setRecordingMode('voice-activated')}
                >
                  🎤 Voice Activated
                </button>
                <button
                  className={recordingMode === 'push-to-talk' ? 'active' : ''}
                  onClick={() => setRecordingMode('push-to-talk')}
                >
                  🎙️ Push to Talk
                </button>
              </div>

              <VoiceRecorder
                mode={recordingMode}
                isListening={isListening}
                disabled={isWaitingForAI}
                onStartListening={() => {
                  setIsListening(true);
                }}
                onStopListening={() => {
                  setIsListening(false);
                }}
                onRecordingComplete={handleRecordingComplete}
              />
            </div>
          </main>
        )}
      </div>
    </AuthenticatedRoute>
  );
}
