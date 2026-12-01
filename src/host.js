export const templateDepth = 16;

// WXML names are static. Only these mapped props cross the setData boundary.
export const hosts = {
  view: { events: ['tap', 'longpress', 'touchstart', 'touchend', 'touchcancel'] },
  text: { events: ['tap', 'longpress'], attributes: ['selectable'] },
  image: { attributes: ['src', 'mode', 'lazy-load'], events: ['load', 'error'] },
  input: {
    attributes: ['value', 'type', 'password', 'placeholder', 'placeholder-style', 'disabled', 'maxlength', 'focus', 'confirm-type', 'adjust-position', 'cursor-spacing'],
    events: ['input', 'focus', 'blur', 'confirm', 'keyboardheightchange'],
  },
  textarea: {
    attributes: ['value', 'placeholder', 'placeholder-style', 'disabled', 'maxlength', 'focus', 'confirm-type', 'adjust-position', 'cursor-spacing', 'show-confirm-bar'],
    events: ['input', 'focus', 'blur', 'confirm', 'keyboardheightchange'],
  },
  switch: { attributes: ['checked', 'disabled', 'color'], events: ['change'] },
  button: { attributes: ['disabled', 'hover-class'], events: ['tap'] },
  progress: { attributes: ['percent', 'stroke-width', 'activeColor', 'backgroundColor', 'show-info'] },
  'scroll-view': {
    attributes: ['enable-flex', 'scroll-x', 'scroll-y', 'scroll-top', 'scroll-left', 'scroll-with-animation', 'lower-threshold', 'refresher-enabled', 'refresher-triggered', 'refresher-background', 'refresher-default-style', 'enhanced', 'show-scrollbar', 'bounces', 'paging-enabled'],
    events: ['scroll', 'scrolltolower', 'refresherrefresh'],
  },
};
