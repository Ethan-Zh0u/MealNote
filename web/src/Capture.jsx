import React, { useEffect, useRef, useState } from 'react';
import { Camera, Crop, ImagePlus, X } from 'lucide-react';
import { cropImage, rotateImage, shot, steadyShot } from './capture.js';
import { jpeg } from './local.js';
import grip from '../../ios/FitTwinCaptureArt/grip.png';
import plate from '../../ios/FitTwinCaptureArt/plate.png';

export function Capture({ photos, onChange, mode, autoOpen = false, more = 4 }) {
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
    } catch (error) {
      if (generation.current === ticket) setStatus('无法打开实时相机。可以用「系统相机」或从相册选图。');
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
      if (ticket === generation.current) setStatus('无法打开这张照片。试试 JPEG 或 PNG。');
    } finally { if (ticket === generation.current) setBusy(false); }
  }
  async function rotate(index) {
    try {
      const data = await rotateImage(photos[index].data);
      onChange(photos.map((photo, i) => i === index ? { ...photo, data, original: photo.original ?? photo.data } : photo));
      setCrop(null);
    } catch { setStatus('这张照片暂时无法旋转。'); }
  }
  async function applyCrop() {
    try {
      const data = await cropImage(photos[crop].original ?? photos[crop].data, zoom, x, y);
      onChange(photos.map((photo, index) => index === crop ? { ...photo, data, original: photo.original ?? photo.data } : photo));
      setCrop(null);
    } catch { setStatus('这张照片暂时无法裁剪。'); }
  }
  const angle = mode === 'overhead' ? (photos.length === 0 ? '从上方拍下整份餐食' : '保持镜头对准餐盘，再从侧面拍一张') : mode === 'single' ? '让整份餐食完整入镜' : '让杯贴、瓶身或标签完整入镜';

  return <section className="capture" aria-label="拍照和选图">
    {camera ? <>
      <div className="viewfinder"><video ref={video} autoPlay playsInline muted /><p>{angle}</p></div>
      <div className="chips">
        <button type="button" className="primary" onClick={() => record()} disabled={busy}>清晰后拍摄</button>
        {!busy && <button type="button" onClick={() => record(true)}>立即拍摄</button>}
        <button type="button" onClick={closeCamera}>关闭相机</button>
      </div>
    </> : photos.length < more && <>
      <p className="muted">{angle}</p>
      {mode === 'overhead' && photos.length === 1 && <div className="angle-guide" aria-hidden="true"><img src={plate} alt="" /><img src={grip} alt="" /></div>}
      <div className="chips">
        <button type="button" onClick={openCamera} disabled={busy}><Camera size={18} />{photos.length ? '加拍一张' : '打开相机'}</button>
        <label className="secondary file">系统相机<input type="file" accept="image/*" capture="environment" onChange={files} disabled={busy} /></label>
        <label className="secondary file"><ImagePlus size={18} />相册<input type="file" accept="image/*" multiple={more > 1} onChange={files} disabled={busy} /></label>
      </div>
    </>}
    {photos.length > 0 && <div className="photo-grid">{photos.map((photo, index) => <div key={index}>
      <img src={photo.data} alt={`照片 ${index + 1}`} />
      <div className="row">
        {more > 1 && <label className="check"><input type="checkbox" checked={photo.include} onChange={e => onChange(photos.map((current, i) => i === index ? { ...current, include: e.target.checked } : current))} />纳入估算</label>}
        <button type="button" className="icon" aria-label={`裁剪照片 ${index + 1}`} onClick={() => { setCrop(index); setZoom(1.4); setX(0.5); setY(0.5); }}><Crop size={17} /></button>
        <button type="button" className="icon" aria-label={`移除照片 ${index + 1}`} onClick={() => { setCrop(null); onChange(photos.filter((_, i) => i !== index)); }}><X size={17} /></button>
      </div>
    </div>)}</div>}
    {crop !== null && photos[crop] && <div className="crop-panel">
      <div className="crop-window"><img style={{ transformOrigin: `${x * 100}% ${y * 100}%`, transform: `scale(${zoom})` }} src={photos[crop].original ?? photos[crop].data} alt="裁剪预览" /></div>
      <label>放大<input type="range" min="1" max="4" step="0.1" value={zoom} onChange={e => setZoom(+e.target.value)} /></label>
      <div className="columns">
        <label>左右<input type="range" min="0" max="1" step="0.01" value={x} onChange={e => setX(+e.target.value)} /></label>
        <label>上下<input type="range" min="0" max="1" step="0.01" value={y} onChange={e => setY(+e.target.value)} /></label>
      </div>
      <div className="chips"><button type="button" onClick={applyCrop}>使用裁剪</button><button type="button" onClick={() => rotate(crop)}>旋转</button><button type="button" onClick={() => setCrop(null)}>取消</button>
        {photos[crop].original && <button type="button" onClick={() => {
          onChange(photos.map((photo, i) => i === crop ? { ...photo, data: photo.original, original: undefined } : photo)); setCrop(null);
        }}>恢复原图</button>}</div>
    </div>}
    {status && <p role="status" className="muted">{status}</p>}
  </section>;
}
