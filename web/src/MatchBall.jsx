import React, { useEffect, useRef } from 'react';
import { createBall } from './red-ball.js';
import { motionFor } from './match-display.mjs';
import poster from './red-seam.webp';

// One demand-driven loop for the ball only. No per-frame React updates, and
// the score never waits for a render, an animation or a WebGL resource.
function mountBall(button, canvas) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const stage = button.closest('.seam-stage');
  let renderer, frame, previous, visible = false, size;
  let pointer, lastX, lastY, lastTime, velocity, dragged, suppressClick;
  let pitch = .23, yaw = 0, roll = .57;
  let targetX = pitch, targetY = yaw, targetZ = roll;
  let tilt = 0, scroll = 0;

  function paint(time) {
    frame = 0;
    const dt = Math.min(64, time-(previous || time-16));
    previous = time;
    const ease = reduced.matches ? 1 : 1-Math.exp(-dt/(pointer!=null ? 45 : 125));
    const goalX = targetX + tilt;
    const goalZ = targetZ + scroll;
    pitch += (goalX-pitch)*ease;
    yaw += (targetY-yaw)*ease;
    roll += (goalZ-roll)*ease;
    if (renderer) {
      renderer.draw(pitch,yaw,roll,size);
      button.classList.add('enhanced');
    } else {
      button.style.setProperty('--angle',(yaw+roll-.57)+'rad');
    }
    if (Math.abs(goalX-pitch)+Math.abs(targetY-yaw)+Math.abs(goalZ-roll)>.001) request();
  }
  function request() {
    if (visible && !frame && !document.hidden) frame = requestAnimationFrame(paint);
  }
  function init() {
    try { renderer = createBall(canvas); }
    catch { renderer = null; }
    request();
  }
  function lost(event) {
    event.preventDefault();
    renderer = null;
    button.classList.remove('enhanced');
  }
  function resize() {
    size = Math.min(840, Math.ceil(button.clientWidth*Math.min(2,devicePixelRatio || 1)));
    request();
  }
  function move(event) {
    if (event.pointerId===pointer) {
      const dx = event.clientX-lastX, dy = event.clientY-lastY;
      velocity = .45*velocity + .55*dx/Math.max(8,event.timeStamp-lastTime);
      lastTime = event.timeStamp;
      dragged += Math.abs(dx)+Math.abs(dy);
      targetY -= dx*4/button.clientWidth;
      targetZ -= dx*2/button.clientWidth;
      targetX -= dy*3/button.clientWidth;
      lastX = event.clientX;
      lastY = event.clientY;
    } else if (!reduced.matches && event.pointerType==='mouse') {
      const rect = button.getBoundingClientRect();
      tilt = (event.clientY-rect.top)/rect.height*.27-.135;
    } else return;
    request();
  }
  function down(event) {
    if (event.button!==0 || pointer!=null) return;
    pointer = event.pointerId;
    dragged = velocity = 0;
    lastTime = event.timeStamp;
    lastX = event.clientX;
    lastY = event.clientY;
    suppressClick = false;
    button.setPointerCapture(pointer);
  }
  function release(event) {
    if (event.pointerId!==pointer) return;
    pointer = null;
    suppressClick = dragged>4;
    if (suppressClick && !reduced.matches && event.timeStamp-lastTime<75) {
      const impulse = Math.max(-3,Math.min(3,velocity*340/button.clientWidth));
      targetY -= impulse;
      targetZ -= impulse*.45;
      request();
    }
  }
  function spin(event) {
    if (event.detail && suppressClick) return;
    targetY += reduced.matches ? .65 : Math.PI*2;
    targetZ += reduced.matches ? .45 : Math.PI*2;
    request();
  }
  function keyboard(event) {
    if (event.key==='ArrowRight' || event.key==='ArrowLeft') {
      const sign = event.key==='ArrowRight' ? 1 : -1;
      targetY -= .36*sign;
      targetZ -= .17*sign;
    } else if (event.key==='Home') {
      targetX = .23;
      targetY = 0;
      targetZ = .57;
      pitch = targetX; yaw = 0; roll = targetZ;
    } else return;
    event.preventDefault();
    request();
  }
  function onScroll() {
    if (!visible) return;
    scroll = reduced.matches ? 0 : -Math.min(1.6,window.scrollY/420);
    request();
  }
  const controller = new AbortController();
  const listen = (node,type,callback) => node.addEventListener(type,callback,{signal:controller.signal,passive:type==='scroll'});
  listen(canvas,'webglcontextlost',lost);
  listen(canvas,'webglcontextrestored',init);
  listen(button,'pointerdown',down);
  listen(button,'pointermove',move);
  listen(button,'lostpointercapture',release);
  listen(button,'pointerleave',()=>{tilt=0;request();});
  listen(button,'click',spin);
  listen(button,'keydown',keyboard);
  listen(window,'scroll',onScroll);
  listen(document,'visibilitychange',request);
  listen(reduced,'change',()=>{delete stage.dataset.hit;tilt=0;onScroll();});
  const bounds = new ResizeObserver(resize);
  bounds.observe(button);
  const observer = new IntersectionObserver(([entry])=>{
    visible = entry.isIntersecting;
    if (visible) onScroll();
  });
  observer.observe(stage);
  resize();
  init();

  return {
    impact(kind) {
      if (reduced.matches || !visible || document.hidden || pointer!=null) return;
      // Small movements for singles and dots. Boundaries get a full turn.
      if (kind!=='delivery') {
        targetZ += kind==='six' ? Math.PI*2 : kind==='four' ? -Math.PI*2 : 0;
        stage.dataset.hit = kind;
        stage.getAnimations({subtree:true}).forEach(animation=>{
          if (animation.animationName?.startsWith('hit-')) {
            animation.currentTime = 0;
            animation.play();
          }
        });
      } else {
        roll += .075;
      }
      request();
    },
    dispose() {
      controller.abort();
      observer.disconnect();
      bounds.disconnect();
      cancelAnimationFrame(frame);
      renderer?.dispose();
    }
  };
}

export function MatchBall({last, live}) {
  const button = useRef(null);
  const canvas = useRef(null);
  const instance = useRef(null);
  const previous = useRef(null);
  useEffect(()=>{
    instance.current = mountBall(button.current,canvas.current);
    return ()=>instance.current.dispose();
  },[]);
  useEffect(()=>{
    // Avoid celebrating history hydration, commentary edits and reconnect batches.
    if (live && last && previous.current===last.seq-1) instance.current?.impact(motionFor(last));
    previous.current = live ? last?.seq : null;
  },[live,last?.seq]);

  return <div className="seam-stage">
    <svg className="flight" viewBox="0 0 600 430" fill="none" aria-hidden="true">
      <g transform="rotate(-26 300 215)" stroke="currentColor">
        <ellipse cx="300" cy="215" rx="323" ry="110"/>
        <ellipse cx="300" cy="215" rx="304" ry="95" strokeDasharray="3 7"/>
        <circle cx="571" cy="155" r="5" fill="currentColor"/>
        <circle cx="55" cy="287" r="4" fill="currentColor"/>
      </g>
    </svg>
    <span className="ball-shadow" aria-hidden="true"/>
    <button ref={button} type="button" className="spin-ball" aria-label="Spin cricket ball" aria-describedby="spin-help">
      <img src={poster} alt="" draggable="false" />
      <canvas ref={canvas} aria-hidden="true"/>
    </button>
    <span id="spin-help" className="kb-sr">Drag to turn the ball, or use the left and right arrows. Press Home to reset.</span>
    <span className="spin-hint" aria-hidden="true">
      <svg viewBox="0 0 28 20" width="28" height="20" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M10 15C-2 14-1 5 14 5s16 9 2 10m4-4-4 4 4 4"/>
      </svg> Drag to spin
    </span>
    <div className="impact" aria-hidden="true"><i/><i/><i/><b/></div>
  </div>;
}
