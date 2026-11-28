'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from 'livekit-client';
import { CameraIcon } from '@phosphor-icons/react/dist/ssr/Camera';
import { MicrophoneIcon } from '@phosphor-icons/react/dist/ssr/Microphone';
import { MicrophoneSlashIcon } from '@phosphor-icons/react/dist/ssr/MicrophoneSlash';
import { MonitorIcon } from '@phosphor-icons/react/dist/ssr/Monitor';
import { StopCircleIcon } from '@phosphor-icons/react/dist/ssr/StopCircle';
import { VideoCameraIcon } from '@phosphor-icons/react/dist/ssr/VideoCamera';
import { authorizedApiFetch } from '@/lib/supabase/browser';
import { toast } from 'sonner';

interface RoomTokenResponse {
  token: string;
  roomId: string;
  organizationId: string;
  livekitUrl: string;
  livekitConfigured: boolean;
}

export interface HrLiveCameraMonitorProps {
  organizationId?: string;
  defaultRoomId?: string;
  title?: string;
}

const DEFAULT_ORG_ID = '10000000-0000-4000-8000-000000000001';

export function HrLiveCameraMonitor({
  organizationId,
  defaultRoomId = 'acme-voice-stage-01',
  title = 'HR Live Interview Camera & Screen Monitor',
}: HrLiveCameraMonitorProps) {
  const [roomId, setRoomId] = useState(defaultRoomId);
  const [status, setStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'preview'>('disconnected');
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [remoteCameraActive, setRemoteCameraActive] = useState(false);
  const [remoteScreenActive, setRemoteScreenActive] = useState(false);
  const [remoteCount, setRemoteCount] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  const hrVideoRef = useRef<HTMLVideoElement | null>(null);
  const candidateCamRef = useRef<HTMLVideoElement | null>(null);
  const candidateScreenRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const roomRef = useRef<Room | null>(null);
  const localPreviewStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (status === 'disconnected' && defaultRoomId.trim()) {
      setRoomId(defaultRoomId.trim());
    }
  }, [defaultRoomId, status]);

  const stopLocalPreview = useCallback(() => {
    if (localPreviewStreamRef.current) {
      localPreviewStreamRef.current.getTracks().forEach((t) => t.stop());
      localPreviewStreamRef.current = null;
    }
    if (hrVideoRef.current) {
      hrVideoRef.current.srcObject = null;
    }
  }, []);

  const disconnectMonitor = useCallback(async () => {
    if (roomRef.current) {
      await roomRef.current.disconnect();
      roomRef.current = null;
    }
    stopLocalPreview();
    setRemoteCameraActive(false);
    setRemoteScreenActive(false);
    setRemoteCount(0);
    setStatus('disconnected');
  }, [stopLocalPreview]);

  useEffect(() => {
    return () => {
      void disconnectMonitor();
    };
  }, [disconnectMonitor]);

  const joinMonitor = async () => {
    const cleanRoomId = roomId.trim();
    if (!/^[a-z0-9][a-z0-9-]{2,96}$/.test(cleanRoomId)) {
      toast.error('Enter a valid lowercase LiveKit Room ID (e.g. acme-voice-stage-01).');
      return;
    }

    await disconnectMonitor();
    setStatus('connecting');
    setNotice(null);

    try {
      const effectiveOrgId = organizationId ?? DEFAULT_ORG_ID;
      const tokenRes = await authorizedApiFetch(
        `/v1/commerce/video/sessions/${encodeURIComponent(cleanRoomId)}/token`,
        {
          method: 'POST',
          body: JSON.stringify({
            organizationId: effectiveOrgId,
            mode: 'hr_interview',
            participantName: 'HR Interviewer',
          }),
        },
      );

      let tokenInfo: RoomTokenResponse | null = null;
      if (tokenRes.ok) {
        tokenInfo = (await tokenRes.json()) as RoomTokenResponse;
      }

      if (!tokenInfo || !tokenInfo.livekitConfigured || !tokenInfo.livekitUrl.startsWith('wss://')) {
        // Local preview fallback when LiveKit Cloud credentials are not set
        if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            localPreviewStreamRef.current = stream;
            if (hrVideoRef.current) hrVideoRef.current.srcObject = stream;
          } catch {
            // No hardware camera available
          }
        }
        setStatus('preview');
        setNotice(
          tokenInfo
            ? 'LiveKit Cloud keys unconfigured — running local HR camera preview.'
            : 'Start apps/api on :4000 with LiveKit credentials to bridge live remote video.',
        );
        return;
      }

      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;

      const syncParticipants = () => {
        setRemoteCount(room.remoteParticipants.size);
        let hasCam = false;
        let hasScreen = false;
        for (const p of room.remoteParticipants.values()) {
          for (const pub of p.videoTrackPublications.values()) {
            if (pub.isSubscribed && pub.track) {
              if (pub.source === Track.Source.ScreenShare) hasScreen = true;
              else hasCam = true;
            }
          }
        }
        setRemoteCameraActive(hasCam);
        setRemoteScreenActive(hasScreen);
      };

      room.on(RoomEvent.ConnectionStateChanged, (state) => {
        if (state === ConnectionState.Connected) setStatus('connected');
        else if (state === ConnectionState.Connecting || state === ConnectionState.Reconnecting) {
          setStatus('connecting');
        } else {
          setStatus('disconnected');
        }
      });

      room.on(
        RoomEvent.TrackSubscribed,
        (track: RemoteTrack, publication: RemoteTrackPublication, _participant: RemoteParticipant) => {
          if (track.kind === Track.Kind.Video) {
            if (publication.source === Track.Source.ScreenShare && candidateScreenRef.current) {
              track.attach(candidateScreenRef.current);
              setRemoteScreenActive(true);
            } else if (candidateCamRef.current) {
              track.attach(candidateCamRef.current);
              setRemoteCameraActive(true);
            }
          } else if (track.kind === Track.Kind.Audio && remoteAudioRef.current) {
            track.attach(remoteAudioRef.current);
          }
          syncParticipants();
        },
      );

      room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        if (candidateCamRef.current) track.detach(candidateCamRef.current);
        if (candidateScreenRef.current) track.detach(candidateScreenRef.current);
        if (remoteAudioRef.current) track.detach(remoteAudioRef.current);
        syncParticipants();
      });

      room.on(RoomEvent.ParticipantConnected, syncParticipants);
      room.on(RoomEvent.ParticipantDisconnected, syncParticipants);

      await room.connect(tokenInfo.livekitUrl, tokenInfo.token);
      setStatus('connected');
      syncParticipants();

      // Publish HR interviewer's camera & mic so it renders in candidate's ExamCameraPiP
      try {
        await room.localParticipant.setCameraEnabled(camEnabled);
        await room.localParticipant.setMicrophoneEnabled(micEnabled);
        const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
        if (camPub?.track && hrVideoRef.current) {
          camPub.track.attach(hrVideoRef.current);
        }
      } catch {
        toast.info('Joined LiveKit room; enable camera/mic permissions to publish HR feed.');
      }

      toast.success(`Joined HR Live Camera Monitor (${cleanRoomId})`);
    } catch (err) {
      setStatus('disconnected');
      toast.error(err instanceof Error ? err.message : 'Unable to join HR Live Camera Monitor');
    }
  };

  const toggleHrCamera = async () => {
    const next = !camEnabled;
    setCamEnabled(next);
    if (roomRef.current && status === 'connected') {
      await roomRef.current.localParticipant.setCameraEnabled(next).catch(() => undefined);
    }
  };

  const toggleHrMic = async () => {
    const next = !micEnabled;
    setMicEnabled(next);
    if (roomRef.current && status === 'connected') {
      await roomRef.current.localParticipant.setMicrophoneEnabled(next).catch(() => undefined);
    }
  };

  const isActive = status === 'connected' || status === 'preview';

  return (
    <div className="rounded-2xl border border-border bg-surface p-5 space-y-4">
      <audio ref={remoteAudioRef} autoPlay className="hidden" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary">
            <VideoCameraIcon weight="duotone" className="size-4" />
            <span>{title}</span>
          </div>
          <p className="mt-1 text-xs text-muted-ink">
            Publishes HR&apos;s camera into the candidate&apos;s PiP slot and subscribes to candidate camera + screen share.
          </p>
        </div>

        <span
          className={`rounded-full px-3 py-1 font-mono text-[10px] font-bold uppercase ${
            status === 'connected'
              ? 'bg-emerald-100 text-emerald-800'
              : status === 'preview'
                ? 'bg-amber-100 text-amber-800'
                : status === 'connecting'
                  ? 'bg-sky-100 text-sky-800'
                  : 'bg-surface-muted text-muted-ink'
          }`}
        >
          {status === 'connected' ? `Live (${remoteCount} remote)` : status}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label="HR Monitor LiveKit Room ID"
          value={roomId}
          disabled={isActive || status === 'connecting'}
          onChange={(e) => setRoomId(e.target.value)}
          placeholder="hr-interview-room-01"
          className="min-w-52 flex-1 rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs disabled:opacity-60"
        />

        {!isActive ? (
          <button
            type="button"
            disabled={status === 'connecting'}
            onClick={() => void joinMonitor()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-xs hover:opacity-95 disabled:opacity-60"
          >
            <VideoCameraIcon weight="fill" className="size-4" />
            {status === 'connecting' ? 'Joining…' : 'Join HR Live Camera Monitor'}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void toggleHrCamera()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground hover:bg-surface-muted"
            >
              <CameraIcon weight="duotone" className="size-3.5 text-primary" />
              {camEnabled ? 'Cam On' : 'Cam Off'}
            </button>
            <button
              type="button"
              onClick={() => void toggleHrMic()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground hover:bg-surface-muted"
            >
              {micEnabled ? (
                <MicrophoneIcon weight="duotone" className="size-3.5 text-primary" />
              ) : (
                <MicrophoneSlashIcon weight="duotone" className="size-3.5 text-rose-600" />
              )}
              {micEnabled ? 'Mic On' : 'Mic Muted'}
            </button>
            <button
              type="button"
              onClick={() => void disconnectMonitor()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-bold text-white hover:bg-rose-700"
            >
              <StopCircleIcon weight="fill" className="size-4" />
              Leave Monitor
            </button>
          </>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
          {notice}
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-3">
        {/* HR Local Camera */}
        <div className="relative aspect-video overflow-hidden rounded-xl border border-border bg-slate-950 text-white">
          <video
            ref={hrVideoRef}
            autoPlay
            muted
            playsInline
            className={`h-full w-full scale-x-[-1] object-cover ${isActive && camEnabled ? 'block' : 'hidden'}`}
          />
          {(!isActive || !camEnabled) && (
            <div className="flex h-full flex-col items-center justify-center gap-1 p-3 text-center text-[11px] text-slate-300">
              <CameraIcon weight="duotone" className="size-6 text-slate-400" />
              <span>HR Camera (Outbound to PiP)</span>
            </div>
          )}
          <span className="absolute left-2 top-2 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-bold">
            HR Camera (You)
          </span>
        </div>

        {/* Candidate Remote Camera */}
        <div className="relative aspect-video overflow-hidden rounded-xl border border-border bg-slate-950 text-white">
          <video
            ref={candidateCamRef}
            autoPlay
            playsInline
            className={`h-full w-full object-cover ${remoteCameraActive ? 'block' : 'hidden'}`}
          />
          {!remoteCameraActive && (
            <div className="flex h-full flex-col items-center justify-center gap-1 p-3 text-center text-[11px] text-slate-300">
              <VideoCameraIcon weight="duotone" className="size-6 text-slate-400" />
              <span>Waiting for candidate camera…</span>
            </div>
          )}
          <span className="absolute left-2 top-2 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-bold">
            Candidate Camera
          </span>
        </div>

        {/* Candidate Remote Screen Share */}
        <div className="relative aspect-video overflow-hidden rounded-xl border border-border bg-slate-950 text-white">
          <video
            ref={candidateScreenRef}
            autoPlay
            playsInline
            className={`h-full w-full object-contain ${remoteScreenActive ? 'block' : 'hidden'}`}
          />
          {!remoteScreenActive && (
            <div className="flex h-full flex-col items-center justify-center gap-1 p-3 text-center text-[11px] text-slate-300">
              <MonitorIcon weight="duotone" className="size-6 text-slate-400" />
              <span>Waiting for candidate screen share…</span>
            </div>
          )}
          <span className="absolute left-2 top-2 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-bold">
            Candidate Screen Share
          </span>
        </div>
      </div>
    </div>
  );
}
