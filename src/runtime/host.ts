export const templateDepth = 16;

// WXML names are static; templates bind only the listed attributes and events.
export const hosts: Record<string, { attributes?: string[]; events?: string[] }> = {
  view: { events: ['tap', 'touchstart', 'touchend', 'touchcancel'] },
  text: { events: ['tap', 'touchstart', 'touchend', 'touchcancel'], attributes: ['selectable'] },
  image: { attributes: ['src', 'mode', 'lazy-load'], events: ['load', 'error'] },
  input: {
    attributes: ['value', 'type', 'password', 'placeholder', 'placeholder-style', 'disabled', 'maxlength', 'focus', 'confirm-type', 'confirm-hold', 'adjust-position', 'cursor-spacing'],
    events: ['input', 'focus', 'blur', 'confirm', 'keyboardheightchange'],
  },
  textarea: {
    attributes: ['value', 'placeholder', 'placeholder-style', 'disabled', 'maxlength', 'focus', 'confirm-type', 'confirm-hold', 'adjust-position', 'cursor-spacing', 'show-confirm-bar', 'disable-default-padding'],
    events: ['input', 'focus', 'blur', 'confirm', 'keyboardheightchange'],
  },
  switch: { attributes: ['checked', 'disabled', 'color'], events: ['change'] },
  picker: { attributes: ['mode', 'value', 'start', 'end', 'disabled'], events: ['change', 'cancel'] },
  button: {
    attributes: ['disabled', 'hover-class', 'open-type', 'lang', 'session-from', 'send-message-title', 'send-message-path', 'send-message-img', 'show-message-card', 'app-parameter'],
    events: ['tap', 'getphonenumber', 'getuserinfo', 'chooseavatar', 'contact', 'launchapp', 'opensetting', 'error'],
  },
  camera: { attributes: ['mode', 'device-position', 'flash'], events: ['initdone', 'error', 'stop', 'rendererror'] },
  map: {
    attributes: ['id', 'longitude', 'latitude', 'scale', 'min-scale', 'max-scale', 'markers', 'covers', 'polyline', 'circles', 'controls', 'include-points', 'show-location', 'polygons', 'subkey', 'layer-style', 'rotate', 'skew', 'enable-3D', 'show-compass', 'show-scale', 'enable-overlooking', 'enable-auto-max-overlooking', 'enable-zoom', 'enable-scroll', 'enable-rotate', 'enable-satellite', 'enable-traffic', 'enable-poi', 'enable-building', 'setting'],
    events: ['tap', 'markertap', 'labeltap', 'controltap', 'callouttap', 'updated', 'regionchange', 'poitap', 'polylinetap', 'abilitysuccess', 'abilityfail', 'authsuccess', 'interpolatepoint', 'error', 'rendererror'],
  },
  video: {
    attributes: ['id', 'src', 'duration', 'controls', 'danmu-list', 'danmu-btn', 'enable-danmu', 'autoplay', 'loop', 'muted', 'initial-time', 'page-gesture', 'direction', 'show-progress', 'show-fullscreen-btn', 'show-play-btn', 'show-center-play-btn', 'enable-progress-gesture', 'object-fit', 'poster', 'show-mute-btn', 'title', 'play-btn-position', 'enable-play-gesture', 'auto-pause-if-navigate', 'auto-pause-if-open-native', 'vslide-gesture', 'vslide-gesture-in-fullscreen', 'show-bottom-progress', 'ad-unit-id', 'poster-for-crawler', 'show-casting-button', 'picture-in-picture-mode', 'picture-in-picture-show-progress', 'picture-in-picture-init-position', 'enable-system-pip', 'enable-auto-rotation', 'show-screen-lock-button', 'show-snapshot-button', 'show-background-playback-button', 'background-poster', 'referrer-policy', 'is-drm', 'is-live', 'provision-url', 'certificate-url', 'license-url', 'preferred-peak-bit-rate'],
    events: ['loadedmetadata', 'play', 'pause', 'ended', 'timeupdate', 'waiting', 'error', 'fullscreenchange', 'progress', 'controlstoggle', 'enterpictureinpicture', 'leavepictureinpicture', 'seekcomplete', 'castinguserselect', 'castingstatechange', 'castinginterrupt', 'rendererror'],
  },
  'web-view': { attributes: ['src'], events: ['message', 'load', 'error'] },
  progress: { attributes: ['percent', 'stroke-width', 'activeColor', 'backgroundColor', 'show-info'] },
  'scroll-view': {
    attributes: ['enable-flex', 'scroll-x', 'scroll-y', 'scroll-top', 'scroll-left', 'scroll-with-animation', 'lower-threshold', 'refresher-enabled', 'refresher-triggered', 'refresher-background', 'refresher-default-style', 'enhanced', 'show-scrollbar', 'bounces', 'paging-enabled'],
    events: ['scroll', 'scrolltolower', 'refresherrefresh'],
  },
};
