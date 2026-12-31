import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Camera,
  Download,
  Maximize2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  X,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Film,
  Music,
  FileText,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { notify } from '../api';
import { Badge, Button } from './ui';

export interface MultimodalFieldData {
  field: string;
  modality: 'text' | 'image' | 'video' | 'audio';
  jsonpath?: string;
  value: string;
  mediaId?: string;
  mediaUrl?: string;
  mimeType?: string;
  sizeBytes?: number;
  filename?: string;
  contentStatus?: string;
}

function formatBytes(n?: number): string {
  if (!n || n <= 0) return '';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function formatTimecode(sec: number, showMs = false): string {
  if (!Number.isFinite(sec) || sec < 0) return showMs ? '00:00.00' : '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const frac = Math.floor((sec - Math.floor(sec)) * 100);
  const base = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return showMs ? `${base}.${String(frac).padStart(2, '0')}` : base;
}

async function triggerSafeDownload(url: string, filename: string) {
  try {
    if (url.startsWith('data:')) {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`下载失败 (HTTP ${resp.status})`);
    const blob = await resp.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objUrl);
  } catch (e: any) {
    notify(e?.message || '文件下载失败', 'error');
  }
}

export function inferClientMediaModality(url?: string, hint?: string): 'text' | 'image' | 'video' | 'audio' {
  if (hint && ['image', 'video', 'audio'].includes(hint)) return hint as any;
  const s = (url || '').trim().toLowerCase();
  if (/^data:image\//.test(s) || /\.(png|jpe?g|webp|gif|svg)(\?|$)/.test(s)) return 'image';
  if (/^data:video\//.test(s) || /\.(mp4|webm|mov|m4v)(\?|$)/.test(s)) return 'video';
  if (/^data:audio\//.test(s) || /\.(mp3|wav|ogg|m4a|aac)(\?|$)/.test(s)) return 'audio';
  return 'text';
}

/**
 * Fullscreen Apple-style Lightbox for inspecting high-res images & extracted video frames
 */
export function ImageLightbox({
  open,
  src,
  title,
  subtitle,
  filename,
  onClose,
}: {
  open: boolean;
  src: string;
  title?: string;
  subtitle?: string;
  filename?: string;
  onClose: () => void;
}) {
  const [scale, setScale] = useState<number>(1);
  const [fitMode, setFitMode] = useState<'fit' | 'actual'>('fit');
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    setScale(1);
    setFitMode('fit');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === '+' || e.key === '=') setScale((s) => Math.min(4, Number((s + 0.25).toFixed(2))));
      else if (e.key === '-') setScale((s) => Math.max(0.25, Number((s - 0.25).toFixed(2))));
      else if (e.key === '0') { setScale(1); setFitMode('fit'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !src) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex flex-col bg-black/85 backdrop-blur-xl animate-fade"
      onClick={onClose}
    >
      {/* Top Frosted Toolbar */}
      <div
        className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-white/10 bg-black/40 text-white shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="text-[14px] font-semibold truncate">{title || '图像原图查看器'}</div>
          <div className="text-[12px] text-white/60 flex items-center gap-2 tabular-nums">
            {naturalSize && <span>{naturalSize.w} × {naturalSize.h} px</span>}
            {subtitle && <span>· {subtitle}</span>}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            title="缩小 (-)"
            onClick={() => { setFitMode('fit'); setScale((s) => Math.max(0.25, Number((s - 0.25).toFixed(2)))); }}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition cursor-pointer"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-[12px] font-mono tabular-nums px-2 min-w-[52px] text-center">
            {fitMode === 'actual' ? '1:1' : `${Math.round(scale * 100)}%`}
          </span>
          <button
            type="button"
            title="放大 (+)"
            onClick={() => { setFitMode('fit'); setScale((s) => Math.min(4, Number((s + 0.25).toFixed(2)))); }}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition cursor-pointer"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (fitMode === 'fit') { setFitMode('actual'); setScale(1); }
              else { setFitMode('fit'); setScale(1); }
            }}
            className="px-2.5 h-8 rounded-full bg-white/10 hover:bg-white/20 text-[12px] font-medium transition cursor-pointer"
          >
            {fitMode === 'fit' ? '1:1 原始像素' : '适配窗口'}
          </button>
          <button
            type="button"
            title="重置缩放"
            onClick={() => { setFitMode('fit'); setScale(1); }}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => triggerSafeDownload(src, filename || 'verity_image.png')}
            className="px-3 h-8 rounded-full bg-[#0071E3] hover:bg-[#0077ED] text-[12px] font-medium inline-flex items-center gap-1.5 transition cursor-pointer ml-1"
          >
            <Download className="w-3.5 h-3.5" />
            下载原图
          </button>
          <button
            type="button"
            title="关闭 (ESC)"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/25 flex items-center justify-center transition cursor-pointer ml-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Stage */}
      <div
        className="flex-1 overflow-auto flex items-center justify-center p-6"
        onWheel={(e) => {
          e.preventDefault();
          setFitMode('fit');
          const delta = e.deltaY < 0 ? 0.15 : -0.15;
          setScale((s) => Math.max(0.25, Math.min(4, Number((s + delta).toFixed(2)))));
        }}
      >
        <img
          src={src}
          alt={title || '原图预览'}
          onClick={(e) => e.stopPropagation()}
          onLoad={(e) => {
            const img = e.currentTarget;
            setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
          }}
          style={
            fitMode === 'actual'
              ? { maxWidth: 'none', maxHeight: 'none', width: naturalSize?.w, height: naturalSize?.h }
              : { transform: `scale(${scale})`, transformOrigin: 'center center', maxWidth: '90vw', maxHeight: '80vh' }
          }
          className="rounded-xl shadow-2xl transition-transform duration-150 select-none bg-black/20"
        />
      </div>
    </div>
  );
}

/**
 * Native Video Audit Player with:
 * - Online HTML5 playback (Play/Pause, 0.5x/1x/1.5x/2x speed, timeline scrubber, mute, download)
 * - Automatic 6-point evenly-spaced keyframe filmstrip (client-side <video> + <canvas>, zero FFmpeg!)
 * - One-click 「截取当前帧」 capturing high-res review snapshots with exact timecode + Lightbox + PNG download
 */
export function VideoAuditPlayer({
  src,
  title,
  mimeType,
  sizeBytes,
  filename,
}: {
  src: string;
  title?: string;
  mimeType?: string;
  sizeBytes?: number;
  filename?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState<number>(1);
  const [duration, setDuration] = useState<number>(0);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [resolution, setResolution] = useState<{ w: number; h: number } | null>(null);
  const [videoError, setVideoError] = useState<string>('');

  // Auto-extracted keyframe filmstrip
  const [keyframes, setKeyframes] = useState<{ time: number; dataUrl: string }[]>([]);
  const [extractingFrames, setExtractingFrames] = useState(false);

  // User-captured review snapshots
  const [snapshots, setSnapshots] = useState<{ id: string; time: number; dataUrl: string }[]>([]);
  const [lightboxImg, setLightboxImg] = useState<{ src: string; title: string; subtitle?: string; filename?: string } | null>(null);

  // Extract 6 evenly-spaced keyframes using an isolated hidden <video> element so main playback isn't disturbed
  useEffect(() => {
    let cancelled = false;
    setKeyframes([]);
    setVideoError('');
    if (!src) return;

    const run = async () => {
      setExtractingFrames(true);
      const probe = document.createElement('video');
      probe.crossOrigin = 'anonymous';
      probe.muted = true;
      probe.playsInline = true;
      probe.preload = 'auto';
      probe.src = src;

      try {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('timeout')), 10000);
          probe.onloadedmetadata = () => { clearTimeout(timer); resolve(); };
          probe.onerror = () => { clearTimeout(timer); reject(new Error('load error')); };
        });

        const dur = probe.duration;
        if (!Number.isFinite(dur) || dur <= 0 || cancelled) return;
        const w = probe.videoWidth || 640;
        const h = probe.videoHeight || 360;
        const cw = Math.min(240, w);
        const ch = Math.max(80, Math.round((cw / w) * h));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const ratios = [0.06, 0.24, 0.42, 0.6, 0.78, 0.94];
        const results: { time: number; dataUrl: string }[] = [];

        for (const r of ratios) {
          if (cancelled) break;
          const targetT = Math.min(Math.max(0.05, dur * r), Math.max(0.05, dur - 0.08));
          await new Promise<void>((resolve) => {
            const tmr = setTimeout(resolve, 2500);
            probe.onseeked = () => { clearTimeout(tmr); resolve(); };
            probe.currentTime = targetT;
          });
          if (cancelled) break;
          try {
            ctx.drawImage(probe, 0, 0, cw, ch);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
            results.push({ time: targetT, dataUrl });
            if (!cancelled) setKeyframes([...results]);
          } catch {
            // CORS tainted fallback if external URL failed local cache
            break;
          }
        }
      } catch {
        // graceful fallback if browser codec unsupported
      } finally {
        probe.src = '';
        probe.load();
        if (!cancelled) setExtractingFrames(false);
      }
    };

    run();
    return () => { cancelled = true; };
  }, [src]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const seekTo = (t: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(duration || 0, t));
    setCurrentTime(v.currentTime);
  };

  const cycleRate = (nextRate: number) => {
    setRate(nextRate);
    if (videoRef.current) videoRef.current.playbackRate = nextRate;
  };

  const captureCurrentFrame = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth || !v.videoHeight) {
      notify('视频尚未加载首帧，请稍候再截取', 'info');
      return;
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/png');
      const snap = {
        id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        time: v.currentTime,
        dataUrl,
      };
      setSnapshots((prev) => [snap, ...prev]);
      notify(`已截取 ${formatTimecode(v.currentTime, true)} 关键帧用于合规审阅`);
    } catch {
      notify('当前视频源存在跨域限制，无法执行前端抽帧', 'error');
    }
  };

  return (
    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden space-y-0">
      {/* Main Video Stage */}
      <div className="relative bg-black flex items-center justify-center group">
        {videoError ? (
          <div className="py-14 px-6 text-center text-white/75 text-[12.5px] space-y-2">
            <Film className="w-7 h-7 mx-auto opacity-60" />
            <div>{videoError}</div>
            <div className="font-mono text-[11px] opacity-60 break-all">{src}</div>
          </div>
        ) : (
          <video
            ref={videoRef}
            src={src}
            crossOrigin="anonymous"
            playsInline
            preload="metadata"
            muted={muted}
            onClick={togglePlay}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setDuration(v.duration || 0);
              setResolution({ w: v.videoWidth, h: v.videoHeight });
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onError={() => setVideoError('视频流加载失败或浏览器暂不支持该编码格式')}
            className="w-full max-h-[340px] object-contain cursor-pointer"
          />
        )}

        {/* Center Play Badge when paused */}
        {!playing && !videoError && (
          <button
            type="button"
            onClick={togglePlay}
            aria-label="播放视频"
            className="absolute inset-0 m-auto w-12 h-12 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md text-white flex items-center justify-center transition shadow-lg cursor-pointer"
          >
            <Play className="w-5 h-5 fill-white ml-0.5" />
          </button>
        )}

        {/* Top-right meta pill */}
        {resolution && (
          <div className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md text-[11px] text-white/90 font-mono tabular-nums">
            {resolution.w}×{resolution.h} {sizeBytes ? `· ${formatBytes(sizeBytes)}` : ''}
          </div>
        )}
      </div>

      {/* Apple Control Bar */}
      <div className="px-3.5 py-3 bg-[var(--bg-surface-secondary)] border-t border-[var(--border-hairline)] space-y-2.5">
        {/* Progress Scrubber */}
        <div className="flex items-center gap-2.5">
          <span className="text-[11.5px] font-mono tabular-nums text-[var(--text-secondary)] w-14 shrink-0">
            {formatTimecode(currentTime, true)}
          </span>
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.05}
            value={Math.min(currentTime, duration || 1)}
            onChange={(e) => seekTo(Number(e.target.value))}
            aria-label="视频进度拖拽"
            className="flex-1 h-1.5 accent-[#0071E3] cursor-pointer"
          />
          <span className="text-[11.5px] font-mono tabular-nums text-[var(--text-tertiary)] w-14 text-right shrink-0">
            {formatTimecode(duration, true)}
          </span>
        </div>

        {/* Action Controls Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Button variant="secondary" size="xs" onClick={togglePlay}>
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {playing ? '暂停' : '播放'}
            </Button>
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              title={muted ? '取消静音' : '静音'}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-control)] cursor-pointer"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <div className="inline-flex items-center rounded-lg bg-[var(--bg-control)] p-0.5 text-[11px]">
              {[0.5, 1, 1.5, 2].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => cycleRate(r)}
                  className={`px-1.5 py-0.5 rounded-md tabular-nums transition cursor-pointer ${
                    rate === r
                      ? 'bg-[var(--bg-surface)] text-[var(--accent)] font-semibold shadow-xs'
                      : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {r}x
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <Button variant="soft" size="xs" onClick={captureCurrentFrame}>
              <Camera className="w-3.5 h-3.5" />
              截取当前帧
            </Button>
            <Button
              variant="secondary"
              size="xs"
              onClick={() => triggerSafeDownload(src, filename || `${title || 'verity_video'}.${mimeType?.includes('mp4') ? 'mp4' : 'webm'}`)}
            >
              <Download className="w-3.5 h-3.5" />
              下载视频
            </Button>
          </div>
        </div>
      </div>

      {/* Automatic Keyframe Filmstrip Timeline */}
      <div className="px-3.5 py-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-2">
        <div className="flex items-center justify-between text-[11.5px]">
          <span className="font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
            关键帧时间轴（点击定位进度 · 点击放大审阅）
          </span>
          <span className="text-[var(--text-tertiary)] tabular-nums">
            {extractingFrames ? '正在抽取关键帧…' : keyframes.length > 0 ? `共 ${keyframes.length} 帧` : '暂无关键帧'}
          </span>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {keyframes.length > 0
            ? keyframes.map((kf, idx) => {
                const isNear = Math.abs(currentTime - kf.time) < Math.max(0.8, duration / 12);
                return (
                  <div
                    key={idx}
                    onClick={() => seekTo(kf.time)}
                    className={`group relative rounded-xl overflow-hidden border transition cursor-pointer bg-black ${
                      isNear
                        ? 'border-[var(--accent)] ring-2 ring-[var(--accent-soft)]'
                        : 'border-[var(--border-hairline)] hover:border-[var(--accent)]'
                    }`}
                  >
                    <img
                      src={kf.dataUrl}
                      alt={`关键帧 ${formatTimecode(kf.time)}`}
                      className="w-full aspect-video object-cover"
                    />
                    <div className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-mono text-white tabular-nums">
                      {formatTimecode(kf.time)}
                    </div>
                    <button
                      type="button"
                      title="放大查看该帧"
                      onClick={(e) => {
                        e.stopPropagation();
                        setLightboxImg({
                          src: kf.dataUrl,
                          title: `视频关键帧 #${idx + 1}`,
                          subtitle: `时间码 ${formatTimecode(kf.time, true)}`,
                          filename: `keyframe_${idx + 1}_${formatTimecode(kf.time).replace(':', '-')}.jpg`,
                        });
                      }}
                      className="absolute top-1 right-1 w-5 h-5 rounded-md bg-black/65 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition cursor-pointer"
                    >
                      <Maximize2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })
            : Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="aspect-video rounded-xl bg-[var(--bg-surface-secondary)] border border-[var(--border-hairline)] animate-pulse"
                />
              ))}
        </div>
      </div>

      {/* User Captured Review Snapshots */}
      {snapshots.length > 0 && (
        <div className="px-3.5 py-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)]/60 space-y-2">
          <div className="flex items-center justify-between text-[11.5px]">
            <span className="font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5 text-[var(--green)]" />
              已截取审阅帧 ({snapshots.length})
            </span>
            <button
              type="button"
              onClick={() => setSnapshots([])}
              className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--red)] cursor-pointer"
            >
              清空
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                className="rounded-xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-surface)] group"
              >
                <div
                  className="relative bg-black cursor-pointer"
                  onClick={() =>
                    setLightboxImg({
                      src: snap.dataUrl,
                      title: '视频审阅截帧 (原始分辨率)',
                      subtitle: `精确时间码 ${formatTimecode(snap.time, true)}`,
                      filename: `audit_frame_${formatTimecode(snap.time, true).replace(/[:.]/g, '-')}.png`,
                    })
                  }
                >
                  <img src={snap.dataUrl} alt="审阅截帧" className="w-full aspect-video object-cover" />
                  <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono text-white tabular-nums">
                    {formatTimecode(snap.time, true)}
                  </span>
                </div>
                <div className="px-2 py-1.5 flex items-center justify-between gap-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => seekTo(snap.time)}
                    className="text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    回跳此处
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="下载 PNG"
                      onClick={() => triggerSafeDownload(snap.dataUrl, `frame_${formatTimecode(snap.time, true).replace(/[:.]/g, '-')}.png`)}
                      className="p-1 rounded hover:bg-[var(--bg-control)] text-[var(--text-secondary)] cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="移除"
                      onClick={() => setSnapshots((prev) => prev.filter((x) => x.id !== snap.id))}
                      className="p-1 rounded hover:bg-[var(--red-soft)] text-[var(--text-tertiary)] hover:text-[var(--red)] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <ImageLightbox
        open={Boolean(lightboxImg)}
        src={lightboxImg?.src || ''}
        title={lightboxImg?.title}
        subtitle={lightboxImg?.subtitle}
        filename={lightboxImg?.filename}
        onClose={() => setLightboxImg(null)}
      />
    </div>
  );
}

/**
 * Native Multimodal Field Renderer for Text, Image (+ Lightbox), Video (+ Scrubbing/Keyframe Capture), and Audio
 */
export function MultimodalFieldView({
  item,
  compactHeader = false,
}: {
  item: MultimodalFieldData;
  compactHeader?: boolean;
}) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [imgDims, setImgDims] = useState<{ w: number; h: number } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  const src = item.mediaUrl || item.value;
  const modality = item.modality || inferClientMediaModality(src);

  if (modality === 'image') {
    return (
      <div className="space-y-2">
        {!compactHeader && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <div className="flex items-center gap-1.5">
              <Badge tone="blue"><ImageIcon className="w-3 h-3 mr-1" />图像 · {item.field}</Badge>
              {imgDims && <span className="text-[var(--text-tertiary)] font-mono tabular-nums">{imgDims.w}×{imgDims.h}</span>}
              {item.sizeBytes ? <span className="text-[var(--text-tertiary)] tabular-nums">· {formatBytes(item.sizeBytes)}</span> : null}
            </div>
            <div className="flex items-center gap-1.5">
              <Button variant="soft" size="xs" onClick={() => setLightboxOpen(true)}>
                <Maximize2 className="w-3 h-3" />
                查看大图
              </Button>
              <Button
                variant="secondary"
                size="xs"
                onClick={() => triggerSafeDownload(src, item.filename || `${item.field || 'image'}.png`)}
              >
                <Download className="w-3 h-3" />
                下载原图
              </Button>
            </div>
          </div>
        )}

        <div
          onClick={() => setLightboxOpen(true)}
          className="relative group rounded-2xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] cursor-zoom-in"
        >
          <img
            src={src}
            alt={item.field || '多模态图像'}
            onLoad={(e) => setImgDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className="w-full max-h-[340px] object-contain mx-auto bg-black/5 dark:bg-black/30"
          />
          <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-md text-white text-[11px] opacity-0 group-hover:opacity-100 transition inline-flex items-center gap-1">
            <Maximize2 className="w-3 h-3" />
            点击全屏查看原图
          </div>
        </div>

        <ImageLightbox
          open={lightboxOpen}
          src={src}
          title={`${item.field || '多模态图像'} · 原图审阅`}
          subtitle={item.sizeBytes ? formatBytes(item.sizeBytes) : item.mimeType}
          filename={item.filename || `${item.field || 'verity_image'}.png`}
          onClose={() => setLightboxOpen(false)}
        />
      </div>
    );
  }

  if (modality === 'video') {
    return (
      <div className="space-y-2">
        {!compactHeader && (
          <div className="flex items-center justify-between text-[12px]">
            <div className="flex items-center gap-1.5">
              <Badge tone="purple"><Film className="w-3 h-3 mr-1" />视频 · {item.field}</Badge>
              {item.mimeType && <span className="text-[var(--text-tertiary)] font-mono">{item.mimeType}</span>}
              {item.sizeBytes ? <span className="text-[var(--text-tertiary)] tabular-nums">· {formatBytes(item.sizeBytes)}</span> : null}
            </div>
          </div>
        )}
        <VideoAuditPlayer
          src={src}
          title={item.field}
          mimeType={item.mimeType}
          sizeBytes={item.sizeBytes}
          filename={item.filename}
        />
      </div>
    );
  }

  if (modality === 'audio') {
    return (
      <div className="p-3.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-2.5">
        <div className="flex items-center justify-between text-[12px]">
          <Badge tone="amber"><Music className="w-3 h-3 mr-1" />音频 · {item.field}</Badge>
          <Button
            variant="secondary"
            size="xs"
            onClick={() => triggerSafeDownload(src, item.filename || `${item.field || 'audio'}.mp3`)}
          >
            <Download className="w-3 h-3" />
            下载音频
          </Button>
        </div>
        <audio controls src={src} className="w-full" />
      </div>
    );
  }

  // Native Text Renderer with Ultra-Long Text Protection Notice (>32,000 chars)
  const text = item.value || '';
  const charCount = text.length;
  const isVeryLong = charCount > 2400;
  const exceedsExcel = charCount > 32000;
  const displayed = isVeryLong && !expanded ? `${text.slice(0, 2400)}…` : text;

  return (
    <div className="space-y-2">
      {!compactHeader && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="neutral"><FileText className="w-3 h-3 mr-1" />文本 · {item.field}</Badge>
            <span className="text-[var(--text-tertiary)] tabular-nums">{charCount.toLocaleString()} 字</span>
            {exceedsExcel && (
              <Badge tone="amber">超 Excel 32,767 字上限 · 导出时自动完整拆分至续页</Badge>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            }}
            className="inline-flex items-center gap-1 text-[11.5px] text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
          >
            {copied ? <Check className="w-3 h-3 text-[var(--green)]" /> : <Copy className="w-3 h-3" />}
            {copied ? '已复制全文' : '复制全文'}
          </button>
        </div>
      )}

      <div className="p-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[13px] leading-relaxed whitespace-pre-wrap break-words max-h-[360px] overflow-y-auto apple-scroll">
        {displayed || '(未提取到文本内容)'}
      </div>

      {isVeryLong && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
        >
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {expanded ? '收起长文本预览' : `展开全部 ${charCount.toLocaleString()} 字`}
        </button>
      )}
    </div>
  );
}
