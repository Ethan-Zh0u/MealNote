import React, { useEffect, useRef, useState } from 'react';
import { Camera, Crop, ImagePlus, X } from 'lucide-react';
import { cropImage, rotateImage, shot } from './capture.js';
import { useI18n } from './i18n.js';
import { jpeg } from './local.js';
import grip from './assets/grip.png';
import plate from './assets/plate.png';

export function Capture({ photos, onChange, mode, onMode, onCancel, onUseFirst, autoOpen = false,
  more = 4, review = false, disabled = false }) {
  const { tr } = useI18n();
  const video = useRef(null);
  const stream = useRef(null);
  const dialog = useRef(null);
  const mounted = useRef(false);
  const [live, setLive] = useState(false);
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
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
  }
  useEffect(() => {
    if (!camera) return;
    const modal = dialog.current;
    const ticket = generation.current;
    modal.showModal();
    const hide = () => { if (document.hidden) setCamera(false); };
    document.addEventListener('visibilitychange', hide);
    async function start() {
      try {
        const next = await navigator.mediaDevices.getUserMedia({
          audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } },
        });
        if (generation.current !== ticket) { next.getTracks().forEach(track => track.stop()); return; }
        stream.current = next;
        video.current.srcObject = next;
        await video.current.play();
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
      modal.close();
    };
  }, [camera]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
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
    {!review && <dialog ref={dialog} className="viewfinder" aria-label={tr('Camera', '相机')}
      onCancel={e => { e.preventDefault(); closeCamera(); }}>
      <video ref={video} autoPlay playsInline muted onPlaying={() => setLive(true)} />
      <div className="camera-head">
        <button type="button" className="icon" aria-label={tr('Close camera', '关闭相机')} onClick={closeCamera}><X /></button>
        <p role="status">{status || (live ? angle : tr('Opening camera…', '正在打开相机…'))}</p>
      </div>
      {mode === 'overhead' && photos.length === 1 && <div className="angle-guide" aria-hidden="true">
        <img src={plate} alt="" /><img src={grip} alt="" />
      </div>}
      <div className="camera-bottom">
        {onMode && !photos.length && <div className="camera-modes">
          <button type="button" disabled={busy} aria-pressed={mode === 'single'} onClick={() => onMode('single')}>{tr('Single', '拍一张')}</button>
          <button type="button" disabled={busy} aria-pressed={mode === 'overhead'} onClick={() => onMode('double')}>{tr('Two angles', '双角度')}</button>
        </div>}
        <div className="camera-controls">
          {library}
          <button type="button" className="shutter" aria-label={tr('Take photo', '拍照')} onClick={record} disabled={busy || !live} />
          {mode === 'overhead' && photos.length === 1 && onUseFirst &&
            <button type="button" className="text" disabled={busy} onClick={() => { setCamera(false); onUseFirst(); }}>
              {tr('Use first', '只用首张')}</button>}
        </div>
      </div>
    </dialog>}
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
      <div className="chips"><button type="button" onClick={applyCrop}>{tr('Apply crop', '使用裁剪')}</button><button type="button" onClick={() => rotate(crop)}>{tr('Rotate', '旋转')}</button><button type="button" onClick={() => setCrop(null)}>{tr('Cancel', '取消')}</button>
        {photos[crop].original && <button type="button" onClick={() => {
          onChange(photos.map((photo, i) => i === crop ? { ...photo, data: photo.original, original: undefined } : photo)); setCrop(null);
        }}>{tr('Reset', '恢复原图')}</button>}</div>
    </fieldset>}
    {!camera && status && <p role="status" className="muted">{status}</p>}
  </section>;
}
