export function createYouTubePlayer(container, events) {
  let player, script, ready = false, currentId;

  function prepare() {
    if (script || player) return;
    if (window.YT?.Player) {
      initialize();
      return;
    }
    window.onYouTubeIframeAPIReady = initialize;
    script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => {
      script.remove();
      script = null;
      events.error();
    };
    document.head.append(script);
  }

  function initialize() {
    if (player) return;
    const url = new URL('https://www.youtube.com/embed/');
    url.search = new URLSearchParams({
      enablejsapi: '1', origin: location.origin, playsinline: '1', controls: '0', rel: '0'
    });
    const iframe = document.createElement('iframe');
    iframe.title = 'YouTube player';
    iframe.tabIndex = -1;
    iframe.width = '200';
    iframe.height = '200';
    iframe.allow = 'autoplay; encrypted-media';
    iframe.src = url.href;
    container.replaceChildren(iframe);
    player = new window.YT.Player(iframe, {
      events: {
        onReady() {
          ready = true;
          events.ready();
        },
        onStateChange({data, target}) {
          const loadedId = target.getVideoData?.()?.video_id;
          if (!currentId || (loadedId && loadedId !== currentId)) return;
          if (data === 1) events.playing();
          if ([0, 2, 3].includes(data)) events.suspended();
        },
        onError({target}) {
          const loadedId = target.getVideoData?.()?.video_id;
          if (currentId && (!loadedId || loadedId === currentId)) events.error();
        },
        onAutoplayBlocked() {
          if (currentId) events.blocked();
        }
      }
    });
  }

  return {
    prepare,
    get ready() { return ready; },
    get title() {
      const data = player?.getVideoData?.();
      return currentId && data?.video_id === currentId && typeof data.title === 'string' ? data.title.trim() : '';
    },
    play(videoId, startSeconds) {
      currentId = videoId;
      player.loadVideoById({videoId, startSeconds});
    },
    stop() {
      if (!currentId) return;
      currentId = null;
      player.stopVideo();
    },
    sync(start) {
      if (currentId && player.getPlayerState() === 1 &&
          Math.abs(player.getCurrentTime() - start) > 3) player.seekTo(start, true);
    }
  };
}
