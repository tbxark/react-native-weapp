import { useEffect, useRef, useState, createElement } from 'react';
import { Image, ScrollView, Text, View } from './primitives.js';

const numberSource = /-?\d*\.?\d+(?:e[-+]?\d+)?/i;
const numberPattern = () => new RegExp(numberSource, 'gi');

function cubicBezier(x1, y1, x2, y2) {
  const sample = (a, b, t) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  const derivative = (a, b, t) => (3 * (1 - 3 * b + 3 * a) * t + 2 * (3 * b - 6 * a)) * t + 3 * a;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let index = 0; index < 8; index++) {
      const error = sample(x1, x2, t) - x;
      const slope = derivative(x1, x2, t);
      if (Math.abs(error) < 1e-6 || Math.abs(slope) < 1e-6) break;
      t -= error / slope;
    }
    return sample(y1, y2, Math.max(0, Math.min(1, t)));
  };
}

function bounceOut(t) {
  if (t < 1 / 2.75) return 7.5625 * t * t;
  if (t < 2 / 2.75) return 7.5625 * (t -= 1.5 / 2.75) * t + 0.75;
  if (t < 2.5 / 2.75) return 7.5625 * (t -= 2.25 / 2.75) * t + 0.9375;
  return 7.5625 * (t -= 2.625 / 2.75) * t + 0.984375;
}

export const Easing = {
  linear: (t) => t,
  ease: cubicBezier(0.42, 0, 1, 1),
  quad: (t) => t * t,
  cubic: (t) => t * t * t,
  poly: (n) => (t) => t ** n,
  sin: (t) => 1 - Math.cos((t * Math.PI) / 2),
  circle: (t) => 1 - Math.sqrt(1 - t * t),
  exp: (t) => (t === 1 ? 1 : 1 - 2 ** (-10 * t)),
  elastic: (bounciness = 1) => (t) => t === 0 || t === 1 ? t : -(2 ** (10 * (t - 1)) * Math.cos((t - 1 - 0.075 / bounciness) * (2 * Math.PI) / 0.3)),
  back: (s = 1.70158) => (t) => t * t * ((s + 1) * t - s),
  bounce: bounceOut,
  bezier: cubicBezier,
  in: (easing) => easing,
  out: (easing) => (t) => 1 - easing(1 - t),
  inOut: (easing) => (t) => t < 0.5 ? easing(t * 2) / 2 : 1 - easing((1 - t) * 2) / 2,
  step0: (t) => t >= 1 ? 1 : 0,
  step1: (t) => t > 0 ? 1 : 0,
};

class AnimatedNode {
  constructor(inputs) {
    this.inputs = inputs;
    this.inputSubscriptions = [];
    this.listeners = new Map();
    this.listenerId = 0;
  }
  addListener(callback) {
    const id = String(++this.listenerId);
    this.listeners.set(id, callback);
    if (this.listeners.size === 1 && this.inputs) {
      const notify = () => this.notify();
      for (const input of new Set(this.inputs)) {
        this.inputSubscriptions.push([input, input.addListener(notify)]);
      }
    }
    return id;
  }
  removeListener(id) {
    this.listeners.delete(String(id));
    if (!this.listeners.size) this.detachInputs();
  }
  removeAllListeners() {
    this.listeners.clear();
    this.detachInputs();
  }
  detachInputs() {
    for (const [input, id] of this.inputSubscriptions) input.removeListener(id);
    this.inputSubscriptions.length = 0;
  }
  notify() {
    if (!this.listeners.size) return;
    const value = this.getValue();
    for (const callback of [...this.listeners.values()]) callback({ value });
  }
  interpolate(config) {
    return new AnimatedInterpolation(this, config);
  }
}

export class AnimatedValue extends AnimatedNode {
  constructor(initial) {
    super();
    this.value = initial;
    this.offset = 0;
    this.animation = null;
  }
  setValue(value) {
    this.value = value;
    this.notify();
  }
  getValue() {
    return this.value + this.offset;
  }
  __getValue() {
    return this.getValue();
  }
  setOffset(offset) {
    this.offset = offset;
  }
  flattenOffset() {
    this.value += this.offset;
    this.offset = 0;
  }
  stopAnimation(callback) {
    this.animation?.stop();
    this.animation = null;
    callback?.(this.getValue());
  }
  resetAnimation(callback) {
    this.stopAnimation(callback);
  }
}

const running = new Set();
let scheduled = false;
let timer;
function tick() {
  timer = undefined;
  scheduled = false;
  const now = Date.now();
  for (const animation of [...running]) {
    if (animation.step(now) && animation.settled !== false) running.delete(animation);
  }
  if (running.size) {
    scheduled = true;
    timer = setTimeout(tick, 16);
  }
}
function schedule(animation) {
  running.add(animation);
  if (!scheduled) {
    scheduled = true;
    timer = setTimeout(tick, 16);
  }
}
function unschedule() {
  if (running.size) return;
  if (timer) clearTimeout(timer);
  timer = undefined;
  scheduled = false;
}

class SingleAnimation {
  constructor(value, createStep) {
    this.value = value;
    this.createStep = createStep;
    this.started = false;
    this.settled = false;
  }
  start(callback) {
    this.callback = callback;
    this.started = true;
    this.settled = false;
    this.stepper = this.createStep();
    this.value.animation = this;
    schedule(this);
  }
  finish(finished) {
    if (this.settled) return;
    this.settled = true;
    running.delete(this);
    unschedule();
    if (this.value.animation === this) this.value.animation = null;
    this.callback?.({ finished });
  }
  step(now) {
    if (!this.started || this.settled) return true;
    if (this.stepper(now)) {
      this.finish(true);
      return true;
    }
    return false;
  }
  stop() {
    if (!this.started) return;
    this.finish(false);
  }
  reset() {
    this.stop();
  }
}

function numericInterpolation(input, inputRange, outputRange, config) {
  const [firstInput, lastInput] = [inputRange[0], inputRange.at(-1)];
  const [firstOutput, lastOutput] = [outputRange[0], outputRange.at(-1)];
  const left = config.extrapolateLeft ?? config.extrapolate ?? 'extend';
  const right = config.extrapolateRight ?? config.extrapolate ?? 'extend';
  if (input < firstInput) {
    if (left === 'clamp') input = firstInput;
    else if (left === 'identity') return input;
  }
  if (input > lastInput) {
    if (right === 'clamp') input = lastInput;
    else if (right === 'identity') return input;
  }
  let index = inputRange.length - 2;
  for (let candidate = 0; candidate < inputRange.length - 1; candidate++) {
    if (input <= inputRange[candidate + 1]) {
      index = candidate;
      break;
    }
  }
  const start = inputRange[index];
  const end = inputRange[index + 1];
  const progress = end === start ? 1 : (input - start) / (end - start);
  return { progress, before: outputRange[index], after: outputRange[index + 1] };
}

function interpolateValue(input, inputRange, outputRange, config) {
  const result = numericInterpolation(input, inputRange, outputRange, config);
  if (typeof result === 'number') return result;
  const { progress, before, after } = result;
  if (typeof before === 'number' && typeof after === 'number') return before + (after - before) * progress;
  const beforeParts = String(before).split(numberPattern());
  const beforeNumbers = String(before).match(numberPattern()) ?? [];
  const afterParts = String(after).split(numberPattern());
  const afterNumbers = String(after).match(numberPattern()) ?? [];
  if (beforeParts.length !== afterParts.length || beforeNumbers.length !== afterNumbers.length || beforeParts.some((part, index) => part !== afterParts[index])) {
    return progress < 1 ? before : after;
  }
  let output = beforeParts[0];
  for (let index = 0; index < beforeNumbers.length; index++) {
    const start = Number(beforeNumbers[index]);
    const end = Number(afterNumbers[index]);
    output += String(start + (end - start) * progress) + beforeParts[index + 1];
  }
  return output;
}

class AnimatedInterpolation extends AnimatedNode {
  constructor(parent, config) {
    super([parent]);
    this.parent = parent;
    this.config = config;
  }
  getValue() {
    return interpolateValue(this.parent.getValue(), this.config.inputRange, this.config.outputRange, this.config);
  }
  __getValue() {
    return this.getValue();
  }
}

class AnimatedDerived extends AnimatedNode {
  constructor(inputs, operation) {
    super(inputs);
    this.operation = operation;
  }
  getValue() {
    return this.operation(...this.inputs.map((input) => input instanceof AnimatedNode ? input.getValue() : input));
  }
  __getValue() {
    return this.getValue();
  }
}

const asNode = (value) => value instanceof AnimatedNode ? value : new AnimatedValue(value);
const derived = (operation) => (...inputs) => new AnimatedDerived(inputs.map(asNode), operation);

export class AnimatedValueXY {
  constructor(initial = {}) {
    this.x = new AnimatedValue(initial.x ?? 0);
    this.y = new AnimatedValue(initial.y ?? 0);
  }
  setValue(value) {
    this.x.setValue(value.x ?? 0);
    this.y.setValue(value.y ?? 0);
  }
  getLayout() {
    return { left: this.x, top: this.y };
  }
  getTranslateTransform() {
    return [{ translateX: this.x }, { translateY: this.y }];
  }
}

function timing(value, { toValue, duration = 500, easing = Easing.inOut(Easing.ease), delay = 0 }) {
  return new SingleAnimation(value, () => {
    let startTime;
    const from = value.getValue();
    return (now) => {
      startTime ??= now;
      const elapsed = now - startTime - delay;
      if (elapsed < 0) return false;
      const progress = duration <= 0 ? 1 : Math.min(1, elapsed / duration);
      value.setValue(from + (toValue - from) * easing(progress));
      return progress >= 1;
    };
  });
}

function origamiStiffness(value) {
  return (value - 30) * 3.62 + 194;
}

function origamiDamping(value) {
  return (value - 8) * 3 + 25;
}

function bouncinessFriction(tension) {
  if (tension <= 18) return 0.0007 * tension ** 3 - 0.031 * tension ** 2 + 0.64 * tension + 1.28;
  if (tension <= 44) return 0.000044 * tension ** 3 - 0.006 * tension ** 2 + 0.36 * tension + 2;
  return 0.00000045 * tension ** 3 - 0.000332 * tension ** 2 + 0.1078 * tension + 5.84;
}

function springConstants(config) {
  if (config.stiffness !== undefined || config.damping !== undefined || config.mass !== undefined) {
    return { stiffness: config.stiffness ?? 100, damping: config.damping ?? 10, mass: config.mass ?? 1 };
  }
  if (config.bounciness !== undefined || config.speed !== undefined) {
    const bounciness = ((config.bounciness ?? 8) / 1.7 / 20) * 0.8;
    const tension = 0.5 + ((config.speed ?? 12) / 1.7 / 20) * 199.5;
    const friction = (2 * bounciness - bounciness * bounciness) * (0.01 - bouncinessFriction(tension)) + bouncinessFriction(tension);
    return { stiffness: origamiStiffness(tension), damping: origamiDamping(friction), mass: 1 };
  }
  return {
    stiffness: origamiStiffness(config.tension ?? 40),
    damping: origamiDamping(config.friction ?? 7),
    mass: 1,
  };
}

function spring(value, config) {
  const { stiffness, damping, mass } = springConstants(config);
  const restDisplacement = config.restDisplacementThreshold ?? 0.001;
  const restSpeed = config.restSpeedThreshold ?? 0.001;
  return new SingleAnimation(value, () => {
    let lastTime;
    let startTime;
    let position = value.getValue();
    const startPosition = position;
    let velocity = config.velocity ?? 0;
    return (now) => {
      startTime ??= now;
      if (now - startTime < (config.delay ?? 0)) return false;
      lastTime ??= now;
      let dt = Math.min(0.064, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const steps = Math.max(1, Math.ceil(dt / 0.008));
      dt /= steps;
      for (let index = 0; index < steps; index++) {
        const force = -stiffness * (position - config.toValue) - damping * velocity;
        velocity += (force / mass) * dt;
        position += velocity * dt;
      }
      if (config.overshootClamping) {
        const forward = config.toValue >= startPosition;
        if ((forward && position > config.toValue) || (!forward && position < config.toValue)) {
          position = config.toValue;
          velocity = 0;
        }
      }
      value.setValue(position);
      return Math.abs(position - config.toValue) <= restDisplacement && Math.abs(velocity) <= restSpeed;
    };
  });
}

function decay(value, { velocity, deceleration = 0.998 }) {
  return new SingleAnimation(value, () => {
    let startTime;
    const from = value.getValue();
    return (now) => {
      startTime ??= now;
      const elapsed = now - startTime;
      value.setValue(from + velocity * (1 - deceleration ** elapsed) / (1 - deceleration));
      return Math.abs(velocity * deceleration ** elapsed) < 0.1;
    };
  });
}

function finishable() {
  return { callback: undefined, done: false, finish(finished) {
    if (this.done) return;
    this.done = true;
    this.callback?.({ finished });
  } };
}

function sequence(animations) {
  const state = finishable();
  let index = 0;
  let current;
  let stopped = false;
  const run = () => {
    if (stopped) return;
    if (index >= animations.length) {
      state.finish(true);
      return;
    }
    current = animations[index++];
    current.start(({ finished }) => {
      if (stopped || state.done) return;
      if (finished) run();
      else state.finish(false);
    });
  };
  return {
    start(callback) { state.callback = callback; stopped = false; index = 0; run(); },
    stop() { stopped = true; current?.stop(); state.finish(false); },
    reset() { this.stop(); },
  };
}

function parallel(animations, { stopTogether = true } = {}) {
  const state = finishable();
  let remaining = 0;
  let stopped = false;
  return {
    start(callback) {
      state.callback = callback;
      stopped = false;
      remaining = animations.length;
      if (!remaining) state.finish(true);
      for (const animation of animations) {
        animation.start(({ finished }) => {
          if (state.done) return;
          if (!finished && stopTogether) {
            stopped = true;
            for (const other of animations) other.stop();
            state.finish(false);
          } else if (--remaining === 0) {
            state.finish(!stopped);
          }
        });
      }
    },
    stop() {
      stopped = true;
      for (const animation of animations) animation.stop();
      state.finish(false);
    },
    reset() { this.stop(); },
  };
}

function stagger(time, animations) {
  const state = finishable();
  const timers = [];
  let remaining = 0;
  let stopped = false;
  return {
    start(callback) {
      state.callback = callback;
      stopped = false;
      remaining = animations.length;
      animations.forEach((animation, index) => {
        timers.push(setTimeout(() => {
          if (stopped) return;
          animation.start(({ finished }) => {
            if (!finished) state.finish(false);
            else if (--remaining === 0) state.finish(true);
          });
        }, index * time));
      });
    },
    stop() {
      stopped = true;
      for (const timer of timers) clearTimeout(timer);
      for (const animation of animations) animation.stop();
      state.finish(false);
    },
    reset() { this.stop(); },
  };
}

function delayAnimation(time) {
  const state = finishable();
  let timer;
  return {
    start(callback) {
      state.callback = callback;
      timer = setTimeout(() => state.finish(true), time);
    },
    stop() {
      clearTimeout(timer);
      state.finish(false);
    },
    reset() { this.stop(); },
  };
}

function loop(animation, { iterations = -1, resetBeforeIteration = true } = {}) {
  const state = finishable();
  let count = 0;
  let stopped = false;
  const run = () => {
    if (stopped) return;
    if (iterations >= 0 && count >= iterations) {
      state.finish(true);
      return;
    }
    count++;
    if (resetBeforeIteration) animation.reset?.();
    animation.start(({ finished }) => {
      if (stopped || state.done) return;
      if (finished) run();
      else state.finish(false);
    });
  };
  return {
    start(callback) { state.callback = callback; stopped = false; count = 0; run(); },
    stop() { stopped = true; animation.stop(); state.finish(false); },
    reset() { this.stop(); },
  };
}

function setMappedValue(mapping, event) {
  if (mapping instanceof AnimatedValue) {
    if (typeof event === 'number') mapping.setValue(event);
    return;
  }
  if (!mapping || typeof mapping !== 'object') return;
  for (const [key, value] of Object.entries(mapping)) setMappedValue(value, event?.[key]);
}

function collectNodes(value, nodes) {
  if (value instanceof AnimatedNode) nodes.add(value);
  else if (Array.isArray(value)) for (const item of value) collectNodes(item, nodes);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) collectNodes(item, nodes);
}

function resolveAnimated(value) {
  if (value instanceof AnimatedNode) return value.getValue();
  if (Array.isArray(value)) return value.map(resolveAnimated);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveAnimated(item)]));
  return value;
}

function flattenStyle(style) {
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flattenStyle));
  return style || undefined;
}

function createAnimatedComponent(Component) {
  return function AnimatedComponent(props) {
    const [, bump] = useState(0);
    const nodes = new Set();
    collectNodes(props.style, nodes);
    useEffect(() => {
      const subscriptions = [...nodes].map((node) => [node, node.addListener(() => bump((value) => value + 1))]);
      return () => {
        for (const [node, id] of subscriptions) node.removeListener(id);
      };
    });
    const style = resolveAnimated(flattenStyle(props.style));
    return createElement(Component, { ...props, style });
  };
}

export function useAnimatedValue(initial) {
  const ref = useRef();
  ref.current ??= new AnimatedValue(initial);
  return ref.current;
}

export const Animated = {
  Value: AnimatedValue,
  ValueXY: AnimatedValueXY,
  timing,
  spring,
  decay,
  sequence,
  parallel,
  stagger,
  delay: delayAnimation,
  loop,
  add: derived((a, b) => a + b),
  subtract: derived((a, b) => a - b),
  multiply: derived((a, b) => a * b),
  divide: derived((a, b) => a / b),
  modulo: derived((a, b) => ((a % b) + b) % b),
  diffClamp: (input, min, max) => new AnimatedDerived([asNode(input)], (value) => Math.min(max, Math.max(min, value))),
  event(mapping, { listener } = {}) {
    return (...args) => {
      setMappedValue(mapping[0], args[0]);
      listener?.(...args);
    };
  },
  createAnimatedComponent,
  useAnimatedValue,
};
Animated.View = createAnimatedComponent(View);
Animated.Text = createAnimatedComponent(Text);
Animated.Image = createAnimatedComponent(Image);
Animated.ScrollView = createAnimatedComponent(ScrollView);
