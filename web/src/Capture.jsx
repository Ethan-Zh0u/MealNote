import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, Crop, ImagePlus, X } from 'lucide-react';
import { cropImage, rotateImage, shot } from './capture.js';
import { useI18n } from './i18n.js';
import { jpeg } from './local.js';
import grip from './assets/grip.png';
import plate from './assets/plate.png';

const GUIDE_CYCLE_MS = 3000;
const GUIDE_TARGET = { x: 136, y: 206 };
const GUIDE_ORBIT_R = 136;
const GUIDE_ARC_R = 183;
const GUIDE_ARC_START = -0.03;
const GUIDE_MAX_THETA = Math.PI / 4;

const easeInOutCubic = t => {
  const x = Math.min(Math.max(t, 0), 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const smoothStep = t => {
  const x = Math.min(Math.max(t, 0), 1);
  return x * x * (3 - 2 * x);
};
const orbitPoint = (angle, radius) => ({
  x: GUIDE_TARGET.x + radius * Math.sin(angle),
  y: GUIDE_TARGET.y - radius * Math.cos(angle),
});

function guideState(u, reduceMotion) {
  if (reduceMotion) {
    return { theta: GUIDE_MAX_THETA, actorOpacity: 1, ghostOpacity: 1, arcProgress: 1, arcGuideOpacity: 0.32 };
  }
  if (u < 0.17) {
    return { theta: 0, actorOpacity: 1, ghostOpacity: 0, arcProgress: 0, arcGuideOpacity: 0.28 };
  }
  if (u < 0.56) {
    const t = (u - 0.17) / 0.39;
    const eased = easeInOutCubic(t);
    return { theta: GUIDE_MAX_THETA * eased, actorOpacity: 1, ghostOpacity: smoothStep(t / 0.24), arcProgress: eased, arcGuideOpacity: 0.28 };
  }
  if (u < 0.82) {
    return { theta: GUIDE_MAX_THETA, actorOpacity: 1, ghostOpacity: 1, arcProgress: 1, arcGuideOpacity: 0.28 };
  }
  if (u < 0.915) {
    const fadeOut = 1 - smoothStep((u - 0.82) / 0.095);
    return { theta: GUIDE_MAX_THETA, actorOpacity: fadeOut, ghostOpacity: fadeOut, arcProgress: 1, arcGuideOpacity: 0.28 * fadeOut };
  }
  const fadeIn = smoothStep((u - 0.915) / 0.085);
  return { theta: 0, actorOpacity: fadeIn, ghostOpacity: 0, arcProgress: 0, arcGuideOpacity: 0.28 * fadeIn };
}

function arcPath(toAngle) {
  const s = orbitPoint(GUIDE_ARC_START, GUIDE_ARC_R);
  const e = orbitPoint(toAngle, GUIDE_ARC_R);
  return `M ${s.x.toFixed(1)} ${s.y.toFixed(1)} A ${GUIDE_ARC_R} ${GUIDE_ARC_R} 0 0 1 ${e.x.toFixed(1)} ${e.y.toFixed(1)}`;
}

function AngleGuide() {
  const [progress, setProgress] = useState(0);
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return undefined;
    const onChange = e => setReduced(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (reduced) return undefined;
    let frame = 0;
    const start = performance.now();
    const tick = now => {
      setProgress(((now - start) % GUIDE_CYCLE_MS) / GUIDE_CYCLE_MS);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reduced]);

  const s = guideState(progress, reduced);
  const lens = orbitPoint(s.theta, GUIDE_ORBIT_R);
  const startLens = orbitPoint(0, GUIDE_ORBIT_R);
  const activeArcAngle = GUIDE_ARC_START + (GUIDE_MAX_THETA - GUIDE_ARC_START) * s.arcProgress;
  const tip = orbitPoint(activeArcAngle, GUIDE_ARC_R);
  const deg = s.theta * (180 / Math.PI);
  const tipDeg = activeArcAngle * (180 / Math.PI);

  return <svg className="angle-guide" viewBox="0 0 384 280" aria-hidden="true">
    <line x1={lens.x} y1={lens.y} x2={GUIDE_TARGET.x} y2={GUIDE_TARGET.y}
      stroke="rgba(255,255,255,0.68)" strokeWidth="1.2" strokeDasharray="3 4" opacity={s.actorOpacity} />
    <image href={plate} x="16" y="168" width="240" height="80" />
    {s.ghostOpacity > 0.01 && <g transform={`translate(${startLens.x} ${startLens.y})`} opacity={s.ghostOpacity * 0.58}>
      <path d="M 29 -20 L -6 -20 Q -9 -20 -11 -18 L -19 -11 Q -23 -6 -17 -6 L 29 -6"
        fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
    </g>}
    <path d={arcPath(GUIDE_MAX_THETA)} fill="none" stroke="#fff" strokeWidth="2"
      strokeLinecap="round" strokeDasharray="4 6" opacity={s.arcGuideOpacity} />
    {s.arcProgress > 0.02 && <>
      <path d={arcPath(activeArcAngle)} fill="none" stroke="#fff" strokeWidth="2.2"
        strokeLinecap="round" strokeDasharray="4 6" opacity={s.actorOpacity} />
      <g transform={`translate(${tip.x} ${tip.y}) rotate(${tipDeg})`} opacity={s.actorOpacity}>
        <path d="M -9 -4.9 L 0 0 L -9 4.9" fill="none" stroke="#fff" strokeWidth="2.2"
          strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </>}
    {s.actorOpacity > 0.01 && <g transform={`translate(${lens.x} ${lens.y}) rotate(${deg})`} opacity={s.actorOpacity}>
      <image href={grip} x="-22.95" y="-62.22" width="306" height="102" />
    </g>}
  </svg>;
}

export function Capture({ photos, onChange, mode, onMode, onCancel, onUseFirst, autoOpen = false,
  more = 4, review = false, disabled = false }) {
  const { tr } = useI18n();
  const video = useRef(null);
  const viewfinder = useRef(null);
  const stream = useRef(null);
  const mounted = useRef(false);
  const flashTimer = useRef(0);
  const readyTimer = useRef(0);
  const [live, setLive] = useState(false);
  const [flashing, setFlashing] = useState(false);
  const generation = useRef(0);
  const [camera, setCamera] = useState(autoOpen);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [crop, setCrop] = useState(null);
  const [zoom, setZoom] = useState(1.4);
  const [x, setX] = useState(0.5);
  const [y, setY] = useState(0.5);

  function stop() {
    generation.current++;
    clearTimeout(readyTimer.current);
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }
  function markLive() {
    const el = video.current;
    if (!el || !el.videoWidth || !el.videoHeight) return;
    const ticket = generation.current;
    clearTimeout(readyTimer.current);
    const reveal = () => {
      if (mounted.current && generation.current === ticket && stream.current && video.current?.videoWidth) {
        setLive(true);
      }
    };
    if (typeof el.requestVideoFrameCallback === 'function') {
      let frames = 0;
      const waitFrames = () => {
        if (generation.current !== ticket) return;
        frames += 1;
        if (frames >= 4) {
          readyTimer.current = setTimeout(reveal, 120);
        } else {
          el.requestVideoFrameCallback(waitFrames);
        }
      };
      el.requestVideoFrameCallback(waitFrames);
      readyTimer.current = setTimeout(reveal, 550);
    } else {
      readyTimer.current = setTimeout(reveal, 350);
    }
  }
  useEffect(() => {
    if (!camera) return;
    setLive(false);
    const ticket = generation.current;
    const hide = () => { if (document.hidden) setCamera(false); };
    const dialog = viewfinder.current;
    const exit = dialog?.querySelector('[data-camera-back]');
    exit?.focus({ preventScroll: true });
    const onKey = e => {
      // Use the current button handler. The first angle may have been
      // captured since this media stream opened.
      if (e.key === 'Escape') { e.preventDefault(); exit?.click(); return; }
      if (e.key !== 'Tab' || !dialog) return;
      const controls = dialog.querySelectorAll('button:enabled,input:enabled');
      const first = controls[0], last = controls[controls.length - 1];
      if (!dialog.contains(document.activeElement) || document.activeElement === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('keydown', onKey);
    async function start() {
      try {
        const next = await navigator.mediaDevices.getUserMedia({
          audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } },
        });
        if (generation.current !== ticket) { next.getTracks().forEach(track => track.stop()); return; }
        stream.current = next;
        if (video.current) {
          video.current.srcObject = next;
          await video.current.play();
        }
      } catch {
        if (generation.current !== ticket) return;
        setStatus(tr('Camera access unavailable. Take a photo with your phone or choose one from your library.', '相机暂不可用。可以用手机拍照，或从相册选一张。'));
        setCamera(false);
      }
    }
    void start();
    return () => {
      stop();
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('keydown', onKey);
    };
  }, [camera]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(flashTimer.current);
      clearTimeout(readyTimer.current);
    };
  }, []);
  function triggerShutterFeedback() {
    try { navigator.vibrate?.(35); } catch {}
    clearTimeout(flashTimer.current);
    setFlashing(true);
    flashTimer.current = setTimeout(() => {
      if (mounted.current) setFlashing(false);
    }, 220);
  }
  function openCamera() { setLive(false); setCamera(true); setStatus(''); }
  function closeCamera() {
    setCamera(false); setBusy(false); setStatus('');
    if (onCancel && !photos.length) onCancel();
  }
  function accept(additions) {
    const next = [...photos, ...additions];
    onChange(next);
    if (mode !== 'overhead' || next.length >= more) setCamera(false);
  }
  function record() {
    if (busy || !live || photos.length >= more || !video.current?.videoWidth) return;
    try {
      const data = shot(video.current);
      triggerShutterFeedback();
      accept([{ data }]);
      setStatus('');
    } catch { setStatus(tr('Could not take a photo. Try again.', '拍摄失败，请重试。')); }
  }
  async function files(event) {
    const picked = Array.from(event.currentTarget.files).slice(0, more - photos.length);
    event.currentTarget.value = '';
    if (!picked.length) return;
    setBusy(true);
    setStatus('');
    try {
      const images = await Promise.all(picked.map(jpeg));
      if (mounted.current) accept(images.map(data => ({ data })));
    } catch {
      if (mounted.current) setStatus(tr('Could not open this image. Try JPEG or PNG.', '无法打开这张照片。试试 JPEG 或 PNG。'));
    } finally { if (mounted.current) setBusy(false); }
  }
  async function rotate(index) {
    try {
      const data = await rotateImage(photos[index].data);
      onChange(photos.map((photo, i) => i === index ? { ...photo, data, original: photo.original ?? photo.data } : photo));
      setCrop(null);
    } catch { setStatus(tr('Could not rotate this photo right now.', '这张照片暂时无法旋转。')); }
  }
  async function applyCrop() {
    try {
      const data = await cropImage(photos[crop].original ?? photos[crop].data, zoom, x, y);
      onChange(photos.map((photo, index) => index === crop ? { ...photo, data, original: photo.original ?? photo.data } : photo));
      setCrop(null);
    } catch { setStatus(tr('Could not crop this photo right now.', '这张照片暂时无法裁剪。')); }
  }
  const angle = mode === 'overhead'
    ? (photos.length === 0
      ? tr('Capture the whole meal from directly above', '从上方拍下整份餐食')
      : tr('Keep the lens aimed at the plate and take a second shot from the side', '保持镜头对准餐盘，再从侧面拍一张'))
    : ({
      single: tr('Frame the entire meal clearly', '让整份餐食完整入镜'),
      drink: tr('Frame the whole drink and any visible branding', '拍全饮品，尽量让品牌入镜'),
      receipt: tr('Choose a clear image of your order', '选一张清楚的订单截图'),
      label: tr('Keep the cup sticker or nutrition label in focus', '对准杯贴或营养表，拍清文字'),
    })[mode];

  const library = <label className="secondary file camera-library"><ImagePlus size={20} />{tr('Library', '相册')}
    <input type="file" accept="image/*" aria-label={tr('Choose photo', '选择照片')}
      multiple={more - photos.length > 1} onChange={files} disabled={busy || disabled} />
  </label>;
  return <section className="capture" aria-label={tr('Capture and select photos', '拍照和选图')}>
    {!review && camera && <div role="dialog" aria-modal="true" ref={viewfinder} className="viewfinder" aria-label={tr('Camera', '相机')}>
      <video ref={video} className={live ? 'live' : ''} autoPlay playsInline muted onPlaying={markLive} onResize={markLive} />
      {flashing && <div className="shutter-flash" aria-hidden="true" />}
      <div className="camera-head">
        <button type="button" className="icon" data-camera-back="" aria-label={tr('Close camera', '关闭相机')} onClick={closeCamera}><X /></button>
        <div className="camera-prompt">
          {mode === 'overhead' && photos.length === 1 && <span className="camera-step-ok"><Check size={14} />{tr('Shot 1 saved (1/2)', '第 1 张已拍好（1/2）')}</span>}
          <p role="status">{status || (live ? angle : tr('Opening camera…', '正在打开相机…'))}</p>
        </div>
      </div>
      {mode === 'overhead' && photos.length === 1 && <AngleGuide />}
      <div className="camera-bottom">
        {onMode && !photos.length && <div className="camera-modes">
          <button type="button" disabled={busy} aria-pressed={mode === 'single'} onClick={() => onMode('single')}>{tr('Single', '拍一张')}</button>
          <button type="button" disabled={busy} aria-pressed={mode === 'overhead'} onClick={() => onMode('double')}>{tr('Two angles', '双角度')}</button>
        </div>}
        <div className="camera-controls">
          {mode === 'overhead' && photos.length === 1
            ? <div className="camera-thumb" aria-label={tr('First photo captured', '已拍第 1 张')}>
                <img src={photos[0].data} alt="" />
                <span><Check size={12} />1/2</span>
              </div>
            : library}
          <button type="button" className="shutter" aria-label={tr('Take photo', '拍照')} onClick={record} disabled={busy || !live} />
          {mode === 'overhead' && photos.length === 1 && onUseFirst &&
            <button type="button" className="text" disabled={busy} onClick={() => { setCamera(false); onUseFirst(); }}>
              {tr('Use first', '只用首张')}</button>}
        </div>
      </div>
    </div>}
    {!review && !camera && photos.length < more && <>
      <p className="muted">{angle}</p>
      {onMode && !photos.length && <div className="segments">
        <button disabled={busy || disabled} aria-pressed={mode === 'single'} onClick={() => onMode('single')}>{tr('Single', '拍一张')}</button>
        <button disabled={busy || disabled} aria-pressed={mode === 'overhead'} onClick={() => onMode('double')}>{tr('Two angles', '双角度')}</button>
      </div>}
      <div className="columns">
        {status ? <label className="secondary file"><Camera size={18} />{tr('Phone camera', '手机拍照')}<input type="file" accept="image/*" capture="environment" onChange={files} disabled={busy || disabled} /></label> :
          <button type="button" className="primary" onClick={openCamera} disabled={busy || disabled}>
            <Camera size={18} />{photos.length ? tr('Next photo', '再拍一张') : tr('Take photo', '拍照')}
          </button>}
        {library}
      </div>
    </>}
    {!camera && photos.length > 0 && <div className="photo-grid">{photos.map((photo, index) => <div key={index}>
      <img src={photo.data} alt={tr(`Photo ${index + 1}`, `照片 ${index + 1}`)} />
      <div className="row">
        <button type="button" className="icon" disabled={busy || disabled} aria-label={tr(`Crop photo ${index + 1}`, `裁剪照片 ${index + 1}`)} onClick={() => { setCrop(index); setZoom(1.4); setX(0.5); setY(0.5); }}><Crop size={17} /></button>
        <button type="button" className="icon" disabled={busy || disabled} aria-label={tr(`Remove photo ${index + 1}`, `移除照片 ${index + 1}`)} onClick={() => { setCrop(null); onChange(photos.filter((_, i) => i !== index)); }}><X size={17} /></button>
      </div>
    </div>)}</div>}
    {crop !== null && photos[crop] && <fieldset disabled={disabled} className="crop-panel">
      <div className="crop-window"><img style={{ transformOrigin: `${x * 100}% ${y * 100}%`, transform: `scale(${zoom})` }} src={photos[crop].original ?? photos[crop].data} alt={tr('Crop preview', '裁剪预览')} /></div>
      <label>{tr('Zoom', '放大')}<input type="range" min="1" max="4" step="0.1" value={zoom} onChange={e => setZoom(+e.target.value)} /></label>
      <div className="columns">
        <label>{tr('Horizontal', '左右')}<input type="range" min="0" max="1" step="0.01" value={x} onChange={e => setX(+e.target.value)} /></label>
        <label>{tr('Vertical', '上下')}<input type="range" min="0" max="1" step="0.01" value={y} onChange={e => setY(+e.target.value)} /></label>
      </div>
      <div className="chips"><button type="button" onClick={applyCrop}>{tr('Apply crop', '使用裁剪')}</button><button type="button" onClick={() => rotate(crop)}>{tr('Rotate', '旋转')}</button><button data-camera-back="" type="button" onClick={() => setCrop(null)}>{tr('Cancel', '取消')}</button>
        {photos[crop].original && <button type="button" onClick={() => {
          onChange(photos.map((photo, i) => i === crop ? { ...photo, data: photo.original, original: undefined } : photo)); setCrop(null);
        }}>{tr('Reset', '恢复原图')}</button>}</div>
    </fieldset>}
    {!camera && status && <p role="status" className="muted">{status}</p>}
  </section>;
}
