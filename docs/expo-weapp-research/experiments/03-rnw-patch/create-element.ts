import { createElement, type ReactNode } from 'react';

type Props = {
  children?: ReactNode;
  id?: string;
  style?: unknown;
  onClick?: unknown;
  ref?: unknown;
};

// Probe one RNW seam. Compiled StyleSheet classes and responder calls are deliberately retained upstream.
export default function createMiniElement(host: string, props: Props, options?: { writingDirection?: string }) {
  if (host !== 'div' && host !== 'span') {
    throw new Error(`Unsupported RNW host in this experiment: ${host}`);
  }
  if (options?.writingDirection === 'rtl') {
    throw new Error('RTL host mapping is outside this experiment');
  }
  const { children, id, style, onClick, ref } = props;
  return createElement(host === 'span' ? 'text' : 'view', { id, style, onClick, ref }, children);
}
