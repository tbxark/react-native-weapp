export const templateDepth = 16;

// WXML names are static. Only these mapped props cross the setData boundary.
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
  video: {
    attributes: ['id', 'src', 'controls', 'autoplay', 'loop', 'muted', 'initial-time', 'object-fit', 'poster', 'show-fullscreen-btn', 'enable-system-pip', 'show-background-playback-button', 'show-casting-button'],
    events: ['loadedmetadata', 'play', 'pause', 'ended', 'timeupdate', 'waiting', 'error', 'fullscreenchange', 'seekcomplete'],
  },
  progress: { attributes: ['percent', 'stroke-width', 'activeColor', 'backgroundColor', 'show-info'] },
  'scroll-view': {
    attributes: ['enable-flex', 'scroll-x', 'scroll-y', 'scroll-top', 'scroll-left', 'scroll-with-animation', 'lower-threshold', 'refresher-enabled', 'refresher-triggered', 'refresher-background', 'refresher-default-style', 'enhanced', 'show-scrollbar', 'bounces', 'paging-enabled'],
    events: ['scroll', 'scrolltolower', 'refresherrefresh'],
  },
};
