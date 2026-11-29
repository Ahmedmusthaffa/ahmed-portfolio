(function() {
  const pageLoadTime = Date.now();
  const FIRST_FRAME_INDEX = 24; // Trim initial 1 second (24 frames) to eliminate left-side shadow
  const LAST_FRAME_INDEX = 191;
  const TOTAL_FRAMES = (LAST_FRAME_INDEX - FIRST_FRAME_INDEX + 1); // 168 clean Studio HD frames (024 to 191)
  const FRAME_DIR = 'background video-hd';
  
  const canvas = document.getElementById('frame-canvas');
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  
  const loader = document.getElementById('loader');
  const loaderBar = document.getElementById('loader-bar');
  const loaderPercent = document.getElementById('loader-percent');
  const scrollHint = document.getElementById('scroll-hint');
  
  const frames = new Array(TOTAL_FRAMES);
  const bitmaps = new Array(TOTAL_FRAMES);
  const loadedIndices = [];
  const requestedIndices = new Set();
  let loadedCount = 0;
  
  let targetScrollProgress = 0;
  let currentScrollProgress = 0;
  let currentFrameIndex = 0;
  let lastDrawnSource = null;
  let lastDrawnFrameIndex = -1;
  let isLoaded = false;
  let needsRedraw = false;
  
  // Cache layout metrics to eliminate forced reflows during scroll
  let cachedMaxScroll = 1;
  let cachedWinW = window.innerWidth || 1920;
  let cachedWinH = window.innerHeight || 1080;
  
  function updateScrollMetrics() {
    cachedWinW = window.innerWidth || document.documentElement.clientWidth;
    cachedWinH = window.innerHeight || document.documentElement.clientHeight;
    const docH = Math.max(
      document.body.scrollHeight || 0,
      document.documentElement.scrollHeight || 0
    );
    cachedMaxScroll = Math.max(1, docH - cachedWinH);
  }

  function getFrameUrl(index) {
    const frameNum = String(index + FIRST_FRAME_INDEX).padStart(3, '0');
    return `${FRAME_DIR}/frame-${frameNum}.webp`;
  }

  function finishLoading() {
    if (isLoaded) return;
    isLoaded = true;
    if (loader) {
      loader.classList.add('hidden');
      setTimeout(() => {
        loader.style.display = 'none';
      }, 350);
    }
    needsRedraw = true;
  }
  
  function registerLoadedFrame(idx) {
    let low = 0, high = loadedIndices.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (loadedIndices[mid] === idx) return;
      if (loadedIndices[mid] < idx) low = mid + 1;
      else high = mid - 1;
    }
    loadedIndices.splice(low, 0, idx);
  }

  // O(log K) instant nearest-frame lookup with binary search (Zero CPU lag during fast flicking)
  function getNearestLoadedFrame(targetIndex) {
    if (bitmaps[targetIndex]) {
      return { frame: bitmaps[targetIndex], isExact: true };
    }
    if (frames[targetIndex] && frames[targetIndex].complete && frames[targetIndex].naturalWidth > 0) {
      return { frame: frames[targetIndex], isExact: true };
    }
    if (!loadedIndices.length) return { frame: null, isExact: false };

    let low = 0, high = loadedIndices.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (loadedIndices[mid] === targetIndex) {
        const exact = bitmaps[targetIndex] || frames[targetIndex];
        return { frame: exact, isExact: true };
      }
      if (loadedIndices[mid] < targetIndex) low = mid + 1;
      else high = mid - 1;
    }

    let bestIdx = loadedIndices[0];
    let bestDist = Math.abs(bestIdx - targetIndex);

    if (low < loadedIndices.length) {
      const dist = Math.abs(loadedIndices[low] - targetIndex);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = loadedIndices[low];
      }
    }
    if (high >= 0) {
      const dist = Math.abs(loadedIndices[high] - targetIndex);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = loadedIndices[high];
      }
    }

    const frame = bitmaps[bestIdx] || frames[bestIdx];
    return { frame, isExact: false };
  }

  // Paced Loading Queue (Prevents network & main thread congestion)
  const loadQueue = [];
  let activeLoads = 0;
  const MAX_CONCURRENT_LOADS = 6;

  function processQueue() {
    while (activeLoads < MAX_CONCURRENT_LOADS && loadQueue.length > 0) {
      const item = loadQueue.shift();
      executeLoadFrame(item.index, item.priority);
    }
  }

  function queueFrame(i, priority = false) {
    if (i < 0 || i >= TOTAL_FRAMES || requestedIndices.has(i)) return;
    requestedIndices.add(i);

    if (priority) {
      loadQueue.unshift({ index: i, priority: true });
    } else {
      loadQueue.push({ index: i, priority: false });
    }
    processQueue();
  }

  function executeLoadFrame(i, priority = false) {
    activeLoads++;
    const url = getFrameUrl(i);

    if (typeof window.createImageBitmap === 'function' && typeof window.fetch === 'function') {
      fetch(url, { priority: priority ? 'high' : 'auto' })
        .then(res => {
          if (!res.ok) throw new Error('Fetch failed');
          return res.blob();
        })
        .then(blob => createImageBitmap(blob, { imageOrientation: 'none', premultiplyAlpha: 'premultiply' }))
        .then(bmp => {
          bitmaps[i] = bmp;
          registerLoadedFrame(i);
          onFrameReady(i);
        })
        .catch(() => {
          fallbackLoadImage(i, url, priority);
        })
        .finally(() => {
          activeLoads--;
          processQueue();
        });
      return;
    }

    fallbackLoadImage(i, url, priority);
  }

  function fallbackLoadImage(i, url, priority) {
    const img = new Image();
    if (priority) img.fetchPriority = 'high';
    frames[i] = img;

    img.onload = () => {
      registerLoadedFrame(i);
      onFrameReady(i);
      activeLoads = Math.max(0, activeLoads - 1);
      processQueue();
    };

    img.onerror = () => {
      activeLoads = Math.max(0, activeLoads - 1);
      processQueue();
    };

    img.src = url;
  }

  function onFrameReady(i) {
    loadedCount++;
    if (!isLoaded) {
      const percent = Math.min(100, Math.floor((loadedCount / 14) * 100));
      if (loaderBar) loaderBar.style.width = `${percent}%`;
      if (loaderPercent) loaderPercent.innerText = `${percent}%`;
      if (loadedCount >= 8 || (bitmaps[0] && bitmaps[4])) {
        finishLoading();
      }
    }
    if (Math.abs(i - currentFrameIndex) <= 2) {
      needsRedraw = true;
    }
  }

  function preloadFrames() {
    // 1. Critical hero frames first
    for (let i = 0; i <= 6; i++) {
      queueFrame(i, true);
    }

    // 2. Uniform keyframes across whole video (every 4th frame)
    // Ensures that even on fast flick scroll down, loaded keyframes exist immediately
    for (let i = 7; i < TOTAL_FRAMES; i += 4) {
      queueFrame(i, false);
    }

    // 3. Fallback loader dismiss
    setTimeout(finishLoading, 800);

    // 4. Fill in remaining frames steadily in background
    setTimeout(() => {
      for (let i = 0; i < TOTAL_FRAMES; i++) {
        if (!requestedIndices.has(i)) {
          queueFrame(i, false);
        }
      }
    }, 200);
  }

  // Prioritize streaming around user's active viewport position
  function streamNearFrames(centerIdx) {
    const WINDOW_RADIUS = 16;
    const start = Math.max(0, centerIdx - WINDOW_RADIUS);
    const end = Math.min(TOTAL_FRAMES - 1, centerIdx + WINDOW_RADIUS);
    for (let i = start; i <= end; i++) {
      if (!requestedIndices.has(i)) {
        queueFrame(i, true);
      }
    }
  }

  // Smooth Canvas Resizing without DPR memory bloat (Locked 60-120fps)
  function resizeCanvas() {
    updateScrollMetrics();
    // Cap at 1.0 DPR across all screens to eliminate GPU fill-rate lag and guarantee zero stutter
    const dpr = 1.0;
    
    canvas.width = Math.round(cachedWinW * dpr);
    canvas.height = Math.round(cachedWinH * dpr);
    
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low';
    
    lastDrawnSource = null;
    lastDrawnFrameIndex = -1;
    needsRedraw = true;
  }

  // Fast single-pass frame renderer
  function renderFrame(index) {
    const { frame: img } = getNearestLoadedFrame(index);
    if (!img) return;
    
    // Skip redraw if identical frame is already displayed
    if (img === lastDrawnSource && index === lastDrawnFrameIndex) return;

    const naturalW = img.width || img.naturalWidth || 1920;
    const naturalH = img.height || img.naturalHeight || 1080;

    const imgRatio = naturalW / naturalH;
    const canvasRatio = cachedWinW / cachedWinH;
    
    let drawWidth, drawHeight, offsetX, offsetY;
    
    if (canvasRatio > imgRatio) {
      drawWidth = Math.round(cachedWinW);
      drawHeight = Math.round(cachedWinW / imgRatio);
      offsetX = 0;
      offsetY = Math.round((cachedWinH - drawHeight) * 0.5);
    } else {
      drawWidth = Math.round(cachedWinH * imgRatio);
      drawHeight = Math.round(cachedWinH);
      // On mobile (portrait), center the subject naturally
      const alignFactor = window.innerWidth <= 768 ? 0.52 : 0.5;
      offsetX = Math.round((cachedWinW - drawWidth) * alignFactor);
      offsetY = 0;
    }
    
    ctx.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);
    
    lastDrawnSource = img;
    lastDrawnFrameIndex = index;
    needsRedraw = false;
  }

  // Lenis Virtual Momentum Smooth Scrolling
  let lenis = null;
  const hasLenis = typeof window.Lenis === 'function';

  if (hasLenis) {
    lenis = new window.Lenis({
      duration: 0.5,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      orientation: 'vertical',
      gestureOrientation: 'vertical',
      smoothWheel: true,
      wheelMultiplier: 1.15,
      touchMultiplier: 1.15,
      syncTouch: true,
      infinite: false,
    });
    window.__lenis = lenis;

    lenis.on('scroll', (e) => {
      targetScrollProgress = Math.min(1, Math.max(0, e.progress));
      const estimatedFrame = Math.round(targetScrollProgress * (TOTAL_FRAMES - 1));
      streamNearFrames(estimatedFrame);

      if (scrollHint) {
        if (e.animatedScroll > 50) {
          scrollHint.style.opacity = '0';
        } else {
          scrollHint.style.opacity = '0.8';
        }
      }
    });
  }

  // Fallback native scroll handler if Lenis is not active
  function updateScrollTargetNative() {
    if (hasLenis) return;
    const scrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
    targetScrollProgress = Math.min(1, Math.max(0, scrollY / cachedMaxScroll));
    
    const estimatedFrame = Math.round(targetScrollProgress * (TOTAL_FRAMES - 1));
    streamNearFrames(estimatedFrame);
    
    if (scrollHint) {
      if (scrollY > 50) {
        scrollHint.style.opacity = '0';
      } else {
        scrollHint.style.opacity = '0.8';
      }
    }
  }

  // Silky 60-120 FPS Unified Single-RAF Animation Loop
  function startAnimationLoop() {
    function loop(time) {
      // 1. Advance Lenis physics if active
      if (lenis) {
        lenis.raf(time);
        currentScrollProgress = targetScrollProgress;
      } else {
        // Fallback smooth interpolation for non-Lenis browsers
        const diff = targetScrollProgress - currentScrollProgress;
        if (Math.abs(diff) > 0.0001) {
          currentScrollProgress += diff * 0.28;
        } else {
          currentScrollProgress = targetScrollProgress;
        }
      }
      
      // 2. Compute exact target frame from current progress
      const frameIdx = Math.min(
        TOTAL_FRAMES - 1,
        Math.max(0, Math.round(currentScrollProgress * (TOTAL_FRAMES - 1)))
      );
      
      // 3. Only trigger canvas redraw when the frame actually changes or on explicit redraw request
      if (frameIdx !== currentFrameIndex || needsRedraw) {
        currentFrameIndex = frameIdx;
        renderFrame(currentFrameIndex);
        needsRedraw = false;
      }
      
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }
  
  // Mobile & Desktop Event Listeners with Debounce
  let resizeTimer = null;
  function onWindowResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeCanvas();
      if (lenis) lenis.resize();
      if (!hasLenis) updateScrollTargetNative();
    }, 40);
  }

  window.addEventListener('scroll', updateScrollTargetNative, { passive: true });
  window.addEventListener('resize', onWindowResize, { passive: true });
  window.addEventListener('orientationchange', onWindowResize, { passive: true });
  window.addEventListener('touchstart', updateScrollTargetNative, { passive: true });
  window.addEventListener('touchmove', updateScrollTargetNative, { passive: true });
  
  // Smooth scroll for internal anchor clicks
  document.addEventListener('DOMContentLoaded', () => {
    updateScrollMetrics();
    resizeCanvas();
    if (!hasLenis) updateScrollTargetNative();

    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
      anchor.addEventListener('click', function(e) {
        const hash = this.getAttribute('href');
        if (hash && hash !== '#') {
          const targetEl = document.querySelector(hash);
          if (targetEl) {
            e.preventDefault();
            if (lenis) {
              lenis.scrollTo(targetEl, { duration: 1.2 });
            } else {
              targetEl.scrollIntoView({ behavior: 'smooth' });
            }
          }
        }
      });
    });

    // Active navigation state for Mobile Bottom Dock
    const dockItems = document.querySelectorAll('.mobile-bottom-dock .dock-item');
    const trackedSections = [
      { id: 'home', el: document.getElementById('home') },
      { id: 'about', el: document.getElementById('about') },
      { id: 'skills', el: document.getElementById('skills') },
      { id: 'projects', el: document.getElementById('projects') },
      { id: 'contact', el: document.getElementById('contact') }
    ].filter(s => s.el !== null);

    function updateActiveDock() {
      if (!dockItems.length || !trackedSections.length) return;
      const scrollY = window.scrollY || window.pageYOffset;
      const offset = window.innerHeight * 0.35;
      let currentSectionId = trackedSections[0].id;

      for (let i = 0; i < trackedSections.length; i++) {
        const top = trackedSections[i].el.offsetTop - offset;
        if (scrollY >= top) {
          currentSectionId = trackedSections[i].id;
        }
      }

      dockItems.forEach(item => {
        const href = item.getAttribute('href');
        if (href === '#' + currentSectionId) {
          item.classList.add('active');
        } else {
          item.classList.remove('active');
        }
      });
    }

    window.addEventListener('scroll', updateActiveDock, { passive: true });
    updateActiveDock();
  });

  // Initialize
  updateScrollMetrics();
  resizeCanvas();
  preloadFrames();
  startAnimationLoop();
  if (!hasLenis) updateScrollTargetNative();

  // Interactive Logo Badge Controller
  const badge = document.getElementById('round-code-badge');
  if (badge) {
    const MORPH_TOKENS = ['</>', '{...}', 'npm', 'git', '🚀', '⚡', 'Ahmed', '</>'];
    let morphInterval = null;
    let morphIdx = 0;

    badge.addEventListener('mouseenter', () => {
      badge.classList.add('morphing');
      clearInterval(morphInterval);
      morphIdx = 0;
      morphInterval = setInterval(() => {
        morphIdx++;
        if (morphIdx < MORPH_TOKENS.length) {
          badge.innerText = MORPH_TOKENS[morphIdx];
        } else {
          clearInterval(morphInterval);
          badge.innerText = '</>';
        }
      }, 120);
    });

    badge.addEventListener('mousemove', (e) => {
      const rect = badge.getBoundingClientRect();
      const x = e.clientX - (rect.left + rect.width / 2);
      const y = e.clientY - (rect.top + rect.height / 2);
      badge.style.transform = `translate(${x * 0.28}px, ${y * 0.28}px) scale(1.15) rotate(${x * 0.3}deg)`;
    });

    badge.addEventListener('mouseleave', () => {
      clearInterval(morphInterval);
      badge.classList.remove('morphing');
      badge.innerText = '</>';
      badge.style.transform = '';
    });

    // Particle Burst on Click
    badge.addEventListener('click', (e) => {
      const parent = badge.parentElement;
      const count = 10;
      for (let i = 0; i < count; i++) {
        const spark = document.createElement('div');
        spark.className = 'spark-particle';
        const angle = (i / count) * Math.PI * 2 + (Math.random() * 0.4);
        const distance = 40 + Math.random() * 35;
        const tx = Math.cos(angle) * distance;
        const ty = Math.sin(angle) * distance;
        spark.style.setProperty('--tx', `${tx}px`);
        spark.style.setProperty('--ty', `${ty}px`);
        spark.style.left = '22px';
        spark.style.top = '22px';
        parent.appendChild(spark);
        setTimeout(() => spark.remove(), 750);
      }
    });
  }

  // Contact Form AJAX Handler with Backend Persistence
  const contactForm = document.getElementById('contact-form');
  const successMsg = document.getElementById('form-success-msg');
  const submitBtn = document.getElementById('form-submit-btn');

  // Real-time Input Restraints: Block numbers in name fields and words/letters in phone field
  const firstNameInput = document.getElementById('contact-first-name');
  const lastNameInput = document.getElementById('contact-last-name');
  const phoneInput = document.getElementById('contact-phone');

  // Name fields: Strictly block numbers (0-9)
  [firstNameInput, lastNameInput].forEach((input) => {
    if (!input) return;

    input.addEventListener('beforeinput', (e) => {
      if (e.data && /\d/.test(e.data)) {
        e.preventDefault();
      }
    });

    input.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Disallow 0-9 keys (main keyboard 48-57, numpad 96-105)
      if ((e.keyCode >= 48 && e.keyCode <= 57) || (e.keyCode >= 96 && e.keyCode <= 105)) {
        e.preventDefault();
      }
    });

    input.addEventListener('input', () => {
      if (/\d/.test(input.value)) {
        input.value = input.value.replace(/\d/g, '');
      }
    });

    input.addEventListener('paste', (e) => {
      const pasteText = (e.clipboardData || window.clipboardData)?.getData('text') || '';
      if (/\d/.test(pasteText)) {
        e.preventDefault();
        const sanitized = pasteText.replace(/\d/g, '');
        const start = input.selectionStart || 0;
        const end = input.selectionEnd || 0;
        const current = input.value;
        input.value = current.slice(0, start) + sanitized + current.slice(end);
        input.setSelectionRange(start + sanitized.length, start + sanitized.length);
      }
    });
  });

  // Phone field: Strictly block letters and words (a-zA-Z)
  if (phoneInput) {
    phoneInput.addEventListener('beforeinput', (e) => {
      if (e.data && /[a-zA-Z]/.test(e.data)) {
        e.preventDefault();
      }
    });

    phoneInput.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Disallow letter keys (A-Z, a-z: keyCodes 65-90)
      if (e.keyCode >= 65 && e.keyCode <= 90) {
        e.preventDefault();
      }
    });

    phoneInput.addEventListener('input', () => {
      if (/[a-zA-Z]/.test(phoneInput.value)) {
        phoneInput.value = phoneInput.value.replace(/[a-zA-Z]/g, '');
      }
    });

    phoneInput.addEventListener('paste', (e) => {
      const pasteText = (e.clipboardData || window.clipboardData)?.getData('text') || '';
      if (/[a-zA-Z]/.test(pasteText)) {
        e.preventDefault();
        const sanitized = pasteText.replace(/[a-zA-Z]/g, '');
        const start = phoneInput.selectionStart || 0;
        const end = phoneInput.selectionEnd || 0;
        const current = phoneInput.value;
        phoneInput.value = current.slice(0, start) + sanitized + current.slice(end);
        phoneInput.setSelectionRange(start + sanitized.length, start + sanitized.length);
      }
    });
  }

  if (contactForm) {
    contactForm.addEventListener('submit', (e) => {
      e.preventDefault();
      
      const elapsedMs = Date.now() - pageLoadTime;
      const gotchaVal = document.getElementById('contact-gotcha')?.value.trim() || '';

      // Anti-Spam Defense: Silent drop if honeypot filled or submitted < 2.5s after load
      if (gotchaVal || elapsedMs < 2500) {
        console.warn('Bot submission blocked');
        if (successMsg) {
          successMsg.style.display = 'block';
          successMsg.innerHTML = `
            <div style="background: rgba(107, 53, 67, 0.25); border: 1.5px solid #E890A0; padding: 1.2rem; border-radius: 10px; margin-top: 1.2rem; text-align: center;">
              <p style="color: #ffffff; font-weight: 700; font-size: 1rem; margin-bottom: 0.4rem;">✓ Thank you!</p>
              <p style="color: rgba(255, 255, 255, 0.75); font-size: 0.85rem;">Your message has been received.</p>
            </div>
          `;
        }
        contactForm.reset();
        return;
      }

      const turnstileToken = document.querySelector('[name="cf-turnstile-response"]')?.value || '';

      const payload = {
        firstName: document.getElementById('contact-first-name')?.value.trim() || '',
        lastName: document.getElementById('contact-last-name')?.value.trim() || '',
        email: document.getElementById('contact-email')?.value.trim() || '',
        phone: document.getElementById('contact-phone')?.value.trim() || '',
        description: document.getElementById('contact-description')?.value.trim() || '',
        _gotcha: gotchaVal,
        _timestamp: pageLoadTime,
        turnstileToken: turnstileToken
      };

      // Client-Side Validation Guards: Ensure no numbers in names and no letters in phone
      if (/\d/.test(payload.firstName) || /\d/.test(payload.lastName)) {
        alert('First name and last name must not contain numbers.');
        return;
      }
      if (payload.phone && /[a-zA-Z]/.test(payload.phone)) {
        alert('Phone number must not contain letters or words.');
        return;
      }

      const clientName = `${payload.firstName} ${payload.lastName}`.trim() || 'Client';
      const clientEmail = payload.email || 'Not provided';
      const clientPhone = payload.phone || 'Not provided';
      const timeStamp = new Date().toLocaleString();

      // Clear, unmistakable subject line showing the client's name & email at a glance
      const subject = encodeURIComponent(`⚡ Lead: ${clientName} (${clientEmail}) - Portfolio Inquiry`);

      // Executive structured layout with client details on top and project description below
      const bodyText = encodeURIComponent(
        `==================================================\n` +
        `⚡ NEW CLIENT INQUIRY - AHMED PORTFOLIO\n` +
        `==================================================\n\n` +
        `👤 CLIENT INFORMATION:\n` +
        `--------------------------------------------------\n` +
        `• Full Name:     ${clientName}\n` +
        `• Email Address: ${clientEmail}\n` +
        `• Phone Number:  ${clientPhone}\n` +
        `• Submitted At:  ${timeStamp}\n\n` +
        `📋 PROJECT DESCRIPTION & REQUIREMENTS:\n` +
        `--------------------------------------------------\n` +
        `${payload.description}\n\n` +
        `==================================================\n` +
        `💡 NOTE FOR AHMED:\n` +
        `Hit "Reply" in your email app to write directly back to ${clientName} at ${clientEmail}.\n` +
        `==================================================`
      );

      const mailtoUrl = `mailto:ahmedmusthaffa02@gmail.com?subject=${subject}&body=${bodyText}`;
      const gmailWebUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=ahmedmusthaffa02@gmail.com&su=${subject}&body=${bodyText}`;

      // Save submission to database in background
      fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).catch(() => {});

      // Launch default mail client pre-filled
      try {
        window.location.href = mailtoUrl;
      } catch (err) {}

      if (successMsg) {
        successMsg.style.display = 'block';
        successMsg.innerHTML = `
          <div style="background: rgba(107, 53, 67, 0.25); border: 1.5px solid #E890A0; padding: 1.2rem; border-radius: 10px; margin-top: 1.2rem; text-align: center;">
            <p style="color: #ffffff; font-weight: 700; font-size: 1rem; margin-bottom: 0.4rem;">✓ Your Message is Ready to Send!</p>
            <p style="color: rgba(255, 255, 255, 0.75); font-size: 0.85rem; margin-bottom: 1rem;">If your mail app didn't open automatically, choose an option below:</p>
            <div style="display: flex; gap: 0.65rem; justify-content: center; flex-wrap: wrap;">
              <a href="${mailtoUrl}" style="background: #E890A0; color: #1C0C11; padding: 0.65rem 1.2rem; border-radius: 50px; font-weight: 800; font-size: 0.85rem; text-decoration: none; display: inline-flex; align-items: center; gap: 0.4rem;">
                <span>✉️ Open in Mail App</span>
              </a>
              <a href="${gmailWebUrl}" target="_blank" rel="noopener noreferrer" style="background: rgba(255,255,255,0.1); color: #fff; border: 1px solid rgba(255,255,255,0.25); padding: 0.65rem 1.2rem; border-radius: 50px; font-weight: 700; font-size: 0.85rem; text-decoration: none; display: inline-flex; align-items: center; gap: 0.4rem;">
                <span>🌐 Open in Gmail Web</span>
              </a>
            </div>
          </div>
        `;
      }

      contactForm.reset();
    });
  }

  /* ==========================================================================
     PLAYFUL & JOYFUL INTERACTION SUITE (Ahmed's Portfolio Experience)
     ========================================================================== */

  // 1. Web Audio Procedural Synthesizer (Instant, Zero Network Latency, Zero MP3s)
  let audioCtx = null;
  let isSoundEnabled = true;

  function initAudio() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioContextClass();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
  }

  function playTone(freq, duration = 0.08, type = 'sine', gainVal = 0.04) {
    if (!isSoundEnabled) return;
    try {
      initAudio();
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(gainVal, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch (e) {}
  }

  function playHoverChirp() {
    playTone(520, 0.05, 'sine', 0.02);
  }

  function playClickChime() {
    if (!isSoundEnabled) return;
    try {
      initAudio();
      if (!audioCtx) return;
      const notes = [523.25, 659.25, 783.99, 1046.50]; // C5 - E5 - G5 - C6
      notes.forEach((freq, idx) => {
        setTimeout(() => {
          playTone(freq, 0.12, 'triangle', 0.035);
        }, idx * 35);
      });
    } catch (e) {}
  }

  function playFilterPop() {
    playTone(740, 0.07, 'sine', 0.03);
  }

  function playAhmedSynthTheme() {
    if (!isSoundEnabled) return;
    try {
      initAudio();
      if (!audioCtx) return;
      // Joyful retro-futuristic arpeggio
      const melody = [
        { f: 440, d: 0.12, t: 'triangle' },
        { f: 554.37, d: 0.12, t: 'triangle' },
        { f: 659.25, d: 0.14, t: 'sine' },
        { f: 880, d: 0.22, t: 'sine' },
        { f: 1108.73, d: 0.35, t: 'sine' }
      ];
      melody.forEach((note, i) => {
        setTimeout(() => {
          playTone(note.f, note.d, note.t, 0.045);
        }, i * 90);
      });
    } catch (e) {}
  }

  // Sound FX Toggle Button
  const soundToggleBtn = document.getElementById('sound-toggle-btn');
  const soundIndicator = document.getElementById('sound-indicator');
  const soundLabel = document.getElementById('sound-label');

  if (soundToggleBtn) {
    soundToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      isSoundEnabled = !isSoundEnabled;
      if (soundIndicator) {
        soundIndicator.classList.toggle('muted', !isSoundEnabled);
      }
      if (soundLabel) {
        soundLabel.textContent = isSoundEnabled ? 'Sound FX: ON' : 'Sound FX: OFF';
      }
      if (isSoundEnabled) {
        playTone(660, 0.1, 'sine', 0.04);
      }
    });
  }

  // 2. Click Particle Sparks / Fireworks
  const sparkColors = ['#E890A0', '#DEA295', '#7EA082', '#FFFFFF', '#6B3543'];

  function spawnSparkBurst(x, y, count = 12) {
    for (let i = 0; i < count; i++) {
      const spark = document.createElement('div');
      spark.className = 'click-spark-particle';
      const size = Math.random() * 6 + 4;
      spark.style.width = `${size}px`;
      spark.style.height = `${size}px`;
      spark.style.backgroundColor = sparkColors[Math.floor(Math.random() * sparkColors.length)];
      spark.style.left = `${x}px`;
      spark.style.top = `${y}px`;

      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const distance = Math.random() * 65 + 30;
      const dx = Math.cos(angle) * distance;
      const dy = Math.sin(angle) * distance;

      spark.style.setProperty('--dx', `${dx}px`);
      spark.style.setProperty('--dy', `${dy}px`);

      document.body.appendChild(spark);
      setTimeout(() => spark.remove(), 750);
    }
  }

  // Trigger spark bursts on key interactive elements
  document.addEventListener('click', (e) => {
    const target = e.target.closest('button, .what-card, .btn-touch, .round-code-badge, .filter-pill, .social-icon-btn, .service-item');
    if (target) {
      spawnSparkBurst(e.clientX, e.clientY, 10);
      playClickChime();
    }
  });

  // 3. 3D Card Tilt with Specular Glare Tracking Mouse
  const whatCards = document.querySelectorAll('.what-card');
  whatCards.forEach((card) => {
    let bounds;

    function onMouseEnter(e) {
      bounds = card.getBoundingClientRect();
      playHoverChirp();
    }

    function onMouseMove(e) {
      if (!bounds) bounds = card.getBoundingClientRect();
      const mouseX = e.clientX - bounds.left;
      const mouseY = e.clientY - bounds.top;
      const xPct = mouseX / bounds.width;
      const yPct = mouseY / bounds.height;

      // Calculate tilt (-8deg to +8deg)
      const rotateX = (0.5 - yPct) * 12;
      const rotateY = (xPct - 0.5) * 12;

      card.style.transform = `perspective(1000px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) translateZ(10px) scale3d(1.02, 1.02, 1.02)`;
      card.style.setProperty('--mouse-x', `${(xPct * 100).toFixed(1)}%`);
      card.style.setProperty('--mouse-y', `${(yPct * 100).toFixed(1)}%`);
    }

    function onMouseLeave() {
      card.style.transform = 'perspective(1000px) rotateX(0deg) rotateY(0deg) translateZ(0px) scale3d(1, 1, 1)';
    }

    card.addEventListener('mouseenter', onMouseEnter);
    card.addEventListener('mousemove', onMouseMove);
    card.addEventListener('mouseleave', onMouseLeave);
  });

  // 4. Interactive Project Filter Pills
  const filterPills = document.querySelectorAll('.filter-pill');
  if (filterPills.length > 0) {
    filterPills.forEach((pill) => {
      pill.addEventListener('click', () => {
        filterPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        playFilterPop();

        const selectedFilter = pill.getAttribute('data-filter');
        whatCards.forEach((card) => {
          const category = card.getAttribute('data-category');
          if (selectedFilter === 'all' || category === selectedFilter) {
            card.style.display = 'flex';
            setTimeout(() => {
              card.style.opacity = '1';
              card.style.transform = 'scale(1)';
            }, 20);
          } else {
            card.style.opacity = '0';
            card.style.transform = 'scale(0.95)';
            setTimeout(() => {
              card.style.display = 'none';
            }, 250);
          }
        });
      });
    });
  }

  // 5. Interactive Dev HUD / Command Palette Modal
  const hudModal = document.getElementById('dev-hud-modal');
  const hudCloseBtn = document.getElementById('hud-close-btn');
  const roundCodeBadge = document.getElementById('round-code-badge');
  const footerLogoBadge = document.querySelector('.footer-logo-badge');
  const hudTriggerConfetti = document.getElementById('hud-trigger-confetti');
  const hudPlaySynth = document.getElementById('hud-play-synth');

  function openHudModal() {
    if (!hudModal) return;
    hudModal.classList.add('open');
    playClickChime();
  }

  function closeHudModal() {
    if (!hudModal) return;
    hudModal.classList.remove('open');
    playTone(330, 0.08, 'sine', 0.02);
  }

  if (roundCodeBadge) {
    roundCodeBadge.style.cursor = 'pointer';
    roundCodeBadge.addEventListener('click', (e) => {
      e.preventDefault();
      openHudModal();
    });
  }

  if (footerLogoBadge) {
    footerLogoBadge.style.cursor = 'pointer';
    footerLogoBadge.addEventListener('click', () => {
      openHudModal();
    });
  }

  if (hudCloseBtn) {
    hudCloseBtn.addEventListener('click', closeHudModal);
  }

  if (hudModal) {
    hudModal.addEventListener('click', (e) => {
      if (e.target === hudModal) {
        closeHudModal();
      }
    });

    const navLinks = hudModal.querySelectorAll('[data-action="nav"]');
    navLinks.forEach(link => {
      link.addEventListener('click', () => {
        closeHudModal();
      });
    });
  }

  // Keyboard shortcut Ctrl+K / Cmd+K or ESC
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (hudModal && hudModal.classList.contains('open')) {
        closeHudModal();
      } else {
        openHudModal();
      }
    } else if (e.key === 'Escape' && hudModal && hudModal.classList.contains('open')) {
      closeHudModal();
    }
  });

  if (hudTriggerConfetti) {
    hudTriggerConfetti.addEventListener('click', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      for (let i = 0; i < 5; i++) {
        setTimeout(() => {
          const rx = w * 0.2 + Math.random() * (w * 0.6);
          const ry = h * 0.2 + Math.random() * (h * 0.6);
          spawnSparkBurst(rx, ry, 24);
          playClickChime();
        }, i * 140);
      }
    });
  }

  if (hudPlaySynth) {
    hudPlaySynth.addEventListener('click', () => {
      playAhmedSynthTheme();
      const rect = hudPlaySynth.getBoundingClientRect();
      spawnSparkBurst(rect.left + rect.width / 2, rect.top + rect.height / 2, 16);
    });
  }
})();
