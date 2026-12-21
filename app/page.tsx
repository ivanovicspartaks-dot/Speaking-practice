"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Mic, Video, VideoOff, Circle, Square, Download, Copy, RotateCcw, Captions, ShieldCheck, Clock3, FileText, AudioLines, Check, AlertCircle } from "lucide-react";

type Mode = "video" | "voice";
type RecognitionAlternative = { transcript: string };
type RecognitionResult = { isFinal: boolean; 0: RecognitionAlternative };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type RecognitionInstance = {
  continuous: boolean; interimResults: boolean; lang: string;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void; stop: () => void;
};
type RecognitionConstructor = new () => RecognitionInstance;
declare global { interface Window { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor } }

const MAX_SECONDS = 60 * 60;
const formatTime = (s: number) => [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map(v => String(v).padStart(2, "0")).join(":");

export default function Home() {
  const [mode, setMode] = useState<Mode>("video");
  const [captionsOn, setCaptionsOn] = useState(true);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [transcript, setTranscript] = useState("");
  const [interim, setInterim] = useState("");
  const [status, setStatus] = useState("Ready to record");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [hasRecording, setHasRecording] = useState(false);
  const [recognitionAvailable, setRecognitionAvailable] = useState(true);
  const [downloadUrl, setDownloadUrl] = useState("");
  const [downloadName, setDownloadName] = useState("");
  const [mediaType, setMediaType] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<RecognitionInstance | null>(null);
  const transcriptRef = useRef("");
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const elapsedRef = useRef(0);
  const recordingRef = useRef(false);
  const modeRef = useRef<Mode>("video");
  const captionRef = useRef(true);
  const shouldRestartRecognition = useRef(false);

  useEffect(() => { transcriptRef.current = transcript; }, [transcript]);
  useEffect(() => { modeRef.current = mode; }, [mode]);
  useEffect(() => { captionRef.current = captionsOn; }, [captionsOn]);
  useEffect(() => { setRecognitionAvailable(!!(window.SpeechRecognition || window.webkitSpeechRecognition)); }, []);

  const stopRecognition = useCallback(() => {
    shouldRestartRecognition.current = false;
    try { recognitionRef.current?.stop(); } catch { /* already stopped */ }
    recognitionRef.current = null;
    setInterim("");
  }, []);

  const startRecognition = useCallback(() => {
    const Constructor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Constructor || !captionRef.current) return;
    shouldRestartRecognition.current = true;
    const recognition = new Constructor();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let finalText = "";
      let interimText = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) finalText += result[0].transcript + " ";
        else interimText += result[0].transcript;
      }
      if (finalText) setTranscript(prev => {
        const next = (prev + " " + finalText).replace(/\s+/g, " ").trim();
        transcriptRef.current = next;
        return next;
      });
      setInterim(interimText);
    };
    recognition.onerror = (event) => {
      if (event.error !== "no-speech" && event.error !== "aborted") setError("Live captions stopped: " + event.error + ". Your recording can continue.");
    };
    recognition.onend = () => {
      if (shouldRestartRecognition.current && recordingRef.current && captionRef.current) {
        window.setTimeout(() => {
          if (!shouldRestartRecognition.current || !recordingRef.current) return;
          try { startRecognition(); } catch { setError("Live captions could not restart. The recording is continuing."); }
        }, 250);
      }
    };
    recognitionRef.current = recognition;
    try { recognition.start(); } catch { setError("The browser could not start live captions. Recording can continue."); }
  }, []);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  }, []);

  const finishRecording = useCallback(() => {
    recordingRef.current = false;
    setRecording(false);
    stopTimer();
    stopRecognition();
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    stopStream();
    setStatus("Recording finished");
  }, [stopRecognition, stopStream, stopTimer]);

  useEffect(() => {
    if (elapsed >= MAX_SECONDS && recordingRef.current) finishRecording();
  }, [elapsed, finishRecording]);

  useEffect(() => () => {
    recordingRef.current = false;
    stopTimer();
    stopRecognition();
    streamRef.current?.getTracks().forEach(t => t.stop());
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  }, [downloadUrl, stopRecognition, stopTimer]);

  const startRecording = async () => {
    setError(""); setCopied(false); setTranscript(""); transcriptRef.current = ""; setInterim(""); setElapsed(0); elapsedRef.current = 0;
    setHasRecording(false); setStatus("Requesting permission…");
    if (downloadUrl) { URL.revokeObjectURL(downloadUrl); setDownloadUrl(""); }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: mode === "video" ? { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } } : false
      });
      streamRef.current = stream;
      if (mode === "video" && videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      const preferred = mode === "video" ? "video/webm;codecs=vp8,opus" : "audio/webm;codecs=opus";
      const mime = MediaRecorder.isTypeSupported(preferred) ? preferred : (mode === "video" ? "video/webm" : "audio/webm");
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = event => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onerror = () => setError("The browser reported a recording error. Please try again.");
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mime });
        const url = URL.createObjectURL(blob);
        setDownloadUrl(old => { if (old) URL.revokeObjectURL(old); return url; });
        const extension = recorder.mimeType.includes("mp4") ? "mp4" : "webm";
        setDownloadName(`speaking-practice-${new Date().toISOString().replace(/[:.]/g, "-")}.${extension}`);
        setMediaType(recorder.mimeType || mime);
        setHasRecording(blob.size > 0);
        setStatus(blob.size ? "Recording ready to download" : "No recording data was captured");
      };
      recorder.start(1000);
      recordingRef.current = true; setRecording(true); setStatus("Recording");
      timerRef.current = setInterval(() => { elapsedRef.current += 1; setElapsed(elapsedRef.current); }, 1000);
      if (captionRef.current) startRecognition();
    } catch (err) {
      stopStream();
      const e = err as DOMException;
      setStatus("Ready to record");
      setError(e.name === "NotAllowedError" ? "Camera or microphone permission was denied. Allow access in your browser and try again." : e.name === "NotFoundError" ? "No suitable camera or microphone was found." : "Unable to start recording. Check your device permissions and try again.");
    }
  };

  const switchMode = (next: Mode) => {
    if (recording) return;
    setMode(next); setError(""); setStatus("Ready to record");
  };

  const copyTranscript = async () => {
    try {
      await navigator.clipboard.writeText(transcript.trim());
      setCopied(true); window.setTimeout(() => setCopied(false), 2000);
    } catch { setError("Clipboard access failed. Select the transcript and copy it manually."); }
  };

  const downloadTranscript = (extension: "txt" | "doc") => {
    const text = transcript.trim();
    if (!text) return;
    let blob: Blob; let filename: string;
    if (extension === "txt") {
      blob = new Blob([text], { type: "text/plain;charset=utf-8" });
      filename = "speaking-practice-transcript.txt";
    } else {
      const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
      blob = new Blob([`<!doctype html><html><head><meta charset="utf-8"></head><body><p>${escaped}</p></body></html>`], { type: "application/msword" });
      filename = "speaking-practice-transcript.doc";
    }
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
  };

  const reset = () => {
    if (recording) finishRecording();
    setTranscript(""); transcriptRef.current = ""; setElapsed(0); elapsedRef.current = 0;
    setHasRecording(false); setError(""); setStatus("Ready to record");
    if (downloadUrl) { URL.revokeObjectURL(downloadUrl); setDownloadUrl(""); }
  };

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand"><div className="brand-mark"><AudioLines size={19}/></div><span>Speaking practice</span></div>
        <div className="pill"><ShieldCheck size={14}/> No account required</div>
      </header>

      <section className="hero">
        <div className="eyebrow">Your personal speaking studio</div>
        <h1>Speak clearly.<br/><span style={{color:"#287452"}}>Build confidence.</span></h1>
        <p>Practise your English, record your voice or video, and turn your words into text. No sign-up. No fuss.</p>
      </section>

      <div className="workspace">
        <section className="panel">
          <div className="panel-head"><div className="panel-title">Recording studio</div><div className="pill"><Clock3 size={13}/> Up to 60 minutes</div></div>
          <div className="panel-body">
            <div className="mode-switch" role="group" aria-label="Recording mode">
              <button className={`mode-button ${mode === "video" ? "active" : ""}`} onClick={() => switchMode("video")} disabled={recording}><Video size={16}/> Video</button>
              <button className={`mode-button ${mode === "voice" ? "active" : ""}`} onClick={() => switchMode("voice")} disabled={recording}><Mic size={16}/> Voice only</button>
            </div>

            <div className="preview">
              {mode === "video" ? <video ref={videoRef} muted playsInline aria-label="Camera preview"/> : <div className="preview-empty"><div style={{width:76,height:76,borderRadius:24,background:"#26372e",display:"grid",placeItems:"center"}}><Mic size={34}/></div><strong>Voice-only mode</strong><span>Your camera is off. Only your microphone is used.</span></div>}
              {mode === "video" && !recording && <div className="preview-label"><Camera size={12} style={{display:"inline",marginRight:5}}/>Camera preview</div>}
              {recording && <div className="preview-label"><span style={{color:"#ff7777"}}>●</span> REC</div>}
              {mode === "video" && !recording && !streamRef.current && <div className="preview-empty" style={{position:"absolute",pointerEvents:"none"}}><Video size={30}/><span>Camera preview appears when recording starts</span></div>}
            </div>

            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:17}}>
              <div className="timer">{formatTime(elapsed)}</div>
              <div style={{fontSize:11,color:recording?"#b64b4b":"#7e8982",fontWeight:700}}>{recording ? "● RECORDING" : status}</div>
            </div>

            <div className="controls">
              {!recording ? <button className="btn btn-primary" onClick={startRecording}><Circle size={15} fill="currentColor"/> Start recording</button> : <button className="btn btn-danger" onClick={finishRecording}><Square size={14} fill="currentColor"/> Stop recording</button>}
              <button className="btn btn-quiet" onClick={reset} disabled={recording && elapsed === 0}><RotateCcw size={14}/> Reset</button>
              {hasRecording && downloadUrl && <a className="btn" href={downloadUrl} download={downloadName}><Download size={14}/> Download {mode === "video" ? "video" : "audio"}</a>}
            </div>

            <div className="settings">
              <div className="setting-copy"><strong>Live English captions</strong><span>{recognitionAvailable ? "Show recognised speech as you speak" : "Live captions are not supported by this browser"}</span></div>
              <button className={`toggle ${captionsOn ? "on" : ""}`} role="switch" aria-checked={captionsOn} aria-label="Toggle live captions" onClick={() => { const v = !captionsOn; setCaptionsOn(v); captionRef.current = v; if (!v) stopRecognition(); else if (recordingRef.current) startRecognition(); }}><span/></button>
            </div>

            <div className="caption-box">
              <div className="caption-heading"><span><Captions size={13} style={{display:"inline",verticalAlign:"middle",marginRight:6}}/>LIVE TRANSCRIPTION</span><span>{recording && captionsOn ? <><i className="status-dot"/> LISTENING</> : "ENGLISH"}</span></div>
              <div className="caption-text">{transcript || interim ? <>{transcript}{transcript && interim ? " " : ""}<span style={{color:"#8b9990"}}>{interim}</span></> : <span className="caption-hint">{captionsOn ? "Your recognised speech will appear here while you speak." : "Live captions are switched off. You can still record."}</span>}</div>
              {!recognitionAvailable && captionsOn && <div className="caption-hint">This browser does not support built-in live speech recognition. Use a recent version of Google Chrome or Microsoft Edge for this prototype.</div>}
            </div>
            {error && <div className="notice" role="alert" style={{marginTop:12,color:"#9e4545",background:"#fff3f2"}}><AlertCircle size={14} style={{display:"inline",marginRight:6,verticalAlign:"middle"}}/>{error}</div>}
            <div className="caption-hint" style={{marginTop:12}}>Keep this tab open while recording. Your recording is processed in this browser and is not uploaded to a server.</div>
          </div>
        </section>

        <aside className="side-stack">
          <section className="panel">
            <div className="panel-head"><div className="panel-title">Your transcript</div><div className="pill"><FileText size={13}/> Editable</div></div>
            <div className="panel-body">
              <textarea className="transcript-area" value={transcript} onChange={e => { setTranscript(e.target.value); transcriptRef.current = e.target.value; }} placeholder="Your transcript will appear here. You can edit the text after recording." aria-label="Editable transcript"/>
              <div className="controls" style={{flexWrap:"wrap"}}>
                <button className="btn btn-primary" onClick={copyTranscript} disabled={!transcript.trim()}>{copied ? <Check size={14}/> : <Copy size={14}/>} {copied ? "Copied" : "Copy text"}</button>
                <button className="btn" onClick={() => downloadTranscript("txt")} disabled={!transcript.trim()}><Download size={14}/> TXT</button>
                <button className="btn" onClick={() => downloadTranscript("doc")} disabled={!transcript.trim()}><Download size={14}/> Word</button>
              </div>
              <div className="notice" style={{marginTop:15}}>Review and correct the transcript before copying it. Recognition accuracy depends on your microphone, browser and speaking conditions.</div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><div className="panel-title">How it works</div></div>
            <div className="panel-body">
              <div className="steps">
                <div className="step"><div className="step-icon"><Camera size={15}/></div><div><strong>Choose your mode</strong><span>Record video with your camera or switch to microphone-only voice mode.</span></div></div>
                <div className="step"><div className="step-icon"><Circle size={14}/></div><div><strong>Start speaking</strong><span>Allow device access and record for up to one hour.</span></div></div>
                <div className="step"><div className="step-icon"><Captions size={15}/></div><div><strong>See your words</strong><span>Enable captions to follow the English transcript as you speak.</span></div></div>
                <div className="step"><div className="step-icon"><Download size={15}/></div><div><strong>Keep your practice</strong><span>Download your recording and copy or export your transcript.</span></div></div>
              </div>
            </div>
          </section>
        </aside>
      </div>
      <footer className="footer">Speaking practice · English speaking workspace<br/>Recordings stay in your browser. Microphone and camera access are requested only when you start recording.</footer>
    </main>
  );
}