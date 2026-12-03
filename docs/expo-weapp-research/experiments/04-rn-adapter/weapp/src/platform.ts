export const Platform = {
  OS: 'weapp' as const,
  select<T>(options: { weapp?: T; default?: T }): T | undefined {
    return Object.prototype.hasOwnProperty.call(options, 'weapp') ? options.weapp : options.default;
  },
};
