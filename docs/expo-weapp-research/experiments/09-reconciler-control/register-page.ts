import type { ReactNode } from 'react';
import { mount } from './renderer';

export function createReactPage(render: (params: Record<string, string>) => ReactNode) {
  return {
    data: { tree: [] },
    onLoad(params = {}) {
      this.renderer = mount(render(params), (tree) => this.setData({ tree }));
    },
    onTap(event) {
      this.renderer?.tap(event.currentTarget.dataset.id, event);
    },
    onUnload() {
      this.renderer?.unmount();
      delete this.renderer;
    },
  };
}
