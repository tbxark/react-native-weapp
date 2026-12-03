const samples = [];
const instrumented = new WeakSet();
const clock = () => typeof performance !== 'undefined' && typeof performance.now === 'function'
  ? performance.now()
  : Date.now();
let appStartedAt;
let pageLoadedAt;
let activeSample;

function begin(action) {
  activeSample = { action, startedAt: clock(), writes: [] };
  samples.push(activeSample);
}

function snapshot() {
  return JSON.parse(JSON.stringify(samples));
}

function report() {
  console.info('[expo-weapp-benchmark]', JSON.stringify(snapshot()));
}

function payloadBytes(payload) {
  let size = 0;
  for (const character of JSON.stringify(payload)) {
    const code = character.codePointAt(0);
    size += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
  }
  return size;
}

function observeSetData(instance, scope) {
  const setData = instance.setData;
  if (instrumented.has(instance) || typeof setData !== 'function') return;
  instrumented.add(instance);
  instance.setData = function (payload, done) {
    const sample = activeSample;
    if (!sample) return setData.call(this, payload, done);
    const submittedAt = clock();
    const bytes = payloadBytes(payload);
    const write = { scope, offsetMs: submittedAt - sample.startedAt, bytes, callbackMs: null };
    sample.writes.push(write);
    return setData.call(this, payload, function (...args) {
      write.callbackMs = clock() - sample.startedAt;
      try {
        return done?.apply(this, args);
      } finally {
        report();
      }
    });
  };
}

function wrapPage(Page) {
  if (typeof Page !== 'function') return Page;
  return (definition) => Page({
    ...definition,
    onLoad(...args) {
      pageLoadedAt = clock();
      begin('initial');
      observeSetData(this, 'page');
      return definition.onLoad?.apply(this, args);
    },
    onReady(...args) {
      const readyAt = clock();
      const initial = samples.find((sample) => sample.action === 'initial');
      if (initial) {
        initial.appEntryToReadyMs = readyAt - appStartedAt;
        initial.pageLoadToReadyMs = readyAt - pageLoadedAt;
      }
      try {
        return definition.onReady?.apply(this, args);
      } finally {
        report();
      }
    },
  });
}

function wrapComponent(Component) {
  if (typeof Component !== 'function') return Component;
  return (definition) => {
    const attached = definition.lifetimes?.attached ?? definition.attached;
    return Component({
      ...definition,
      lifetimes: {
        ...definition.lifetimes,
        attached(...args) {
          observeSetData(this, 'component');
          return attached?.apply(this, args);
        },
      },
    });
  };
}

function start() {
  appStartedAt = clock();
  globalThis.expoWeappBenchmark = { begin };
}

module.exports = { start, wrapPage, wrapComponent, snapshot };
