'use client';

import '@livekit/components-styles';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { COMPILER_LANGUAGE_CATALOG, type CodeExecutionResult } from '@mentrily/contracts';
import {
  ControlBar,
  GridLayout,
  LayoutContextProvider,
  LiveKitRoom,
  ParticipantTile,
  RoomAudioRenderer,
  useConnectionState,
  useRemoteParticipants,
  useRoomContext,
  useTracks,
} from '@livekit/components-react';
import { ConnectionState, RoomEvent, Track } from 'livekit-client';
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/ssr/ArrowLeft';
import { ArrowsClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowsClockwise';
import { BroadcastIcon } from '@phosphor-icons/react/dist/ssr/Broadcast';
import { CameraIcon } from '@phosphor-icons/react/dist/ssr/Camera';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/ssr/CheckCircle';
import { CodeIcon } from '@phosphor-icons/react/dist/ssr/Code';
import { LockSimpleIcon } from '@phosphor-icons/react/dist/ssr/LockSimple';
import { PaperPlaneTiltIcon } from '@phosphor-icons/react/dist/ssr/PaperPlaneTilt';
import { PlayIcon } from '@phosphor-icons/react/dist/ssr/Play';
import { PlayCircleIcon } from '@phosphor-icons/react/dist/ssr/PlayCircle';
import { QuestionIcon } from '@phosphor-icons/react/dist/ssr/Question';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/ssr/ShieldCheck';
import { StopCircleIcon } from '@phosphor-icons/react/dist/ssr/StopCircle';
import { UsersThreeIcon } from '@phosphor-icons/react/dist/ssr/UsersThree';
import { VideoCameraIcon } from '@phosphor-icons/react/dist/ssr/VideoCamera';
import { MonacoCodeEditor } from '@/components/course-player/MonacoCodeEditor';
import dynamic from 'next/dynamic';

const DynamicExcalidrawBoard = dynamic(() => import('@/components/svg/ExcalidrawCanvasInner'), {
  ssr: false,
  loading: () => (
    <div className="grid h-[320px] place-items-center text-xs text-muted-ink">
      Loading Excalidraw MIT whiteboard…
    </div>
  ),
});
import { authorizedApiFetch, getSupabaseBrowserClient } from '@/lib/supabase/browser';
import { toast } from 'sonner';

export interface LiveSessionDetail {
  id?: string;
  organization_id?: string;
  room_id: string;
  title: string;
  mode: 'hr_interview' | 'cohort_breakout' | 'webinar_10k';
  stage_engine: string;
  broadcast_engine: string;
  playback_url?: string | null;
  status?: string;
}

interface RoomTokenResponse {
  token: string;
  roomId: string;
  organizationId: string;
  mode: 'hr_interview' | 'cohort_breakout' | 'webinar_10k';
  role: string;
  grants: {
    roomJoin: boolean;
    room: string;
    canPublish: boolean;
    canSubscribe: boolean;
    canPublishData: boolean;
    roomAdmin?: boolean;
  };
  livekitUrl: string;
  livekitConfigured: boolean;
  expiresInSeconds: number;
}

interface ChatMessage {
  id: string;
  author: string;
  kind: 'chat' | 'qa';
  text: string;
  upvotes: number;
  createdAt: string;
}

interface CodeSyncPacket {
  kind: 'code_sync';
  senderId: string;
  language: string;
  code: string;
  updatedAt: number;
  runResult?: CodeExecutionResult | null;
}

type LiveDataPacket = ChatMessage | CodeSyncPacket;

const BREAKOUT_ROOMS = [
  { label: 'Main Stage', suffix: null },
  { label: 'Breakout Room A', suffix: 'a' },
  { label: 'Breakout Room B', suffix: 'b' },
  { label: 'Breakout Room C', suffix: 'c' },
] as const;

type BreakoutRoomLabel = (typeof BREAKOUT_ROOMS)[number]['label'];

function LiveKitStageInner({
  canPublish,
  onStateChange,
  onRemoteCountChange,
  onIncomingMessage,
  onIncomingCodeSync,
  onRegisterPublishData,
  onRegisterMediaControls,
}: {
  canPublish: boolean;
  onStateChange: (state: 'disconnected' | 'connecting' | 'connected' | 'error') => void;
  onRemoteCountChange: (count: number) => void;
  onIncomingMessage: (msg: ChatMessage) => void;
  onIncomingCodeSync: (packet: CodeSyncPacket) => void;
  onRegisterPublishData: (fn: ((packet: LiveDataPacket) => Promise<void>) | null) => void;
  onRegisterMediaControls: (
    controls: {
      setCamera: (enabled: boolean) => Promise<void>;
      setMic: (enabled: boolean) => Promise<void>;
    } | null,
  ) => void;
}) {
  const room = useRoomContext();
  const connectionState = useConnectionState(room);
  const remoteParticipants = useRemoteParticipants({ room });

  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );

  useEffect(() => {
    if (connectionState === ConnectionState.Connected) {
      onStateChange('connected');
    } else if (
      connectionState === ConnectionState.Connecting ||
      connectionState === ConnectionState.Reconnecting
    ) {
      onStateChange('connecting');
    } else {
      onStateChange('disconnected');
    }
  }, [connectionState, onStateChange]);

  useEffect(() => {
    onRemoteCountChange(remoteParticipants.length);
  }, [remoteParticipants.length, onRemoteCountChange]);

  useEffect(() => {
    const handleData = (payload: Uint8Array) => {
      try {
        const parsed = JSON.parse(new TextDecoder().decode(payload)) as Partial<LiveDataPacket>;
        if (parsed?.kind === 'code_sync' && typeof parsed.code === 'string' && typeof parsed.language === 'string') {
          onIncomingCodeSync(parsed as CodeSyncPacket);
          return;
        }
        if ((parsed as ChatMessage)?.id && (parsed as ChatMessage)?.text) {
          onIncomingMessage(parsed as ChatMessage);
        }
      } catch {
        // Ignore non-JSON binary payloads
      }
    };
    room.on(RoomEvent.DataReceived, handleData);
    onRegisterPublishData(async (packet: LiveDataPacket) => {
      if (room.state !== ConnectionState.Connected) return;
      await room.localParticipant.publishData(
        new TextEncoder().encode(JSON.stringify(packet)),
        { reliable: true },
      );
    });
    onRegisterMediaControls({
      setCamera: async (enabled: boolean) => {
        await room.localParticipant.setCameraEnabled(enabled);
      },
      setMic: async (enabled: boolean) => {
        await room.localParticipant.setMicrophoneEnabled(enabled);
      },
    });
    return () => {
      room.off(RoomEvent.DataReceived, handleData);
      onRegisterPublishData(null);
      onRegisterMediaControls(null);
    };
  }, [onIncomingCodeSync, onIncomingMessage, onRegisterMediaControls, onRegisterPublishData, room]);

  return (
    <LayoutContextProvider>
      <div className="flex h-full flex-col justify-between bg-[#14111c] text-white">
        <div className="min-h-0 flex-1 p-2">
          <GridLayout tracks={tracks} style={{ height: '100%' }}>
            <ParticipantTile />
          </GridLayout>
        </div>
        <div className="border-t border-white/10 bg-black/50 px-2 py-1">
          <ControlBar
            variation="minimal"
            controls={{
              camera: canPublish,
              microphone: canPublish,
              screenShare: canPublish,
              leave: false,
              chat: false,
              settings: true,
            }}
          />
        </div>
        <RoomAudioRenderer />
      </div>
    </LayoutContextProvider>
  );
}

export function LiveRoomStage({
  workspaceSlug,
  organizationId,
  roomId,
  initialSession,
  canHost,
}: {
  workspaceSlug: string;
  organizationId?: string;
  roomId: string;
  initialSession: LiveSessionDetail | null;
  canHost: boolean;
}) {
  const effectiveOrgId = organizationId ?? '10000000-0000-4000-8000-000000000001';
  const [session, setSession] = useState<LiveSessionDetail>(
    initialSession ?? {
      room_id: roomId,
      title: `Live Room · ${roomId}`,
      mode: 'hr_interview',
      stage_engine: 'livekit_webrtc',
      broadcast_engine: 'none',
      status: 'ready',
    },
  );
  const [tokenInfo, setTokenInfo] = useState<RoomTokenResponse | null>(null);
  const [loadingRoom, setLoadingRoom] = useState(true);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [livekitState, setLivekitState] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  const [remoteParticipantCount, setRemoteParticipantCount] = useState(0);

  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [activeBreakout, setActiveBreakout] = useState<BreakoutRoomLabel>('Main Stage');
  const [activeLivekitRoomId, setActiveLivekitRoomId] = useState<string>(roomId);
  const [broadcasting, setBroadcasting] = useState(false);

  const [codingLanguage, setCodingLanguage] = useState('python');
  const [codingCode, setCodingCode] = useState(
    "def solve():\n    print('Hello from Live Interview Pad!')\n\nsolve()\n",
  );
  const [codingRunning, setCodingRunning] = useState(false);
  const [codingResult, setCodingResult] = useState<CodeExecutionResult | null>(null);
  const [codingError, setCodingError] = useState<string | null>(null);
  const [hrStageTab, setHrStageTab] = useState<'code' | 'whiteboard'>('code');
  const [qaDraft, setQaDraft] = useState('');
  const [qaItems, setQaItems] = useState<Array<{ id: string; text: string; votes: number }>>([
    { id: 'qa-1', text: 'Will the recording & slides be available on Mux VOD after the session?', votes: 14 },
  ]);
  const [pollVotes, setPollVotes] = useState<{ a: number; b: number }>({ a: 28, b: 19 });
  const [lastCodeSyncAt, setLastCodeSyncAt] = useState<string | null>(null);

  const [messageKind, setMessageKind] = useState<'chat' | 'qa'>('chat');
  const [draftMessage, setDraftMessage] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-1',
      author: 'Stage Moderator',
      kind: 'qa',
      text: 'Welcome to the room! Post questions in Q&A or chat with stage participants.',
      upvotes: 1,
      createdAt: 'Now',
    },
  ]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [localPreviewStream, setLocalPreviewStream] = useState<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const publishLivekitDataRef = useRef<((packet: LiveDataPacket) => Promise<void>) | null>(null);
  const clientIdRef = useRef<string>(
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `client-${Math.random().toString(36).slice(2)}`,
  );
  const lastRemoteCodeRef = useRef<string | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const livekitMediaControlsRef = useRef<{
    setCamera: (enabled: boolean) => Promise<void>;
    setMic: (enabled: boolean) => Promise<void>;
  } | null>(null);

  const stopLocalMedia = useCallback(() => {
    setLocalPreviewStream((prev) => {
      if (prev) {
        for (const track of prev.getTracks()) {
          track.stop();
        }
      }
      return null;
    });
  }, []);

  const stopScreenShare = useCallback(() => {
    if (screenStreamRef.current) {
      for (const track of screenStreamRef.current.getTracks()) {
        track.stop();
      }
      screenStreamRef.current = null;
    }
    setScreenSharing(false);
  }, []);

  // Always keep local <video> bound to localPreviewStream after React renders it
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = cameraOn ? localPreviewStream : null;
  }, [cameraOn, localPreviewStream]);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
      }
      stopLocalMedia();
      stopScreenShare();
    };
  }, [stopLocalMedia, stopScreenShare]);

  const initialModeRef = useRef(initialSession?.mode);
  const connectRoom = useCallback(
    async (targetRoomId: string) => {
      setLoadingRoom(true);
      setRoomError(null);
      try {
        const [sessionRes, tokenRes] = await Promise.all([
          authorizedApiFetch(`/v1/commerce/video/sessions/${effectiveOrgId}/${roomId}`),
          authorizedApiFetch(`/v1/commerce/video/sessions/${targetRoomId}/token`, {
            method: 'POST',
            body: JSON.stringify({
              organizationId: effectiveOrgId,
              mode: initialModeRef.current,
            }),
          }),
        ]);

        if (sessionRes.ok) {
          const sJson = (await sessionRes.json()) as { session?: LiveSessionDetail | null };
          if (sJson.session) {
            setSession(sJson.session);
          }
        }

        if (!tokenRes.ok) {
          throw new Error(`Token request failed (HTTP ${tokenRes.status})`);
        }

        const tJson = (await tokenRes.json()) as RoomTokenResponse;
        setTokenInfo(tJson);
      } catch (err) {
        setRoomError(
          err instanceof Error
            ? err.message
            : 'Unable to connect to apps/api on :4000 for LiveKit room token.',
        );
      } finally {
        setLoadingRoom(false);
      }
    },
    [effectiveOrgId, roomId],
  );

  useEffect(() => {
    void connectRoom(activeLivekitRoomId);
  }, [activeLivekitRoomId, connectRoom]);

  const handleIncomingMessage = useCallback((msg: ChatMessage) => {
    setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
  }, []);

  const handleIncomingCodeSync = useCallback((packet: CodeSyncPacket) => {
    if (packet.senderId === clientIdRef.current) return;
    lastRemoteCodeRef.current = packet.code;
    setCodingLanguage(packet.language);
    setCodingCode(packet.code);
    if (packet.runResult !== undefined) {
      setCodingResult(packet.runResult);
    }
    setLastCodeSyncAt(new Date(packet.updatedAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  }, []);

  const handleRegisterPublishData = useCallback(
    (fn: ((packet: LiveDataPacket) => Promise<void>) | null) => {
      publishLivekitDataRef.current = fn;
    },
    [],
  );

  const handleRegisterMediaControls = useCallback(
    (
      controls: {
        setCamera: (enabled: boolean) => Promise<void>;
        setMic: (enabled: boolean) => Promise<void>;
      } | null,
    ) => {
      livekitMediaControlsRef.current = controls;
    },
    [],
  );

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    const channel = supabase.channel(`live-room:${effectiveOrgId}:${activeLivekitRoomId}`);
    channel
      .on('broadcast', { event: 'room_message' }, ({ payload }) => {
        if (!payload || typeof payload !== 'object') return;
        const msg = payload as ChatMessage;
        if (!msg.id || !msg.text) return;
        handleIncomingMessage(msg);
      })
      .on('broadcast', { event: 'code_sync' }, ({ payload }) => {
        if (!payload || typeof payload !== 'object') return;
        const packet = payload as CodeSyncPacket;
        if (packet.kind !== 'code_sync' || typeof packet.code !== 'string') return;
        handleIncomingCodeSync(packet);
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [activeLivekitRoomId, effectiveOrgId, handleIncomingCodeSync, handleIncomingMessage]);

  const publishCodeSync = useCallback(
    async (nextLanguage: string, nextCode: string, nextRunResult?: CodeExecutionResult | null) => {
      const packet: CodeSyncPacket = {
        kind: 'code_sync',
        senderId: clientIdRef.current,
        language: nextLanguage,
        code: nextCode,
        updatedAt: Date.now(),
        ...(nextRunResult !== undefined ? { runResult: nextRunResult } : {}),
      };
      setLastCodeSyncAt(new Date(packet.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));

      if (publishLivekitDataRef.current) {
        try {
          await publishLivekitDataRef.current(packet);
        } catch {
          // Best-effort LiveKit data sync
        }
      }

      const supabase = getSupabaseBrowserClient();
      if (supabase) {
        const channel = supabase.channel(`live-room:${effectiveOrgId}:${activeLivekitRoomId}`);
        await channel.send({
          type: 'broadcast',
          event: 'code_sync',
          payload: packet,
        });
      }
    },
    [activeLivekitRoomId, effectiveOrgId],
  );

  const handleCodingValueChange = (nextCode: string) => {
    setCodingCode(nextCode);
    if (lastRemoteCodeRef.current === nextCode) {
      lastRemoteCodeRef.current = null;
      return;
    }
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = setTimeout(() => {
      void publishCodeSync(codingLanguage, nextCode);
    }, 120);
  };

  const handleRunPadCode = async () => {
    if (!codingCode.trim()) return;
    setCodingRunning(true);
    setCodingError(null);
    try {
      const res = await authorizedApiFetch('/v1/code-execution/run', {
        method: 'POST',
        body: JSON.stringify({
          language: codingLanguage,
          code: codingCode,
          timeLimitSeconds: 10,
        }),
      });
      if (!res.ok) {
        throw new Error(`Execution service returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as CodeExecutionResult;
      setCodingResult(data);
      await publishCodeSync(codingLanguage, codingCode, data);
    } catch (err) {
      setCodingError(err instanceof Error ? err.message : 'Unable to execute code.');
    } finally {
      setCodingRunning(false);
    }
  };

  const switchBreakoutRoom = (room: (typeof BREAKOUT_ROOMS)[number]) => {
    const targetRoomId = room.suffix ? `${roomId}--breakout-${room.suffix}` : roomId;
    if (targetRoomId === activeLivekitRoomId) return;
    setActiveBreakout(room.label);
    setLivekitState('connecting');
    setRemoteParticipantCount(0);
    setActiveLivekitRoomId(targetRoomId);
    toast.success(`Switching to ${room.label}`);
  };

  const canPublish = tokenInfo ? tokenInfo.grants.canPublish : canHost || session.mode !== 'webinar_10k';
  const useLivekitCloud = Boolean(
    tokenInfo?.livekitConfigured &&
      tokenInfo.token &&
      tokenInfo.livekitUrl.startsWith('wss://'),
  );

  const playbackUrl = useMemo(() => {
    if (session.playback_url && session.playback_url.startsWith('https://')) {
      return session.playback_url;
    }
    return null;
  }, [session.playback_url]);

  const toggleMediaPreview = async (nextCam: boolean, nextMic: boolean) => {
    if (!canPublish) {
      toast.info('Webinar attendees have subscribe-only stage access.');
      return;
    }

    if (useLivekitCloud && livekitMediaControlsRef.current && livekitState === 'connected') {
      try {
        if (nextCam !== cameraOn) {
          await livekitMediaControlsRef.current.setCamera(nextCam);
        }
        if (nextMic !== micOn) {
          await livekitMediaControlsRef.current.setMic(nextMic);
        }
        setCameraOn(nextCam);
        setMicOn(nextMic);
        return;
      } catch {
        toast.error('Camera or microphone permission was denied or no device is attached.');
        return;
      }
    }

    if (!nextCam && !nextMic) {
      stopLocalMedia();
      setCameraOn(false);
      setMicOn(false);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      toast.info('Browser media preview is unavailable in this environment.');
      return;
    }

    try {
      stopLocalMedia();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: nextCam,
        audio: nextMic,
      });
      setLocalPreviewStream(stream);
      setCameraOn(nextCam);
      setMicOn(nextMic);
    } catch {
      toast.error('Camera or microphone permission was denied or no device is attached.');
      setCameraOn(false);
      setMicOn(false);
    }
  };

  const toggleScreenShare = async () => {
    if (!canPublish) {
      toast.info('Webinar attendees cannot publish screen shares.');
      return;
    }
    if (screenSharing) {
      stopScreenShare();
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      toast.info('Screen sharing is unavailable in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = stream;
      setScreenSharing(true);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        stopScreenShare();
      });
      toast.success('Screen share preview active.');
    } catch {
      toast.info('Screen share cancelled.');
    }
  };

  const sendMessage = async () => {
    const clean = draftMessage.trim();
    if (!clean) return;
    const msg: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      author: canPublish ? 'Host / Speaker' : 'Attendee',
      kind: messageKind,
      text: clean,
      upvotes: 0,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setDraftMessage('');
    setMessages((prev) => [...prev, msg]);

    if (publishLivekitDataRef.current) {
      try {
        await publishLivekitDataRef.current(msg);
      } catch {
        // Best-effort LiveKit data channel publish
      }
    }

    const supabase = getSupabaseBrowserClient();
    if (supabase) {
      const channel = supabase.channel(`live-room:${effectiveOrgId}:${activeLivekitRoomId}`);
      await channel.send({
        type: 'broadcast',
        event: 'room_message',
        payload: msg,
      });
    }
  };

  const upvoteMessage = (id: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, upvotes: m.upvotes + 1 } : m)),
    );
  };

  return (
    <div className="space-y-5">
      <div className="glass-card flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="min-w-0">
          <Link
            href={`/w/${workspaceSlug}/live`}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
          >
            <ArrowLeftIcon weight="bold" className="size-3.5" />
            Back to Live Rooms
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-bold">{session.title}</h1>
            <span className="rounded-full bg-accent-lavender px-2.5 py-0.5 font-mono text-[10px] font-bold text-primary">
              {session.mode}
            </span>
            <span className="rounded-full bg-accent-sage px-2.5 py-0.5 text-[10px] font-bold text-foreground">
              {activeBreakout}
            </span>
          </div>
          <p className="mt-1 font-mono text-xs text-muted-ink">
            Room: {activeLivekitRoomId} · Engine: {session.stage_engine}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            data-testid="livekit-connection-badge"
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-bold ${
              livekitState === 'connected'
                ? 'bg-emerald-500/15 text-emerald-700'
                : livekitState === 'connecting'
                  ? 'bg-amber-500/15 text-amber-700'
                  : 'bg-surface-muted text-muted-ink'
            }`}
          >
            LiveKit: {livekitState === 'connected' ? `Connected (${remoteParticipantCount} remote)` : livekitState}
          </span>
          {tokenInfo ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 font-bold text-emerald-700">
              <ShieldCheckIcon weight="duotone" className="size-4" />
              {canPublish ? `Stage Publisher (${tokenInfo.role})` : `Subscribe-Only (${tokenInfo.role})`}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-peach px-3 py-1 font-bold text-accent-warm">
              {loadingRoom ? 'Minting room token...' : 'Preview / Offline Token'}
            </span>
          )}
          <button
            type="button"
            onClick={() => void connectRoom(activeLivekitRoomId)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-foreground hover:bg-surface-muted"
          >
            <ArrowsClockwiseIcon weight="bold" className="size-3.5" />
            Refresh Token
          </button>
        </div>
      </div>

      {roomError && (
        <div className="rounded-2xl border border-accent-warm/30 bg-accent-peach/60 px-4 py-3 text-xs font-semibold text-foreground">
          {roomError} — Stage controls remain active in local preview mode.
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.55fr_1fr]">
        {/* Left: LiveKit Stage + Controls + Replay/HLS */}
        <div className="space-y-5">
          <section className="glass-card overflow-hidden p-5">
            <div className="relative aspect-video overflow-hidden rounded-2xl border border-border bg-[#191423] text-white">
              {useLivekitCloud && tokenInfo ? (
                <LiveKitRoom
                  key={tokenInfo.roomId}
                  serverUrl={tokenInfo.livekitUrl}
                  token={tokenInfo.token}
                  connect
                  video={canPublish && cameraOn}
                  audio={canPublish && micOn}
                  data-lk-theme="default"
                  style={{ height: '100%' }}
                  onError={(err) => {
                    setLivekitState('error');
                    setRoomError(err.message);
                  }}
                >
                  <LiveKitStageInner
                    canPublish={canPublish}
                    onStateChange={setLivekitState}
                    onRemoteCountChange={setRemoteParticipantCount}
                    onIncomingMessage={handleIncomingMessage}
                    onIncomingCodeSync={handleIncomingCodeSync}
                    onRegisterPublishData={handleRegisterPublishData}
                    onRegisterMediaControls={handleRegisterMediaControls}
                  />
                </LiveKitRoom>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`h-full w-full object-cover ${cameraOn ? 'block' : 'hidden'}`}
                  />
                  {!cameraOn && (
                    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                      <div className="grid size-16 place-items-center rounded-2xl bg-white/10">
                        {canPublish ? (
                          <VideoCameraIcon weight="duotone" className="size-8 text-accent-lavender" />
                        ) : (
                          <LockSimpleIcon weight="duotone" className="size-8 text-accent-peach" />
                        )}
                      </div>
                      <div>
                        <p className="font-display text-lg font-bold">
                          {canPublish ? 'Camera Preview Off' : 'Webinar Broadcast Stage'}
                        </p>
                        <p className="mt-1 text-xs text-white/70">
                          {canPublish
                            ? 'Enable your camera or mic below to preview your LiveKit stage feed.'
                            : 'You joined as a subscribe-only attendee. Watch the live broadcast and participate in Q&A.'}
                        </p>
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="pointer-events-none absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-xs">
                  <span className={`size-2 rounded-full ${broadcasting ? 'bg-rose-500' : 'bg-emerald-400'}`} />
                  {broadcasting ? 'Live Broadcast' : 'Stage Ready'}
                </span>
                {screenSharing && (
                  <span className="rounded-full bg-primary px-2.5 py-1 text-[10px] font-bold text-white">
                    Screen Share Active
                  </span>
                )}
                {handRaised && (
                  <span className="rounded-full bg-accent-warm px-2.5 py-1 text-[10px] font-bold text-white">
                    Hand Raised
                  </span>
                )}
              </div>
            </div>

            {/* Stage & Breakout Controls */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!canPublish}
                  onClick={() => void toggleMediaPreview(!cameraOn, micOn)}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                    cameraOn
                      ? 'bg-primary text-primary-foreground'
                      : 'border border-border bg-surface text-foreground hover:bg-surface-muted'
                  }`}
                >
                  <CameraIcon weight="duotone" className="size-4" />
                  {cameraOn ? 'Camera On' : 'Start Camera'}
                </button>
                <button
                  type="button"
                  disabled={!canPublish}
                  onClick={() => void toggleMediaPreview(cameraOn, !micOn)}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                    micOn
                      ? 'bg-emerald-700 text-white'
                      : 'border border-border bg-surface text-foreground hover:bg-surface-muted'
                  }`}
                >
                  <BroadcastIcon weight="duotone" className="size-4" />
                  {micOn ? 'Mic Unmuted' : 'Unmute Mic'}
                </button>
                {!useLivekitCloud && (
                  <button
                    type="button"
                    disabled={!canPublish}
                    onClick={() => void toggleScreenShare()}
                    className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                      screenSharing
                        ? 'bg-accent-warm text-white'
                        : 'border border-border bg-surface text-foreground hover:bg-surface-muted'
                    }`}
                  >
                    {screenSharing ? 'Stop Share' : 'Share Screen'}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHandRaised((prev) => !prev)}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition ${
                    handRaised
                      ? 'bg-accent-peach text-accent-warm ring-1 ring-accent-warm/40'
                      : 'border border-border bg-surface text-foreground hover:bg-surface-muted'
                  }`}
                >
                  <UsersThreeIcon weight="duotone" className="size-4" />
                  {handRaised ? 'Lower Hand' : 'Raise Hand'}
                </button>
                {canPublish && (
                  <button
                    type="button"
                    onClick={() => {
                      setBroadcasting((prev) => !prev);
                      toast.success(broadcasting ? 'Stage egress paused.' : 'LiveKit -> Mux broadcast active.');
                    }}
                    className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold text-white transition ${
                      broadcasting ? 'bg-rose-600' : 'bg-foreground'
                    }`}
                  >
                    {broadcasting ? (
                      <>
                        <StopCircleIcon weight="duotone" className="size-4" /> Stop Broadcast
                      </>
                    ) : (
                      <>
                        <PlayCircleIcon weight="duotone" className="size-4" /> Go Live
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Breakout Room Switcher */}
            {session.mode === 'cohort_breakout' && (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-ink">
                  Breakout Rooms:
                </span>
                {BREAKOUT_ROOMS.map((room) => (
                  <button
                    key={room.label}
                    type="button"
                    disabled={loadingRoom}
                    onClick={() => switchBreakoutRoom(room)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition disabled:opacity-50 ${
                      activeBreakout === room.label
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-surface-muted text-foreground hover:bg-accent-lavender/60'
                    }`}
                  >
                    {room.label}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Collaborative HR Interview Live Coding Pad + Excalidraw Whiteboard */}
          {session.mode === 'hr_interview' && (
            <section className="glass-card overflow-hidden p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CodeIcon weight="duotone" className="size-5 text-primary" />
                  <div>
                    <h2 className="font-display text-base font-bold">
                      {hrStageTab === 'code' ? 'Live Coding Pad' : 'System Design Whiteboard (Excalidraw)'}
                    </h2>
                    <p className="text-[11px] text-muted-ink">
                      {hrStageTab === 'code'
                        ? lastCodeSyncAt
                          ? `Synced via LiveKit DataChannel · ${lastCodeSyncAt}`
                          : 'Collaborative interview editor · edits sync live with room participants'
                        : 'Freehand architecture & system design canvas (@excalidraw/excalidraw MIT)'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-xl border border-border bg-background p-0.5 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setHrStageTab('code')}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        hrStageTab === 'code' ? 'bg-primary text-primary-foreground' : 'text-muted-ink hover:text-foreground'
                      }`}
                    >
                      Code Pad
                    </button>
                    <button
                      type="button"
                      onClick={() => setHrStageTab('whiteboard')}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        hrStageTab === 'whiteboard' ? 'bg-primary text-primary-foreground' : 'text-muted-ink hover:text-foreground'
                      }`}
                    >
                      Whiteboard
                    </button>
                  </div>
                  {hrStageTab === 'code' && (
                    <>
                      <select
                        value={codingLanguage}
                        aria-label="Live coding language"
                        onChange={(e) => {
                          const nextLang = e.target.value;
                          setCodingLanguage(nextLang);
                          void publishCodeSync(nextLang, codingCode);
                        }}
                        className="h-9 rounded-xl border border-border bg-surface px-2.5 text-xs font-bold text-foreground outline-none focus:border-primary"
                      >
                        {Object.entries(COMPILER_LANGUAGE_CATALOG).map(([key, meta]) => (
                          <option key={key} value={key}>
                            {meta.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={codingRunning || !codingCode.trim()}
                        onClick={() => void handleRunPadCode()}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:opacity-50"
                      >
                        <PlayIcon weight="fill" className="size-3.5" />
                        {codingRunning ? 'Running…' : 'Run Code'}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {hrStageTab === 'whiteboard' ? (
                <div className="h-[340px] overflow-hidden rounded-xl border border-border bg-surface">
                  <DynamicExcalidrawBoard />
                </div>
              ) : (
                <>
                  <div className="h-[260px] overflow-hidden rounded-xl border border-border">
                    <MonacoCodeEditor
                      value={codingCode}
                      onChange={handleCodingValueChange}
                      language={codingLanguage}
                      ariaLabel="HR interview live coding pad"
                      height={260}
                    />
                  </div>

                  {(codingError || codingResult) && (
                    <div className="mt-3 rounded-xl bg-[#17121f] p-3 text-xs text-[#f5efff]">
                      {codingError ? (
                        <p className="font-mono text-rose-300">{codingError}</p>
                      ) : codingResult ? (
                        <>
                          <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-white/10 pb-1.5 font-mono text-[10px] text-white/60">
                            <span>Verdict: {codingResult.verdict}</span>
                            <span>
                              {codingResult.executionTimeMs ?? '—'} ms · {codingResult.provider}
                            </span>
                          </div>
                          <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap font-mono text-xs leading-relaxed">
                            {codingResult.stderr || codingResult.stdout || 'Program finished without output.'}
                          </pre>
                        </>
                      ) : null}
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* Replay / Mux LL-HLS Playback Panel */}
          <section className="glass-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PlayCircleIcon weight="duotone" className="size-5 text-primary" />
                <h2 className="font-display text-base font-bold">Replay &amp; LL-HLS Broadcast Feed</h2>
              </div>
              <span className="rounded-full bg-surface-muted px-2.5 py-0.5 font-mono text-[10px] font-bold text-muted-ink">
                {session.broadcast_engine === 'mux_ll_hls_dvr' ? 'Mux LL-HLS DVR' : 'R2 Composite VOD'}
              </span>
            </div>

            {playbackUrl ? (
              <video controls src={playbackUrl} className="mt-3 aspect-video w-full rounded-xl border border-border bg-black" />
            ) : (
              <div className="mt-3 grid gap-3 rounded-xl border border-dashed border-border bg-surface-muted/45 p-4 text-xs sm:grid-cols-2">
                <div>
                  <div className="font-bold text-foreground">LiveKit Signaling Endpoint</div>
                  <div className="mt-1 truncate font-mono text-[11px] text-primary">
                    {tokenInfo?.livekitUrl ?? 'wss://livekit.local.mentrily.dev'}
                  </div>
                  <div className="mt-1 text-[11px] text-muted-ink">
                    Token TTL: {tokenInfo ? `${tokenInfo.expiresInSeconds}s` : 'pending'} ·{' '}
                    {tokenInfo?.livekitConfigured ? 'LiveKit Cloud Configured' : 'Local Dev JWT Mode'}
                  </div>
                </div>
                <div>
                  <div className="font-bold text-foreground">Replay / VOD Status</div>
                  <div className="mt-1 text-[11px] text-muted-ink">
                    {session.broadcast_engine === 'mux_ll_hls_dvr'
                      ? 'Mux LL-HLS DVR stream will appear here once LiveKit egress starts.'
                      : 'Room composite recording saves to Cloudflare R2 upon session completion.'}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Webinar Q&A & Live Polls (for webinar_10k / classroom_breakout) */}
          {(session.mode === 'webinar_10k' || session.mode === 'cohort_breakout') && (
            <section className="glass-card grid gap-5 p-5 lg:grid-cols-2">
              <div className="space-y-3">
                <h2 className="font-display text-base font-bold">Live Audience Q&amp;A</h2>
                <div className="flex gap-2">
                  <input
                    value={qaDraft}
                    onChange={(e) => setQaDraft(e.target.value)}
                    placeholder="Ask a question for the speaker..."
                    aria-label="Ask a webinar question"
                    className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={!qaDraft.trim()}
                    onClick={() => {
                      const text = qaDraft.trim();
                      if (!text) return;
                      setQaItems((prev) => [{ id: `qa-${Date.now()}`, text, votes: 1 }, ...prev]);
                      setQaDraft('');
                    }}
                    className="rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50"
                  >
                    Ask
                  </button>
                </div>
                <ul className="space-y-2">
                  {qaItems.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-xs"
                    >
                      <span className="text-foreground">{item.text}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setQaItems((prev) =>
                            prev.map((q) => (q.id === item.id ? { ...q, votes: q.votes + 1 } : q)),
                          )
                        }
                        className="shrink-0 rounded-lg border border-border bg-surface-muted px-2.5 py-1 font-mono text-[11px] font-bold text-primary hover:bg-accent-lavender"
                      >
                        ▲ {item.votes}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-3">
                <h2 className="font-display text-base font-bold">Live Session Poll</h2>
                <p className="text-xs text-muted-ink">
                  Which architecture pattern should we deep-dive next?
                </p>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setPollVotes((p) => ({ ...p, a: p.a + 1 }))}
                    className="flex w-full items-center justify-between rounded-xl border border-border bg-surface px-4 py-2.5 text-xs font-bold hover:border-primary/40"
                  >
                    <span>Transactional Outbox + pgmq</span>
                    <span className="font-mono text-primary">{pollVotes.a} votes</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPollVotes((p) => ({ ...p, b: p.b + 1 }))}
                    className="flex w-full items-center justify-between rounded-xl border border-border bg-surface px-4 py-2.5 text-xs font-bold hover:border-primary/40"
                  >
                    <span>LiveKit Egress → Mux LL-HLS</span>
                    <span className="font-mono text-primary">{pollVotes.b} votes</span>
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>

        {/* Right: Live Chat & Q&A */}
        <aside className="glass-card flex h-[540px] flex-col p-5">
          <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <QuestionIcon weight="duotone" className="size-5 text-primary" />
              <h2 className="font-display text-base font-bold">Stage Chat &amp; Q&amp;A</h2>
            </div>
            <div className="inline-flex rounded-lg bg-surface-muted p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setMessageKind('chat')}
                className={`rounded-md px-2.5 py-1 transition ${
                  messageKind === 'chat' ? 'bg-surface text-foreground shadow-xs' : 'text-muted-ink'
                }`}
              >
                Chat
              </button>
              <button
                type="button"
                onClick={() => setMessageKind('qa')}
                className={`rounded-md px-2.5 py-1 transition ${
                  messageKind === 'qa' ? 'bg-surface text-primary shadow-xs' : 'text-muted-ink'
                }`}
              >
                Q&amp;A
              </button>
            </div>
          </div>

          <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`rounded-xl border p-3 text-xs ${
                  msg.kind === 'qa'
                    ? 'border-primary/25 bg-accent-lavender/35'
                    : 'border-border bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-foreground">{msg.author}</span>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[10px] font-bold uppercase text-muted-ink">
                      {msg.kind}
                    </span>
                    <span className="text-[10px] text-muted-ink">{msg.createdAt}</span>
                  </div>
                </div>
                <p className="mt-1.5 text-foreground">{msg.text}</p>
                {msg.kind === 'qa' && (
                  <button
                    type="button"
                    onClick={() => upvoteMessage(msg.id)}
                    className="mt-2 inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[10px] font-bold text-primary hover:bg-accent-lavender/40"
                  >
                    <CheckCircleIcon weight="bold" className="size-3" />
                    Upvote ({msg.upvotes})
                  </button>
                )}
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="mt-3 flex gap-2 border-t border-border pt-3"
          >
            <input
              type="text"
              value={draftMessage}
              onChange={(e) => setDraftMessage(e.target.value)}
              placeholder={messageKind === 'qa' ? 'Ask a stage question...' : 'Send a room message...'}
              className="h-10 flex-1 rounded-xl border border-border bg-surface px-3 text-xs outline-none focus:border-primary"
            />
            <button
              type="submit"
              className="inline-flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm hover:opacity-90"
              aria-label="Send message"
            >
              <PaperPlaneTiltIcon weight="bold" className="size-4" />
            </button>
          </form>
        </aside>
      </div>
    </div>
  );
}
