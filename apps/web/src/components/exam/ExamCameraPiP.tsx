'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from 'livekit-client';
import { ArrowsInSimpleIcon } from '@phosphor-icons/react/dist/ssr/ArrowsInSimple';
import { ArrowsOutSimpleIcon } from '@phosphor-icons/react/dist/ssr/ArrowsOutSimple';
import { ArrowsClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowsClockwise';
import { CameraIcon } from '@phosphor-icons/react/dist/ssr/Camera';
import { DotsSixIcon } from '@phosphor-icons/react/dist/ssr/DotsSix';
import { MonitorIcon } from '@phosphor-icons/react/dist/ssr/Monitor';
import { VideoCameraIcon } from '@phosphor-icons/react/dist/ssr/VideoCamera';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { clampFloatingPanelPosition, type FloatingPanelPosition } from './exam-helpers';
import type { ExamMode } from './types';

interface RoomTokenResponse {
  token: string;
  roomId: string;
  organizationId: string;
  livekitUrl: string;
  livekitConfigured: boolean;
}

export interface ExamCameraPiPProps {
  examMode: ExamMode;
  organizationId?: string;
  roomId?: string | null;
  requireCamera: boolean;
  requireScreenShare: boolean;
  cameraStream: MediaStream | null;
  screenStream: MediaStream | null;
  isLocked?: boolean;
  aiMonitoringActive?: boolean;
  onLivekitStateChange?: (state: 'disconnected' | 'connecting' | 'connected' | 'error') => void;
}

const DEFAULT_ORG_ID = '10000000-0000-4000-8000-000000000001';
const CAMERA_POSITION_STORAGE_KEY = 'mentrily:exam-camera-position';

export function ExamCameraPiP({
  examMode,
  organizationId,
  roomId,
  requireCamera,
  requireScreenShare,
  cameraStream,
  screenStream,
  isLocked = false,
  aiMonitoringActive = false,
  onLivekitStateChange,
}: ExamCameraPiPProps) {
  const [minimized, setMinimized] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(cameraStream);
  const [hrVideoActive, setHrVideoActive] = useState(false);
  const [screenPublished, setScreenPublished] = useState(Boolean(screenStream));
  const [lkStatus, setLkStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  const [activeFeed, setActiveFeed] = useState<'interviewer' | 'candidate'>(
    examMode === 'hr_live_interview' ? 'interviewer' : 'candidate',
  );
  const [position, setPosition] = useState<FloatingPanelPosition | null>(null);
  const [dragging, setDragging] = useState(false);

  const floatingRef = useRef<HTMLDivElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ownedStreamRef = useRef<MediaStream | null>(null);
  const dragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null);

  useEffect(() => {
    setLocalStream(cameraStream);
  }, [cameraStream]);

  useEffect(() => {
    setActiveFeed(examMode === 'hr_live_interview' ? 'interviewer' : 'candidate');
  }, [examMode]);

  useEffect(() => {
    onLivekitStateChange?.(lkStatus);
  }, [lkStatus, onLivekitStateChange]);

  // AI Proctored mode: bind candidate local camera stream (acquire if needed when requireCamera=true)
  useEffect(() => {
    if (examMode !== 'ai_proctored' || isLocked) return;
    let active = true;

    const attachLocal = async () => {
      if (cameraStream) {
        setLocalStream(cameraStream);
        return;
      }
      if (!requireCamera) return;
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        ownedStreamRef.current = stream;
        setLocalStream(stream);
      } catch {
        // Camera unavailable or permission denied in preview environment
      }
    };

    void attachLocal();

    return () => {
      active = false;
      if (ownedStreamRef.current) {
        ownedStreamRef.current.getTracks().forEach((t) => t.stop());
        ownedStreamRef.current = null;
      }
    };
  }, [cameraStream, examMode, isLocked, requireCamera]);

  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    el.srcObject = localStream;
  }, [localStream]);

  useEffect(() => {
    const placeAndClamp = () => {
      const panel = floatingRef.current;
      if (!panel) return;
      const rect = panel.getBoundingClientRect();
      setPosition((current) => {
        let stored: FloatingPanelPosition | null = null;
        if (!current) {
          try {
            const raw = window.sessionStorage.getItem(CAMERA_POSITION_STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) as Partial<FloatingPanelPosition> : null;
            if (typeof parsed?.x === 'number' && typeof parsed.y === 'number') {
              stored = { x: parsed.x, y: parsed.y };
            }
          } catch {
            stored = null;
          }
        }
        return clampFloatingPanelPosition(
          current ?? stored ?? {
            x: window.innerWidth - rect.width - 24,
            y: window.innerHeight - rect.height - 88,
          },
          { width: window.innerWidth, height: window.innerHeight },
          { width: rect.width, height: rect.height },
        );
      });
    };

    const frame = window.requestAnimationFrame(placeAndClamp);
    window.addEventListener('resize', placeAndClamp);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', placeAndClamp);
    };
  }, [minimized]);

  useEffect(() => {
    if (!position) return;
    try {
      window.sessionStorage.setItem(CAMERA_POSITION_STORAGE_KEY, JSON.stringify(position));
    } catch {
      // Session storage may be disabled in hardened exam browsers.
    }
  }, [position]);

  // HR Live Interview mode: connect to LiveKit Cloud Room, publish candidate camera + optional screen share,
  // and render HR's live remote camera video track inside the exact PiP slot.
  useEffect(() => {
    if (examMode !== 'hr_live_interview' || isLocked) {
      setLkStatus('disconnected');
      setHrVideoActive(false);
      return;
    }

    const effectiveOrgId = organizationId ?? DEFAULT_ORG_ID;
    const effectiveRoomId = (roomId && roomId.trim()) || 'mentrily-hr-interview-room';
    let cancelled = false;
    let room: Room | null = null;
    const attachedTracks = new Set<RemoteTrack>();

    const syncRemoteTrackState = (activeRoom: Room) => {
      let hasRemoteCamera = false;
      for (const participant of activeRoom.remoteParticipants.values()) {
        for (const pub of participant.videoTrackPublications.values()) {
          if (pub.isSubscribed && pub.track && pub.source !== Track.Source.ScreenShare) {
            hasRemoteCamera = true;
          }
        }
      }
      setHrVideoActive(hasRemoteCamera);
    };

    const connectLivekit = async () => {
      setLkStatus('connecting');
      try {
        const tokenRes = await authorizedApiFetch(
          `/v1/commerce/video/sessions/${encodeURIComponent(effectiveRoomId)}/token`,
          {
            method: 'POST',
            body: JSON.stringify({
              organizationId: effectiveOrgId,
              mode: 'hr_interview',
              participantName: 'Candidate',
            }),
          },
        );
        if (!tokenRes.ok) {
          throw new Error(`Token request failed (${tokenRes.status})`);
        }
        const tokenInfo = (await tokenRes.json()) as RoomTokenResponse;
        if (cancelled) return;

        if (!tokenInfo.livekitConfigured || !tokenInfo.token || !tokenInfo.livekitUrl.startsWith('wss://')) {
          setLkStatus('disconnected');
          return;
        }

        room = new Room({ adaptiveStream: true, dynacast: true });

        room.on(RoomEvent.ConnectionStateChanged, (state) => {
          if (cancelled) return;
          if (state === ConnectionState.Connected) setLkStatus('connected');
          else if (state === ConnectionState.Connecting || state === ConnectionState.Reconnecting) {
            setLkStatus('connecting');
          } else setLkStatus('disconnected');
        });

        room.on(
          RoomEvent.TrackSubscribed,
          (track: RemoteTrack, publication: RemoteTrackPublication, _participant: RemoteParticipant) => {
            if (cancelled) return;
            if (track.kind === Track.Kind.Video && publication.source !== Track.Source.ScreenShare) {
              if (remoteVideoRef.current) {
                track.attach(remoteVideoRef.current);
                attachedTracks.add(track);
                setHrVideoActive(true);
              }
            } else if (track.kind === Track.Kind.Audio && audioRef.current) {
              track.attach(audioRef.current);
              attachedTracks.add(track);
            }
          },
        );

        room.on(
          RoomEvent.TrackUnsubscribed,
          (track: RemoteTrack, _publication: RemoteTrackPublication, _participant: RemoteParticipant) => {
            if (remoteVideoRef.current && track.kind === Track.Kind.Video) {
              track.detach(remoteVideoRef.current);
            }
            if (audioRef.current && track.kind === Track.Kind.Audio) {
              track.detach(audioRef.current);
            }
            attachedTracks.delete(track);
            if (room) syncRemoteTrackState(room);
          },
        );

        room.on(RoomEvent.ParticipantDisconnected, () => {
          if (room) syncRemoteTrackState(room);
        });

        await room.connect(tokenInfo.livekitUrl, tokenInfo.token);
        if (cancelled) {
          await room.disconnect();
          return;
        }
        setLkStatus('connected');

        // Publish candidate's local camera
        if (requireCamera) {
          try {
            const camTrack = cameraStream?.getVideoTracks()[0];
            if (camTrack && camTrack.readyState === 'live') {
              await room.localParticipant.publishTrack(camTrack, { source: Track.Source.Camera });
            } else {
              await room.localParticipant.setCameraEnabled(true);
            }
            const micTrack = cameraStream?.getAudioTracks()[0];
            if (micTrack && micTrack.readyState === 'live') {
              await room.localParticipant.publishTrack(micTrack, { source: Track.Source.Microphone });
            } else {
              await room.localParticipant.setMicrophoneEnabled(true).catch(() => undefined);
            }
          } catch {
            // Non-fatal if camera hardware unavailable
          }
        }

        // Publish candidate's screen share track if requireScreenShare is true
        if (requireScreenShare) {
          try {
            const existingScreenTrack = screenStream?.getVideoTracks()[0];
            if (existingScreenTrack && existingScreenTrack.readyState === 'live') {
              await room.localParticipant.publishTrack(existingScreenTrack, {
                source: Track.Source.ScreenShare,
              });
              setScreenPublished(true);
            } else {
              await room.localParticipant.setScreenShareEnabled(true);
              setScreenPublished(true);
            }
          } catch {
            setScreenPublished(false);
          }
        }
      } catch {
        if (!cancelled) {
          setLkStatus('error');
        }
      }
    };

    void connectLivekit();

    return () => {
      cancelled = true;
      for (const track of attachedTracks) {
        track.detach();
      }
      attachedTracks.clear();
      if (room) {
        void room.disconnect();
      }
    };
  }, [cameraStream, examMode, isLocked, organizationId, requireCamera, requireScreenShare, roomId, screenStream]);

  const pillLabel = examMode === 'hr_live_interview' ? 'HR Live Camera' : 'Proctoring Active';
  const hasAiVideo = examMode === 'ai_proctored' && Boolean(localStream);
  const showingInterviewer = examMode === 'hr_live_interview' && activeFeed === 'interviewer';
  const activeFeedReady = showingInterviewer ? hrVideoActive : Boolean(localStream);
  const showPlaceholder = examMode === 'ai_proctored' ? !hasAiVideo : !activeFeedReady;

  const updatePosition = (next: FloatingPanelPosition) => {
    const rect = floatingRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition(
      clampFloatingPanelPosition(
        next,
        { width: window.innerWidth, height: window.innerHeight },
        { width: rect.width, height: rect.height },
      ),
    );
  };

  const resetPosition = () => {
    const rect = floatingRef.current?.getBoundingClientRect();
    if (!rect) return;
    updatePosition({
      x: window.innerWidth - rect.width - 24,
      y: window.innerHeight - rect.height - 88,
    });
  };

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    const rect = event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };

  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    updatePosition({ x: event.clientX - drag.offsetX, y: event.clientY - drag.offsetY });
  };

  const stopDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setDragging(false);
  };

  const moveWithKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && event.key === 'Home') {
      event.preventDefault();
      resetPosition();
      return;
    }
    if (
      event.target !== event.currentTarget ||
      !position ||
      !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)
    ) return;
    event.preventDefault();
    const step = event.shiftKey ? 4 : 16;
    updatePosition({
      x: position.x + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0),
      y: position.y + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0),
    });
  };

  return (
    <div
      ref={floatingRef}
      style={position ? { transform: `translate3d(${position.x}px, ${position.y}px, 0)` } : undefined}
      className={`fixed left-0 top-0 z-[90] flex touch-none flex-col items-end gap-2 rounded-[1.2rem] outline-none transition-[filter,opacity] duration-150 focus-visible:ring-4 focus-visible:ring-primary/30 ${
        dragging ? 'cursor-grabbing' : 'cursor-grab'
      } ${position ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
      data-testid="exam-camera-pip"
      tabIndex={0}
      role="group"
      aria-label="Movable exam camera. Drag it or use arrow keys to reposition. Press Home to return it to the corner."
      title="Drag camera · double-click to return to corner"
      onKeyDown={moveWithKeyboard}
      onDoubleClick={(event) => {
        if (!(event.target as HTMLElement).closest('button')) resetPosition();
      }}
      onPointerDown={startDrag}
      onPointerMove={moveDrag}
      onPointerUp={stopDrag}
      onPointerCancel={stopDrag}
    >
      <audio ref={audioRef} autoPlay className="hidden" />

      {/* Always keep <video> mounted in DOM even when minimized (clean mentrily-test PiP) */}
      <div
        className={
          minimized
            ? 'pointer-events-none absolute size-0 overflow-hidden opacity-0'
            : `group/cam pointer-events-auto relative h-28 w-40 overflow-hidden rounded-[1.15rem] bg-slate-950 text-white ring-1 ring-black/10 transition-[width,height,opacity,box-shadow] duration-200 sm:h-36 sm:w-52 ${
                dragging
                  ? 'shadow-[0_24px_60px_rgba(15,23,42,0.42)]'
                  : 'shadow-[0_16px_42px_rgba(15,23,42,0.28),0_2px_8px_rgba(15,23,42,0.16)]'
              }`
        }
        aria-hidden={minimized}
      >
        <video
          ref={localVideoRef}
          autoPlay
          muted
          playsInline
          className={`absolute inset-0 block h-full w-full scale-x-[-1] object-cover transition-[opacity,filter,transform] duration-300 ease-out ${
            !showingInterviewer && localStream ? 'opacity-100 blur-0' : 'pointer-events-none scale-[1.025] opacity-0 blur-[2px]'
          }`}
        />
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className={`absolute inset-0 block h-full w-full object-cover transition-[opacity,filter,transform] duration-300 ease-out ${
            showingInterviewer && hrVideoActive ? 'opacity-100 blur-0' : 'pointer-events-none scale-[1.025] opacity-0 blur-[2px]'
          }`}
        />

        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/55 via-black/15 to-transparent" />

        {showPlaceholder && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[radial-gradient(circle_at_50%_35%,rgba(111,51,240,0.28),transparent_55%),linear-gradient(145deg,#17121f,#25172f)] px-3 text-center">
            <span className="grid size-8 place-items-center rounded-full border border-white/10 bg-white/[0.07] shadow-inner">
              <VideoCameraIcon weight="duotone" className="size-4.5 text-violet-200" />
            </span>
            <span className="text-[10px] font-semibold leading-tight text-slate-200">
              {examMode === 'hr_live_interview'
                ? showingInterviewer
                  ? 'Waiting for interviewer…'
                  : requireCamera
                    ? 'Your camera is starting…'
                    : 'Your camera is optional'
                : requireCamera
                  ? 'Camera standby'
                  : 'Camera optional'}
            </span>
          </div>
        )}

        <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full border border-white/10 bg-black/25 px-2.5 py-0.5 text-white/65 opacity-30 backdrop-blur-md transition-opacity duration-150 group-hover/cam:opacity-100">
          <DotsSixIcon weight="bold" className="size-3.5" />
        </div>

        {/* Subtle minimize toggle */}
        <button
          type="button"
          onClick={() => setMinimized(true)}
          aria-label="Minimize camera PiP"
          title="Minimize Camera Preview"
          className="absolute right-1.5 top-1.5 grid size-8 place-items-center rounded-full border border-white/10 bg-black/25 text-white/75 opacity-70 shadow-sm backdrop-blur-lg transition-[transform,background-color,color,opacity] duration-150 hover:bg-black/45 hover:text-white hover:opacity-100 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 group-hover/cam:opacity-100"
        >
          <ArrowsInSimpleIcon weight="bold" className="size-3" />
        </button>

        {examMode === 'hr_live_interview' && (
          <button
            type="button"
            onClick={() => setActiveFeed((feed) => (feed === 'interviewer' ? 'candidate' : 'interviewer'))}
            aria-label={`Show ${showingInterviewer ? 'your camera' : 'interviewer camera'}`}
            title={`Switch to ${showingInterviewer ? 'your camera' : 'interviewer camera'}`}
            className="group/switch absolute right-10 top-1.5 inline-flex size-8 items-center justify-center rounded-full border border-white/10 bg-black/15 text-white/65 opacity-60 shadow-sm backdrop-blur-lg transition-[transform,background-color,border-color,color,opacity] duration-150 hover:scale-105 hover:border-white/25 hover:bg-black/35 hover:text-white hover:opacity-100 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:opacity-100 group-hover/cam:opacity-90"
          >
            <ArrowsClockwiseIcon weight="bold" className="size-3.5 transition-transform duration-300 ease-out group-hover/switch:rotate-180 sm:size-4" />
          </button>
        )}

        {aiMonitoringActive && (
          <span className="sr-only" data-testid="ai-monitor-active-indicator">
            AI Monitor Active
          </span>
        )}
      </div>

      {minimized && (
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="pointer-events-auto inline-flex min-h-10 items-center gap-2 rounded-full border border-white/15 bg-slate-950/75 px-3.5 py-2 text-[11px] font-bold text-white shadow-[0_14px_36px_rgba(15,23,42,0.32)] backdrop-blur-xl transition-[transform,background-color,box-shadow] duration-150 hover:-translate-y-0.5 hover:bg-slate-900/85 hover:shadow-[0_18px_42px_rgba(15,23,42,0.38)] active:translate-y-0"
        >
          <span className="size-2 rounded-full bg-emerald-400 animate-pulse" />
          <CameraIcon weight="duotone" className="size-3.5 text-slate-300" />
          <span>{aiMonitoringActive ? 'Proctoring Active' : pillLabel}</span>
          <ArrowsOutSimpleIcon weight="bold" className="size-3 text-slate-400" />
        </button>
      )}
    </div>
  );
}
