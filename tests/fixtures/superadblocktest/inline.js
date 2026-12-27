
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      "name": "Super Adblock Test",
      "url": "https://superadblocktest.com/",
      "description": "Run a free adblock test to see whether your browser, VPN, private DNS, router, or built-in protection blocks ads, trackers, analytics, and social domains.",
      "inLanguage": "en",
      "publisher": {
        "@type": "Organization",
        "name": "Super Adblock Test",
        "url": "https://superadblocktest.com/",
        "logo": {
          "@type": "ImageObject",
          "url": "https://superadblocktest.com/assets/brandicon.png"
        }
      }
    }
  

    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      "name": "Super Adblock Test",
      "url": "https://superadblocktest.com/",
      "applicationCategory": "SecurityApplication",
      "operatingSystem": "Any",
      "dateModified": "2026-08-12",
      "inLanguage": "en",
      "description": "Run a free adblock test to see whether your browser, VPN, private DNS, router, or built-in protection blocks ads, trackers, analytics, and social domains.",
      "offers": {
        "@type": "Offer",
        "price": "0",
        "priceCurrency": "USD"
      }
    }
  

    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      "mainEntity": [
        {"@type":"Question","name":"How do I test if my ad blocker is working?","acceptedAnswer":{"@type":"Answer","text":"Select Start test and wait for every probe to finish. Blocked results show that the tested request was stopped by your browser extension, built-in protection, VPN, or DNS filter. Reachable results identify requests your current setup allowed."}},
        {"@type":"Question","name":"Why is my ad blocker not blocking everything?","acceptedAnswer":{"@type":"Answer","text":"Your blocker may be disabled, allow acceptable ads, use limited filter lists, or protect only one browser. First-party ads, native placements, and sponsored content can also be delivered differently from known third-party ad domains."}},
        {"@type":"Question","name":"Can this test check DNS ad blocking?","acceptedAnswer":{"@type":"Answer","text":"Yes. The test can show whether known ad and tracker hosts are unreachable through private DNS, a router-level filter, or a VPN. It cannot identify which protection layer performed the block."}},
        {"@type":"Question","name":"Does a 100% adblock test score mean every ad is blocked?","acceptedAnswer":{"@type":"Answer","text":"No. The headline Protection Score is a weighted module summary; use the Raw Block Rate for the direct blocked-versus-total result. First-party ads, native ads, sponsored posts, video ads, and new or site-specific delivery methods may still appear."}},
        {"@type":"Question","name":"Why do different ad blockers get different scores?","acceptedAnswer":{"@type":"Answer","text":"Tools use different filter lists, update schedules, default settings, and blocking methods. Your browser, enabled privacy lists, custom rules, VPN, and DNS provider can all change the combined result."}},
        {"@type":"Question","name":"Can this test check browser, VPN, and DNS-level ad blocking?","acceptedAnswer":{"@type":"Answer","text":"Yes. Enable your chosen protection and run the test. The score reflects the combined filtering of this browser, VPN, private DNS, and network, so it cannot always attribute a block to one specific layer."}},
        {"@type":"Question","name":"Why are trackers and analytics tested separately from ads?","acceptedAnswer":{"@type":"Answer","text":"Some blockers stop visible advertising but allow measurement or social tracking requests. Separate categories reveal which kinds of requests your setup blocks instead of hiding them inside one total."}},
        {"@type":"Question","name":"Should I test in a private window too?","acceptedAnswer":{"@type":"Answer","text":"Yes, if you use private browsing regularly. Extensions may need separate permission to run there, while browser protections and cookie behavior can also differ from a normal window."}}
      ]
    }
  

    const demoPoster = document.querySelector('.demo-poster');
    if (demoPoster) {
      demoPoster.addEventListener('click', () => {
        const player = document.createElement('div');
        player.className = 'demo-video-wrap is-loading';

        const video = document.createElement('video');
        video.className = 'demo-video';
        video.setAttribute('aria-label', 'Super AdBlock Test demonstration');
        video.controls = true;
        video.playsInline = true;
        video.preload = 'auto';
        const posterImage = demoPoster.querySelector('img');
        video.poster = posterImage?.currentSrc || demoPoster.dataset.videoPoster;

        const webmSource = document.createElement('source');
        webmSource.src = demoPoster.dataset.videoWebm;
        webmSource.type = 'video/webm; codecs="vp9, opus"';

        const mp4Source = document.createElement('source');
        mp4Source.src = demoPoster.dataset.videoMp4;
        mp4Source.type = 'video/mp4; codecs="avc1.640028, mp4a.40.2"';

        const status = document.createElement('span');
        status.className = 'demo-video-status';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        status.textContent = 'Loading demo…';

        const fallback = document.createElement('p');
        fallback.className = 'demo-video-fallback';
        fallback.hidden = true;
        fallback.append('The demo could not play. ');

        const downloadLink = document.createElement('a');
        downloadLink.href = demoPoster.dataset.videoMp4;
        downloadLink.textContent = 'Download the MP4 video';
        fallback.append(downloadLink, '.');

        video.append(webmSource, mp4Source);
        player.append(video, status, fallback);
        demoPoster.replaceWith(player);

        let hasStarted = false;
        const failedSources = new Set();

        const setPlaying = () => {
          hasStarted = true;
          player.classList.remove('is-loading');
          player.classList.remove('needs-play');
          status.textContent = '';
        };

        const setLoading = () => {
          if (video.paused || video.ended) return;
          player.classList.add('is-loading');
          status.textContent = 'Loading demo…';
        };

        const setPaused = () => {
          player.classList.remove('is-loading');
          if (hasStarted) status.textContent = '';
        };

        const setNeedsPlay = () => {
          player.classList.remove('is-loading');
          player.classList.add('needs-play');
          status.textContent = 'Select play to start the demo.';
        };

        const setError = () => {
          player.classList.remove('is-loading');
          player.classList.remove('needs-play');
          player.classList.add('has-error');
          status.textContent = 'Video unavailable';
          fallback.hidden = false;
        };

        const trackSourceError = (source) => {
          failedSources.add(source);
          if (failedSources.size === 2) setError();
        };

        webmSource.addEventListener('error', () => trackSourceError(webmSource));
        mp4Source.addEventListener('error', () => trackSourceError(mp4Source));
        video.addEventListener('playing', setPlaying);
        video.addEventListener('pause', setPaused);
        video.addEventListener('ended', setPaused);
        video.addEventListener('waiting', setLoading);
        video.addEventListener('stalled', setLoading);
        video.addEventListener('error', setError);

        // Start inside the original click event so Safari keeps the user gesture.
        try {
          video.focus({ preventScroll: true });
        } catch {
          video.focus();
        }
        const playAttempt = video.play();
        if (playAttempt) {
          playAttempt.catch(setNeedsPlay);
        }
      }, { once: true });
    }
  