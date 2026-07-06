import { useState, useRef, useEffect } from 'react';
import { useLanguage } from '../i18n/LanguageContext';

/**
 * AudioRecorder - Uses Web Speech API for real-time transcription
 * Works in Chrome/Edge without any backend dependencies
 */

const LANGUAGES = {
  en: { code: 'en-US', name: 'English' },
  hi: { code: 'hi-IN', name: 'हिंदी' },
  ta: { code: 'ta-IN', name: 'தமிழ்' },
  te: { code: 'te-IN', name: 'తెలుగు' },
  bn: { code: 'bn-IN', name: 'বাংলা' },
};

// Check for Web Speech API support
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

function AudioRecorder({ onTranscript, language = 'en', disabled = false }) {
  const { t } = useLanguage();
  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  
  const recognitionRef = useRef(null);
  const timerRef = useRef(null);
  const secondsRef = useRef(0);
  const transcriptRef = useRef('');
  const isRecordingRef = useRef(false); // Track recording state for callbacks

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.abort();
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, []);

  const startRecording = async () => {
    if (!SpeechRecognition) {
      setError('Speech recognition not supported. Please use Chrome or Edge browser.');
      return;
    }

    setError('');
    setTranscript('');
    setInterimTranscript('');
    transcriptRef.current = '';
    setSeconds(0);
    secondsRef.current = 0;

    try {
      // Request microphone permission first
      await navigator.mediaDevices.getUserMedia({ audio: true });
      
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      
      recognition.lang = LANGUAGES[language]?.code || 'en-US';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        console.log('🎤 Speech recognition started for language:', recognition.lang);
        isRecordingRef.current = true;
        setIsRecording(true);
        
        // Start timer
        timerRef.current = setInterval(() => {
          secondsRef.current += 1;
          setSeconds(s => s + 1);
        }, 1000);
      };

      recognition.onresult = (event) => {
        let interim = '';
        let final = '';
        
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (result.isFinal) {
            final += result[0].transcript + ' ';
          } else {
            interim += result[0].transcript;
          }
        }
        
        if (final) {
          transcriptRef.current += final;
          setTranscript(transcriptRef.current);
          console.log('📝 Final transcript:', transcriptRef.current);
        }
        setInterimTranscript(interim);
      };

      recognition.onerror = (event) => {
        console.error('❌ Speech recognition error:', event.error);
        if (event.error === 'no-speech') {
          // No speech detected - restart recognition to keep listening
          console.log('🔄 No speech, restarting...');
          // Don't set error, recognition will restart in onend
        } else if (event.error === 'not-allowed') {
          setError('Microphone access denied. Please allow microphone access.');
        } else if (event.error === 'aborted') {
          // User stopped, don't show error
        } else {
          // For other errors, don't stop - just log
          console.log('⚠️ Speech error (continuing):', event.error);
        }
      };

      recognition.onend = () => {
        console.log('⏹️ Speech recognition ended, isRecordingRef:', isRecordingRef.current);
        
        // If still recording (user didn't click stop), restart recognition
        // This handles cases where recognition stops unexpectedly (common with non-English)
        if (isRecordingRef.current && recognitionRef.current) {
          try {
            console.log('🔄 Restarting speech recognition...');
            recognition.start();
            return; // Don't process yet, keep recording
          } catch (e) {
            console.log('Cannot restart, processing final result');
          }
        }
        
        // Stop timer
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setIsRecording(false);
        
        // Process the transcript
        processTranscript();
      };

      recognition.start();
      
    } catch (err) {
      console.error('❌ Failed to start:', err);
      setError('Could not access microphone: ' + err.message);
    }
  };

  const stopRecording = () => {
    console.log('⏹️ Stop requested');
    
    // Set recording to false FIRST so onend doesn't restart
    isRecordingRef.current = false;
    setIsRecording(false);
    
    // Stop timer
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null; // Clear ref to prevent restart
    }
  };

  const processTranscript = async () => {
    const finalText = transcriptRef.current.trim();
    const duration = secondsRef.current;
    
    console.log('📤 Final text:', finalText, 'Duration:', duration, 's');
    
    if (!finalText && duration > 0) {
      // Recording happened but no speech detected
      if (onTranscript) {
        onTranscript({
          text: '',
          duration: duration,
          language: LANGUAGES[language]?.code || 'en-US',
          isPlaceholder: true
        });
      }
      return;
    }
    
    if (onTranscript && finalText) {
      setIsProcessing(true);
      
      try {
        // Try to get AI extraction from backend
        const response = await fetch('/api/voice/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: finalText,
            source_language: LANGUAGES[language]?.code?.split('-')[0] || 'en'
          })
        });
        
        if (response.ok) {
          const extractedData = await response.json();
          console.log('✅ AI extraction:', extractedData);
          
          onTranscript({
            text: finalText,
            duration: duration,
            language: LANGUAGES[language]?.code || 'en-US',
            confidence: 0.9,
            extractedData: extractedData,
            isPlaceholder: false
          });
        } else {
          // Backend extraction failed, just use raw text
          onTranscript({
            text: finalText,
            duration: duration,
            language: LANGUAGES[language]?.code || 'en-US',
            confidence: 0.9,
            extractedData: null,
            isPlaceholder: false
          });
        }
      } catch (err) {
        console.log('⚠️ Backend unavailable:', err.message);
        // No backend - use raw text
        onTranscript({
          text: finalText,
          duration: duration,
          language: LANGUAGES[language]?.code || 'en-US',
          confidence: 0.9,
          extractedData: null,
          isPlaceholder: false
        });
      } finally {
        setIsProcessing(false);
      }
    }
  };

  const formatTime = (secs) => {
    const mins = Math.floor(secs / 60);
    const remainingSecs = secs % 60;
    return `${mins}:${remainingSecs.toString().padStart(2, '0')}`;
  };

  const toggleRecording = () => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  };

  return (
    <div className="flex flex-col items-center space-y-4">
      {/* Main Record Button */}
      <button
        onClick={toggleRecording}
        disabled={disabled || isProcessing}
        className={`
          w-24 h-24 rounded-full flex items-center justify-center
          transition-all duration-300 shadow-lg
          ${isRecording 
            ? 'bg-red-500 hover:bg-red-600 animate-pulse scale-110' 
            : 'bg-blue-500 hover:bg-blue-600'
          }
          ${(disabled || isProcessing) ? 'opacity-50 cursor-not-allowed' : ''}
        `}
      >
        {isProcessing ? (
          <svg className="w-10 h-10 text-white animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
        ) : isRecording ? (
          <svg className="w-10 h-10 text-white" fill="currentColor" viewBox="0 0 24 24">
            <rect x="6" y="6" width="12" height="12" rx="2" />
          </svg>
        ) : (
          <svg className="w-10 h-10 text-white" fill="currentColor" viewBox="0 0 24 24">
            <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z"/>
            <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/>
          </svg>
        )}
      </button>

      {/* Status Text */}
      <div className="text-center">
        {isRecording ? (
          <div className="flex flex-col items-center">
            <div className="flex items-center space-x-2">
              <span className="w-3 h-3 bg-red-500 rounded-full animate-pulse"></span>
              <span className="text-red-600 font-medium">
                {t('recording') || 'Recording'} {formatTime(seconds)}
              </span>
            </div>
            <p className="text-sm text-gray-500 mt-1">
              {t('tapToStop') || 'Tap to stop'}
            </p>
          </div>
        ) : isProcessing ? (
          <p className="text-blue-600 font-medium">
            {t('processingAudio') || 'Processing audio...'}
          </p>
        ) : (
          <p className="text-gray-600">
            {t('tapToSpeak') || 'Tap to speak'}
          </p>
        )}
      </div>

      {/* Live transcript display */}
      {(transcript || interimTranscript) && isRecording && (
        <div className="w-full max-w-sm bg-gray-50 rounded-lg p-3 mt-2">
          <p className="text-sm text-gray-700">
            {transcript}
            <span className="text-gray-400 italic">{interimTranscript}</span>
          </p>
        </div>
      )}

      {/* Error Message */}
      {error && (
        <div className="text-red-600 text-sm text-center bg-red-50 px-4 py-2 rounded-lg">
          {error}
        </div>
      )}

      {/* Language indicator */}
      <div className="text-xs text-gray-400">
        🌐 {LANGUAGES[language]?.name || 'English'}
      </div>

      {/* Alternative text input hint */}
      <p className="text-xs text-gray-500 text-center max-w-xs">
        💡 {t('voiceHint') || 'Voice recording captured! You can also type your request below.'}
      </p>
    </div>
  );
}

export default AudioRecorder;
