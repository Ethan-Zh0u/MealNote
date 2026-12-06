import React, { useEffect, useRef, useState } from 'react';
import { Camera, Crop, ImagePlus, X } from 'lucide-react';
import { cropImage, rotateImage, shot, steadyShot } from './capture.js';
import { useI18n } from './i18n.js';
import { jpeg } from './local.js';
import grip from './assets/grip.png';
import plate from './assets/plate.png';

export function Capture({ photos, onChange, mode, autoOpen = false, more = 4 }) {
  const { tr } = useI18n();
  const video = useRef(null);
  const stream = useRef(null);
  const inFlight = useRef(null);
  const generation = useRef(0);
  const [camera, setCamera] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [crop, setCrop] = useState(null);
  const [zoom, setZoom] = useState(1.4);
  const [x, setX] = useState(0.5);
  const [y, setY] = useState(0.5);

  function stop() {
    generation.current++;
    inFlight.current?.abort();
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
  }
  useEffect(() => {
    if (autoOpen) void openCamera();
    return () => stop();
  }, [autoOpen]);
  async function openCamera() {
    stop();
    const ticket = generation.current;
    setStatus('');
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } },
      });
      if (generation.current !== ticket) { next.getTracks().forEach(track => track.stop()); return; }
      stream.current = next;
      setCamera(true);
    } catch {
      if (generation.current === ticket) {
        setStatus(tr('Could not open the live camera. Use System camera or Photo library instead.', '无法打开实时相机。可以用「系统相机」或从相册选图。'));
      }
    }
  }
  useEffect(() => {
    if (camera && video.current) video.current.srcObject = stream.current;
  }, [camera]);
  function closeCamera() { stop(); setCamera(false); setBusy(false); setStatus(''); }
  async function record(immediate = false) {
    if (photos.length >= more || !video.current?.videoWidth) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true);
    try {
      const data = immediate ? shot(video.current) : await steadyShot(video.current, setStatus, controller.signal);
      if (controller.signal.aborted) return;
      onChange([...photos, { data, include: true }]);
      closeCamera();
    } catch (error) {
      if (!controller.signal.aborted) setStatus(error.message);
    } finally {
      if (inFlight.current === controller) setBusy(false);
    }
  }
  async function files(event) {
    const picked = Array.from(event.currentTarget.files).slice(0, more - photos.length);
    event.currentTarget.value = '';
    if (!picked.length) return;
    const ticket = generation.current;
    setBusy(true);
    setStatus('');
    try {
      const images = await Promise.all(picked.map(jpeg));
      if (ticket === generation.current) onChange([...photos, ...images.map(data => ({ data, include: true }))]);
    } catch {
      if (ticket === generation.current) setStatus(tr('Could not open this image. Try JPEG or PNG.', '无法打开这张照片。试试 JPEG 或 PNG。'));
    } finally { if (ticket === generation.current) setBusy(false); }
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
    : mode === 'single'
      ? tr('Frame the entire meal clearly', '让整份餐食完整入镜')
      : tr('Frame the cup sticker, bottle, or nutrition label clearly', '让杯贴、瓶身或标签完整入镜');

  return <section className="capture" aria-label={tr('Capture and select photos', '拍照和选图')}>
    {camera ? <>
      <div className="viewfinder"><video ref={video} autoPlay playsInline muted /><p>{angle}</p></div>
      <div className="capture-controls">
        <button type="button" className="primary" onClick={() => record()} disabled={busy}>
          <Camera size={18} />
          {busy ? tr('Holding steady…', '正在自动拍摄…') : tr('Auto capture', '清晰后自动拍')}
        </button>
        <div className="capture-secondary">
          <button type="button" className="secondary" onClick={() => record(true)} disabled={busy}>{tr('Capture now', '立即拍一张')}</button>
          <button type="button" className="secondary" onClick={closeCamera}><X size={16} />{tr('Close camera', '关闭相机')}</button>
        </div>
      </div>
    </> : photos.length < more && <>
      <p className="muted">{angle}</p>
      {mode === 'overhead' && photos.length === 1 && <div className="angle-guide" aria-hidden="true"><img src={plate} alt="" /><img src={grip} alt="" /></div>}
      <div className="capture-controls">
        <button type="button" className="primary" onClick={openCamera} disabled={busy}>
          <Camera size={18} />
          {photos.length ? tr('Take another photo', '再拍一张') : tr('Open live camera', '打开实时相机')}
        </button>
        <div className="capture-secondary">
          <label className="secondary file"><Camera size={16} />{tr('System camera', '系统相机')}<input type="file" accept="image/*" capture="environment" onChange={files} disabled={busy} /></label>
          <label className="secondary file"><ImagePlus size={16} />{tr('Photo library', '从相册选')}<input type="file" accept="image/*" multiple={more > 1} onChange={files} disabled={busy} /></label>
        </div>
      </div>
    </>}
    {photos.length > 0 && <div className="photo-grid">{photos.map((photo, index) => <div key={index}>
      <img src={photo.data} alt={tr(`Photo ${index + 1}`, `照片 ${index + 1}`)} />
      <div className="row">
        {more > 1 && <label className="check"><input type="checkbox" checked={photo.include} onChange={e => onChange(photos.map((current, i) => i === index ? { ...current, include: e.target.checked } : current))} />{tr('Include', '纳入估算')}</label>}
        <button type="button" className="icon" aria-label={tr(`Crop photo ${index + 1}`, `裁剪照片 ${index + 1}`)} onClick={() => { setCrop(index); setZoom(1.4); setX(0.5); setY(0.5); }}><Crop size={17} /></button>
        <button type="button" className="icon" aria-label={tr(`Remove photo ${index + 1}`, `移除照片 ${index + 1}`)} onClick={() => { setCrop(null); onChange(photos.filter((_, i) => i !== index)); }}><X size={17} /></button>
      </div>
    </div>)}</div>}
    {crop !== null && photos[crop] && <div className="crop-panel">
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
    </div>}
    {status && <p role="status" className="muted">{status}</p>}
  </section>;
}
