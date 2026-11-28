'use client';

import { useEffect, useRef, useState } from 'react';

export type AiMonitoringViolationSource =
  | 'AUDIO_ACTIVITY'
  | 'CAMERA_OCCLUDED'
  | 'NO_FACE'
  | 'MULTIPLE_FACES';

export interface AiMonitoringViolation {
  source: AiMonitoringViolationSource;
  detail: string;
}

export interface UseExamAiMonitoringOptions {
  enabled: boolean;
  stream: MediaStream | null;
  onViolation: (violation: AiMonitoringViolation) => void;
}

export interface UseExamAiMonitoringResult {
  monitoringActive: boolean;
  lastCheckAt: number | null;
}

const VIDEO_CHECK_INTERVAL_MS = 2_500;
const AUDIO_CHECK_INTERVAL_MS = 500;
const AUDIO_COOLDOWN_MS = 12_000;
const VIDEO_COOLDOWN_MS = 15_000;
const LUMINANCE_OCCLUSION_THRESHOLD = 8;
const CONSECUTIVE_OCCLUDED_CHECKS = 3;
const CONSECUTIVE_NO_FACE_CHECKS = 3;
const AUDIO_ENERGY_THRESHOLD = 32;
const CONSECUTIVE_AUDIO_SPIKES = 3;
const SAMPLE_CANVAS_WIDTH = 64;
const SAMPLE_CANVAS_HEIGHT = 48;

interface MediaPipeFaceDetector {
  detectForVideo(video: HTMLVideoElement, timestampMs: number): { detections?: unknown[] };
  close?: () => void;
}

interface MediaPipeTasksVisionModule {
  FilesetResolver?: {
    forVisionTasks: (wasmPath: string) => Promise<unknown>;
  };
  FaceDetector?: {
    createFromOptions: (
      vision: unknown,
      options: {
        baseOptions: { modelAssetPath: string; delegate?: 'GPU' | 'CPU' };
        runningMode: 'VIDEO';
        minDetectionConfidence?: number;
      },
    ) => Promise<MediaPipeFaceDetector>;
  };
}

/**
 * Computes average perceptual luminance (0-255) across an RGBA pixel buffer.
 */
export function computeAverageLuminance(rgba: Uint8ClampedArray): number {
  const pixelCount = Math.floor(rgba.length / 4);
  if (pixelCount === 0) return 0;

  let total = 0;
  for (let i = 0; i < pixelCount * 4; i += 4) {
    const r = rgba[i] ?? 0;
    const g = rgba[i + 1] ?? 0;
    const b = rgba[i + 2] ?? 0;
    total += 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  return total / pixelCount;
}

/**
 * Computes average speech-band FFT magnitude (0-255) from Web Audio frequency data.
 */
export function computeAverageAudioEnergy(
  bins: Uint8Array,
  sampleRate = 48_000,
  fftSize = 512,
): number {
  if (bins.length === 0) return 0;

  const binHz = sampleRate > 0 && fftSize > 0 ? sampleRate / fftSize : 0;
  const startBin = binHz > 0 ? Math.max(0, Math.floor(300 / binHz)) : 0;
  const endBin = binHz > 0 ? Math.min(bins.length, Math.ceil(3_400 / binHz)) : bins.length;
  const from = startBin < endBin ? startBin : 0;
  const to = startBin < endBin ? endBin : bins.length;

  let sum = 0;
  for (let i = from; i < to; i += 1) {
    sum += bins[i] ?? 0;
  }
  return sum / Math.max(1, to - from);
}

/**
 * Dynamically attempts to load `@mediapipe/tasks-vision` at runtime without creating
 * a build-time dependency for Next.js / Turbopack when the package is not installed.
 */
async function tryLoadMediaPipeFaceDetector(): Promise<MediaPipeFaceDetector | null> {
  try {
    const pkgName = ['@mediapipe', 'tasks-vision'].join('/');
    const visionMod = (await import(
      /* webpackIgnore: true */ pkgName
    )) as MediaPipeTasksVisionModule;
    if (!visionMod.FilesetResolver?.forVisionTasks || !visionMod.FaceDetector?.createFromOptions) {
      return null;
    }
    const wasmRoot = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm';
    const modelUrl =
      'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
    const vision = await visionMod.FilesetResolver.forVisionTasks(wasmRoot);
    return await visionMod.FaceDetector.createFromOptions(vision, {
      baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
      runningMode: 'VIDEO',
      minDetectionConfidence: 0.5,
    });
  } catch {
    return null;
  }
}

/**
 * Runs browser-side Tier-2 AI monitoring (audio VAD + offscreen video occlusion/face checks)
 * on the active exam media stream and cleans up all timers, audio contexts, and offscreen nodes.
 */
export function useExamAiMonitoring({
  enabled,
  stream,
  onViolation,
}: UseExamAiMonitoringOptions): UseExamAiMonitoringResult {
  const [monitoringActive, setMonitoringActive] = useState(false);
  const [lastCheckAt, setLastCheckAt] = useState<number | null>(null);

  const onViolationRef = useRef(onViolation);
  onViolationRef.current = onViolation;

  useEffect(() => {
    if (!enabled || !stream) {
      setMonitoringActive(false);
      return;
    }

    const audioTracks = stream.getAudioTracks();
    const videoTracks = stream.getVideoTracks();
    if (audioTracks.length === 0 && videoTracks.length === 0) {
      setMonitoringActive(false);
      return;
    }

    let cancelled = false;
    setMonitoringActive(true);

    // --- Audio VAD state ---
    let audioCtx: AudioContext | null = null;
    let audioSource: MediaStreamAudioSourceNode | null = null;
    let analyser: AnalyserNode | null = null;
    let audioInterval: ReturnType<typeof setInterval> | null = null;
    let audioSpikeStreak = 0;
    let audioTickCount = 0;
    let lastAudioViolationAt = 0;

    if (audioTracks.length > 0 && typeof window !== 'undefined') {
      try {
        const AudioContextCtor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

        if (AudioContextCtor) {
          audioCtx = new AudioContextCtor();
          const audioOnlyStream = new MediaStream(audioTracks);
          audioSource = audioCtx.createMediaStreamSource(audioOnlyStream);
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 512;
          analyser.smoothingTimeConstant = 0.6;
          audioSource.connect(analyser);

          if (audioCtx.state === 'suspended') {
            void audioCtx.resume().catch(() => undefined);
          }

          const freqData = new Uint8Array(analyser.frequencyBinCount);
          const activeAnalyser = analyser;
          const activeAudioCtx = audioCtx;

          audioInterval = setInterval(() => {
            if (cancelled) return;
            activeAnalyser.getByteFrequencyData(freqData);
            const energy = computeAverageAudioEnergy(
              freqData,
              activeAudioCtx.sampleRate,
              activeAnalyser.fftSize,
            );
            audioTickCount += 1;

            if (videoTracks.length === 0 && audioTickCount % 5 === 0) {
              setLastCheckAt(Date.now());
            }

            if (energy > AUDIO_ENERGY_THRESHOLD) {
              audioSpikeStreak += 1;
              const now = Date.now();
              if (
                audioSpikeStreak >= CONSECUTIVE_AUDIO_SPIKES &&
                now - lastAudioViolationAt >= AUDIO_COOLDOWN_MS
              ) {
                lastAudioViolationAt = now;
                audioSpikeStreak = 0;
                onViolationRef.current({
                  source: 'AUDIO_ACTIVITY',
                  detail: 'Sustained voice/audio activity detected',
                });
              }
            } else {
              audioSpikeStreak = 0;
            }
          }, AUDIO_CHECK_INTERVAL_MS);
        }
      } catch {
        // Web Audio unavailable or blocked in headless environment
      }
    }

    // --- Video Presence / Occlusion / Optional MediaPipe Face Check ---
    let videoEl: HTMLVideoElement | null = null;
    let canvasEl: HTMLCanvasElement | null = null;
    let videoInterval: ReturnType<typeof setInterval> | null = null;
    let faceDetector: MediaPipeFaceDetector | null = null;
    let darkStreak = 0;
    let noFaceStreak = 0;
    let lastVideoViolationAt = 0;

    if (videoTracks.length > 0 && typeof document !== 'undefined') {
      videoEl = document.createElement('video');
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.autoplay = true;
      videoEl.srcObject = new MediaStream(videoTracks);
      void videoEl.play().catch(() => undefined);

      canvasEl = document.createElement('canvas');
      canvasEl.width = SAMPLE_CANVAS_WIDTH;
      canvasEl.height = SAMPLE_CANVAS_HEIGHT;
      const ctx = canvasEl.getContext('2d', { willReadFrequently: true });

      void tryLoadMediaPipeFaceDetector().then((detector) => {
        if (!detector) return;
        if (cancelled) {
          detector.close?.();
          return;
        }
        faceDetector = detector;
      });

      const activeVideo = videoEl;
      const activeCanvas = canvasEl;

      videoInterval = setInterval(() => {
        if (cancelled || !ctx) return;
        const now = Date.now();
        setLastCheckAt(now);

        if (
          activeVideo.readyState < 2 ||
          activeVideo.videoWidth === 0 ||
          activeVideo.videoHeight === 0
        ) {
          return;
        }

        ctx.drawImage(activeVideo, 0, 0, activeCanvas.width, activeCanvas.height);
        const frame = ctx.getImageData(0, 0, activeCanvas.width, activeCanvas.height);
        const avgLuminance = computeAverageLuminance(frame.data);

        if (avgLuminance < LUMINANCE_OCCLUSION_THRESHOLD) {
          darkStreak += 1;
          noFaceStreak = 0;
          if (
            darkStreak >= CONSECUTIVE_OCCLUDED_CHECKS &&
            now - lastVideoViolationAt >= VIDEO_COOLDOWN_MS
          ) {
            lastVideoViolationAt = now;
            darkStreak = 0;
            onViolationRef.current({
              source: 'CAMERA_OCCLUDED',
              detail: 'Camera occluded or dark feed detected (NO_FACE)',
            });
          }
          return;
        }

        darkStreak = 0;

        if (faceDetector) {
          try {
            const result = faceDetector.detectForVideo(activeVideo, performance.now());
            const faceCount = result.detections?.length ?? 0;
            if (faceCount === 0) {
              noFaceStreak += 1;
              if (
                noFaceStreak >= CONSECUTIVE_NO_FACE_CHECKS &&
                now - lastVideoViolationAt >= VIDEO_COOLDOWN_MS
              ) {
                lastVideoViolationAt = now;
                noFaceStreak = 0;
                onViolationRef.current({
                  source: 'NO_FACE',
                  detail: 'No face visible in camera frame',
                });
              }
            } else if (faceCount > 1) {
              noFaceStreak = 0;
              if (now - lastVideoViolationAt >= VIDEO_COOLDOWN_MS) {
                lastVideoViolationAt = now;
                onViolationRef.current({
                  source: 'MULTIPLE_FACES',
                  detail: 'Multiple faces detected in camera frame',
                });
              }
            } else {
              noFaceStreak = 0;
            }
          } catch {
            // Ignore transient detector errors on frame transition
          }
        }
      }, VIDEO_CHECK_INTERVAL_MS);
    }

    return () => {
      cancelled = true;
      setMonitoringActive(false);

      if (audioInterval) clearInterval(audioInterval);
      if (videoInterval) clearInterval(videoInterval);

      if (audioSource) {
        try {
          audioSource.disconnect();
        } catch {
          // Ignore disconnect errors on already-closed nodes
        }
      }
      if (analyser) {
        try {
          analyser.disconnect();
        } catch {
          // Ignore disconnect errors on already-closed nodes
        }
      }
      if (audioCtx) {
        void audioCtx.close().catch(() => undefined);
      }

      if (videoEl) {
        videoEl.pause();
        videoEl.srcObject = null;
        videoEl.remove();
      }
      if (canvasEl) {
        canvasEl.width = 0;
        canvasEl.height = 0;
        canvasEl.remove();
      }
      if (faceDetector) {
        try {
          faceDetector.close?.();
        } catch {
          // Ignore detector cleanup error
        }
      }
    };
  }, [enabled, stream]);

  return {
    monitoringActive,
    lastCheckAt,
  };
}
