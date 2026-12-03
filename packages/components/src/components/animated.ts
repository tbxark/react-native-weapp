import { useEffect, useRef, useState, createElement } from 'react';
import { Image, ScrollView, Text, View } from './primitives.js';

const numberSource = /-?\d*\.?\d+(?:e[-+]?\d+)?/i;
const numberPattern = () => new RegExp(numberSource, 'gi');

function cubicBezier(x1: any, y1: any, x2: any, y2: any) {
  const sample = (a: any, b: any, t: any) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  const derivative = (a: any, b: any, t: any) => (3 * (1 - 3 * b + 3 * a) * t + 2 * (3 * b - 6 * a)) * t + 3 * a;
  return (x: any) => {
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

function bounceOut(t: any) {
  if (t < 1 / 2.75) return 7.5625 * t * t;
  if (t < 2 / 2.75) return 7.5625 * (t -= 1.5 / 2.75) * t + 0.75;
  if (t < 2.5 / 2.75) return 7.5625 * (t -= 2.25 / 2.75) * t + 0.9375;
  return 7.5625 * (t -= 2.625 / 2.75) * t + 0.984375;
}

export const Easing = {
  linear: (t: any) => t,
  ease: cubicBezier(0.42, 0, 1, 1),
  quad: (t: any) => t * t,
  cubic: (t: any) => t * t * t,
  poly: (n: any) => (t: any) => t ** n,
  sin: (t: any) => 1 - Math.cos((t * Math.PI) / 2),
  circle: (t: any) => 1 - Math.sqrt(1 - t * t),
  exp: (t: any) => (t === 1 ? 1 : 1 - 2 ** (-10 * t)),
  elastic:
    (bounciness: any = 1) =>
    (t: any) =>
      t === 0 || t === 1 ? t : -(2 ** (10 * (t - 1)) * Math.cos(((t - 1 - 0.075 / bounciness) * (2 * Math.PI)) / 0.3)),
  back:
    (s: any = 1.70158) =>
    (t: any) =>
      t * t * ((s + 1) * t - s),
  bounce: bounceOut,
  bezier: cubicBezier,
  in: (easing: any) => easing,
  out: (easing: any) => (t: any) => 1 - easing(1 - t),
  inOut: (easing: any) => (t: any) => (t < 0.5 ? easing(t * 2) / 2 : 1 - easing((1 - t) * 2) / 2),
  step0: (t: any) => (t >= 1 ? 1 : 0),
  step1: (t: any) => (t > 0 ? 1 : 0),
};

abstract class AnimatedNode {
  abstract getValue(): any;
  declare inputSubscriptions: any;
  declare inputs: any;
  declare listenerId: any;
  declare listeners: any;
  constructor(inputs?: any) {
    this.inputs = inputs;
    this.inputSubscriptions = [];
    this.listeners = new Map();
    this.listenerId = 0;
  }
  addListener(callback: any) {
    const id = String(++this.listenerId);
    this.listeners.set(id, callback);
    if (this.listeners.size === 1 && this.inputs) {
      const notify = () => this.notify();
      for (const input of new Set<any>(this.inputs)) {
        this.inputSubscriptions.push([input, input.addListener(notify)]);
      }
    }
    return id;
  }
  removeListener(id: any) {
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
    const value = (this as any).getValue();
    for (const callback of [...this.listeners.values()]) callback({ value });
  }
  interpolate(config: any) {
    return new AnimatedInterpolation(this, config);
  }
}

export class AnimatedValue extends AnimatedNode {
  declare animation: any;
  declare baseValue: any;
  declare initialValue: any;
  declare notify: any;
  declare offset: any;
  constructor(initial: any) {
    super();
    this.initialValue = initial;
    this.baseValue = initial;
    this.offset = 0;
    this.animation = undefined;
  }
  setValue(value: any) {
    this.baseValue = value;
    this.animation?.finish(false);
    this.notify();
  }
  updateBaseValue(value: any) {
    this.baseValue = value;
    this.notify();
  }
  getValue() {
    return this.baseValue + this.offset;
  }
  __getValue() {
    return this.getValue();
  }
  setOffset(offset: any) {
    this.offset = offset;
  }
  flattenOffset() {
    this.baseValue += this.offset;
    this.offset = 0;
  }
  stopAnimation(callback: any) {
    this.animation?.finish(false);
    callback?.(this.getValue());
  }
  resetAnimation(callback: any) {
    this.setValue(this.initialValue);
    callback?.(this.getValue());
  }
}

const frames = new Set<any>();
let timer: any;
function tick() {
  timer = undefined;
  const now = Date.now();
  try {
    for (const frame of [...frames]) frame(now);
  } finally {
    requestFrame();
  }
}

function requestFrame() {
  if (frames.size && timer === undefined) timer = setTimeout(tick, 16);
}

function valueAnimation(value: any, createStep: any) {
  return composite(
    (run: any) => {
      const step = createStep();
      const frame = (now: any) => {
        if (run.active && step(now)) run.finish(true);
      };
      run.dispose = () => {
        if (value.animation === run) value.animation = undefined;
        frames.delete(frame);
        if (!frames.size && timer !== undefined) {
          clearTimeout(timer);
          timer = undefined;
        }
      };
      const previous = value.animation;
      value.animation = run;
      previous?.finish(false);
      if (run.active) {
        frames.add(frame);
        requestFrame();
      }
    },
    () => value.resetAnimation(),
  );
}

function numericInterpolation(input: any, inputRange: any, outputRange: any, config: any) {
  const [firstInput, lastInput] = [inputRange[0], inputRange.at(-1)];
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

function interpolateValue(input: any, inputRange: any, outputRange: any, config: any) {
  const result = numericInterpolation(input, inputRange, outputRange, config);
  if (typeof result === 'number') return result;
  const { progress, before, after } = result;
  if (typeof before === 'number' && typeof after === 'number') return before + (after - before) * progress;
  const beforeParts = String(before).split(numberPattern());
  const beforeNumbers = String(before).match(numberPattern()) ?? [];
  const afterParts = String(after).split(numberPattern());
  const afterNumbers = String(after).match(numberPattern()) ?? [];
  if (
    beforeParts.length !== afterParts.length ||
    beforeNumbers.length !== afterNumbers.length ||
    beforeParts.some((part: any, index: any) => part !== afterParts[index])
  ) {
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
  declare config: any;
  declare parent: any;
  constructor(parent: any, config: any) {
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
  declare inputs: any;
  declare operation: any;
  constructor(inputs: any, operation: any) {
    super(inputs);
    this.operation = operation;
  }
  getValue() {
    return this.operation(
      ...this.inputs.map((input: any) => (input instanceof AnimatedNode ? input.getValue() : input)),
    );
  }
  __getValue() {
    return this.getValue();
  }
}

const asNode = (value: any) => (value instanceof AnimatedNode ? value : new AnimatedValue(value));
const derived =
  (operation: any) =>
  (...inputs: any[]) =>
    new AnimatedDerived(inputs.map(asNode), operation);

function diffClamp(input: any, min: any, max: any) {
  const source = asNode(input);
  let previous = source.getValue();
  let clamped = previous;
  return new AnimatedDerived([source], (value: any) => {
    clamped = Math.min(max, Math.max(min, clamped + (value - previous)));
    previous = value;
    return clamped;
  });
}

export class AnimatedValueXY {
  declare x: any;
  declare y: any;
  constructor(initial: any = {}) {
    this.x = new AnimatedValue(initial.x ?? 0);
    this.y = new AnimatedValue(initial.y ?? 0);
  }
  setValue(value: any) {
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

function timing(value: any, { toValue, duration = 500, easing = Easing.inOut(Easing.ease), delay = 0 }: any) {
  return valueAnimation(value, () => {
    let startTime: any;
    const from = value.baseValue;
    return (now: any) => {
      startTime ??= now;
      const elapsed = now - startTime - delay;
      if (elapsed < 0) return false;
      const progress = duration <= 0 ? 1 : Math.min(1, elapsed / duration);
      value.updateBaseValue(from + (toValue - from) * easing(progress));
      return progress >= 1;
    };
  });
}

function origamiStiffness(value: any) {
  return (value - 30) * 3.62 + 194;
}

function origamiDamping(value: any) {
  return (value - 8) * 3 + 25;
}

function bouncinessFriction(tension: any) {
  if (tension <= 18) return 0.0007 * tension ** 3 - 0.031 * tension ** 2 + 0.64 * tension + 1.28;
  if (tension <= 44) return 0.000044 * tension ** 3 - 0.006 * tension ** 2 + 0.36 * tension + 2;
  return 0.00000045 * tension ** 3 - 0.000332 * tension ** 2 + 0.1078 * tension + 5.84;
}

function springConstants(config: any) {
  if (config.stiffness !== undefined || config.damping !== undefined || config.mass !== undefined) {
    return { stiffness: config.stiffness ?? 100, damping: config.damping ?? 10, mass: config.mass ?? 1 };
  }
  if (config.bounciness !== undefined || config.speed !== undefined) {
    const bounciness = ((config.bounciness ?? 8) / 1.7 / 20) * 0.8;
    const tension = 0.5 + ((config.speed ?? 12) / 1.7 / 20) * 199.5;
    const friction =
      (2 * bounciness - bounciness * bounciness) * (0.01 - bouncinessFriction(tension)) + bouncinessFriction(tension);
    return { stiffness: origamiStiffness(tension), damping: origamiDamping(friction), mass: 1 };
  }
  return {
    stiffness: origamiStiffness(config.tension ?? 40),
    damping: origamiDamping(config.friction ?? 7),
    mass: 1,
  };
}

function spring(value: any, config: any) {
  const { stiffness, damping, mass } = springConstants(config);
  const restDisplacement = config.restDisplacementThreshold ?? 0.001;
  const restSpeed = config.restSpeedThreshold ?? 0.001;
  return valueAnimation(value, () => {
    let lastTime: any;
    let startTime: any;
    let position = value.baseValue;
    const startPosition = position;
    let velocity = config.velocity ?? 0;
    return (now: any) => {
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
      value.updateBaseValue(position);
      return Math.abs(position - config.toValue) <= restDisplacement && Math.abs(velocity) <= restSpeed;
    };
  });
}

function decay(value: any, { velocity, deceleration = 0.998 }: any) {
  return valueAnimation(value, () => {
    let startTime: any;
    const from = value.baseValue;
    return (now: any) => {
      startTime ??= now;
      const elapsed = now - startTime;
      value.updateBaseValue(from + (velocity * (1 - deceleration ** elapsed)) / (1 - deceleration));
      return Math.abs(velocity * deceleration ** elapsed) < 0.1;
    };
  });
}

function composite(execute: any, reset?: any) {
  let current: any;
  return {
    start(callback: any) {
      const previous = current;
      const run: any = {
        active: true,
        dispose: undefined,
        finish(finished: any) {
          if (!run.active) return;
          run.active = false;
          if (current === run) current = undefined;
          run.dispose?.();
          callback?.({ finished });
        },
      };
      current = run;
      previous?.finish(false);
      if (run.active) execute(run);
    },
    stop() {
      current?.finish(false);
    },
    reset() {
      current?.finish(false);
      if (!current) reset?.();
    },
  };
}

function sequence(animations: any) {
  return composite(
    (run: any) => {
      let index = 0;
      const next = ({ finished }: any) => {
        if (!run.active) return;
        run.dispose = undefined;
        if (!finished || index >= animations.length) {
          run.finish(finished);
          return;
        }
        const animation = animations[index++];
        run.dispose = () => animation.stop();
        animation.start(next);
      };
      next({ finished: true });
    },
    () => animations.forEach((animation: any) => animation.reset?.()),
  );
}

function parallel(animations: any, { stopTogether = true }: any = {}) {
  return composite(
    (run: any) => {
      let remaining = animations.length;
      if (!remaining) {
        run.finish(true);
        return;
      }
      let allFinished = true;
      const pending = new Set<any>();
      run.dispose = () => {
        for (const stop of pending) stop();
      };
      for (const animation of animations) {
        if (!run.active) break;
        const stop = () => animation.stop();
        pending.add(stop);
        animation.start(({ finished }: any) => {
          if (!run.active || !pending.delete(stop)) return;
          allFinished &&= finished;
          remaining--;
          if (!finished && stopTogether) run.finish(false);
          else if (!remaining) run.finish(allFinished);
        });
      }
    },
    () => animations.forEach((animation: any) => animation.reset?.()),
  );
}

function stagger(time: any, animations: any) {
  return parallel(animations.map((animation: any, index: any) => sequence([delayAnimation(index * time), animation])));
}

function delayAnimation(time: any) {
  return composite((run: any) => {
    const timeout = setTimeout(() => run.finish(true), time);
    run.dispose = () => clearTimeout(timeout);
  });
}

function loop(animation: any, { iterations = -1, resetBeforeIteration = true }: any = {}) {
  return composite(
    (run: any) => {
      let count = 0;
      const next = () => {
        if (iterations >= 0 && count >= iterations) {
          run.finish(true);
          return;
        }
        count++;
        if (resetBeforeIteration) animation.reset?.();
        if (!run.active) return;
        let starting = true;
        run.dispose = () => animation.stop();
        animation.start(({ finished }: any) => {
          if (!run.active) return;
          run.dispose = undefined;
          if (!finished) {
            run.finish(false);
          } else if (starting && (iterations < 0 || count < iterations)) {
            // An empty group can complete during start. Yield before repeating it.
            const timeout = setTimeout(next, 16);
            run.dispose = () => clearTimeout(timeout);
          } else {
            next();
          }
        });
        starting = false;
      };
      next();
    },
    () => animation.reset?.(),
  );
}

function setMappedValue(mapping: any, event: any) {
  if (mapping instanceof AnimatedValue) {
    if (typeof event === 'number') mapping.setValue(event);
    return;
  }
  if (!mapping || typeof mapping !== 'object') return;
  for (const [key, value] of Object.entries(mapping)) setMappedValue(value, event?.[key]);
}

function collectNodes(value: any, nodes: any) {
  if (value instanceof AnimatedNode) nodes.add(value);
  else if (Array.isArray(value)) for (const item of value) collectNodes(item, nodes);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) collectNodes(item, nodes);
}

function resolveAnimated(value: any): any {
  if (value instanceof AnimatedNode) return value.getValue();
  if (Array.isArray(value)) return value.map(resolveAnimated);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]: any) => [key, resolveAnimated(item)]));
  return value;
}

function flattenStyle(style: any): any {
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flattenStyle));
  return style || undefined;
}

function createAnimatedComponent(Component: any) {
  return function AnimatedComponent(props: any) {
    const [, bump] = useState(0);
    const nodes = new Set();
    collectNodes(props.style, nodes);
    useEffect(() => {
      const subscriptions = [...nodes].map((node: any) => [
        node,
        node.addListener(() => bump((value: any) => value + 1)),
      ]);
      return () => {
        for (const [node, id] of subscriptions) node.removeListener(id);
      };
    });
    const style = resolveAnimated(flattenStyle(props.style));
    return createElement(Component, { ...props, style });
  };
}

export function useAnimatedValue(initial: any) {
  const ref = useRef<any>(undefined);
  ref.current ??= new AnimatedValue(initial);
  return ref.current;
}

export const Animated: any = {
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
  add: derived((a: any, b: any) => a + b),
  subtract: derived((a: any, b: any) => a - b),
  multiply: derived((a: any, b: any) => a * b),
  divide: derived((a: any, b: any) => a / b),
  modulo: derived((a: any, b: any) => ((a % b) + b) % b),
  diffClamp,
  event(mapping: any, { listener }: any = {}) {
    return (...args: any[]) => {
      mapping.forEach((target: any, index: any) => setMappedValue(target, args[index]));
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
